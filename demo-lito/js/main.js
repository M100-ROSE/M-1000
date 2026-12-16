/* LITO — integração: duas mãos, mouse, teclado, HUD e loop principal */
(function () {
  'use strict';

  const clamp = function (v, a, b) { return Math.min(b, Math.max(a, v)); };
  const lerp = function (a, b, t) { return a + (b - a) * t; };
  const ease = function (dt, rate) { return 1 - Math.exp(-dt * rate); };

  function dead(v, zone) {
    if (Math.abs(v) <= zone) return 0;
    return (v - Math.sign(v) * zone) / (1 - zone);
  }

  const $ = function (id) { return document.getElementById(id); };

  const els = {
    stage: $('stage'),
    scene: $('scene'),
    video: $('video'),
    camCanvas: $('cam-canvas'),
    camPlaceholderText: $('cam-placeholder-text'),
    camNote: $('cam-note'),
    btnCamera: $('btn-camera'),
    btnMouse: $('btn-mouse'),
    btnReset: $('btn-reset'),
    btnSound: $('btn-sound'),
    btnBle: $('btn-ble'),
    btnArm: $('btn-arm'),
    bleRow: $('ble-row'),
    bleStatus: $('ble-status'),
    hudAlt: $('hud-alt'),
    hudSpeed: $('hud-speed'),
    hudVs: $('hud-vs'),
    hudBat: $('hud-bat'),
    statusChip: $('status-chip'),
    throttleFill: $('throttle-fill'),
    modeBadge: $('mode-badge'),
    cmdBadge: $('cmd-badge'),
    stageHint: $('stage-hint'),
    toast: $('toast'),
    sensRange: $('sens-range'),
    sensValue: $('sens-value'),
    flightChart: $('flight-chart'),
    recStats: $('rec-stats'),
    btnRecExport: $('btn-rec-export'),
    btnRecClear: $('btn-rec-clear')
  };

  const drone = new LitoDrone.Drone(els.scene);
  const audio = new LitoAudio.Synth();

  const CONTROL_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight'];

  // Drone real via Web Bluetooth (igual ao firmware ESP32)
  const BLE_SERVICE = '6c69746f-0001-4000-8000-00805f9b34fb';
  const BLE_RX = '6c69746f-0002-4000-8000-00805f9b34fb';
  const BLE_TX = '6c69746f-0003-4000-8000-00805f9b34fb';
  const BLE_SEND_MS = 40;   // ~25 Hz

  // Códigos de parede perto (<10 cm) enviados pelo firmware no status TX
  const BLE_NEAR_NAMES = {
    F: 'frente',
    B: 'trás',
    L: 'esquerda',
    R: 'direita',
    U: 'cima',
    D: 'baixo'
  };

  const state = {
    mode: 'idle',            // 'idle' | 'camera' | 'mouse'
    stream: null,
    cameraBusy: false,
    // mãos
    hands: [],
    cmd: null,
    lastHandCount: -1,
    lastAnyHand: 0,
    lastDetection: 0,
    videoTime: -1,
    landNotice: false,
    // controles (suavizados)
    ctrl: { roll: 0, pitch: 0, vertical: 0 },
    sens: 1,
    // gravador de voo
    rec: { samples: [], t0: null, lastAt: 0, lastX: 0, lastZ: 0, distancia: 0 },
    mouse: { x: 0.5, y: 0.5, inside: false, left: false, right: false },
    keys: new Set(),
    // drone real (BLE)
    ble: {
      device: null,
      rx: null,
      tx: null,
      connected: false,
      armed: false,
      failsafe: false,
      near: [],
      nearPrev: [],
      busy: false,
      arming: false,
      lastSend: 0
    },
    wasLanding: false,
    // diversos
    lastFrame: performance.now(),
    hudAcc: 0,
    lastStatusKey: '',
    lowBatWarned: false,
    hudSig: '',
    hintHidden: false,
    toastTimer: null
  };

  /* ------------------------------------------------------------------ */
  /* utilidades de UI                                                    */
  /* ------------------------------------------------------------------ */
  function toast(msg, ms) {
    els.toast.textContent = msg;
    els.toast.classList.add('is-visible');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () {
      els.toast.classList.remove('is-visible');
    }, ms || 3200);
  }

  function syncHint() {
    const hide = state.mode !== 'idle' || state.keys.size > 0 || drone.y > 0.05 || state.hands.length > 0;
    if (hide === state.hintHidden) return;
    state.hintHidden = hide;
    els.stageHint.classList.toggle('is-hidden', hide);
  }

  /* ------------------------------------------------------------------ */
  /* drone real (Web Bluetooth)                                          */
  /* ------------------------------------------------------------------ */
  function bleSupported() {
    return !!(navigator.bluetooth && navigator.bluetooth.requestDevice);
  }

  function bleSend(text) {
    const rx = state.ble.rx;
    if (!state.ble.connected || !rx) return Promise.resolve();
    try {
      const data = new TextEncoder().encode(text);
      const p = rx.writeValueWithoutResponse
        ? rx.writeValueWithoutResponse(data)
        : rx.writeValue(data);
      return p && typeof p.catch === 'function' ? p.catch(function () {}) : Promise.resolve();
    } catch (e) {
      return Promise.resolve();
    }
  }

  function announceNear(list) {
    const b = state.ble;
    const prev = b.nearPrev || [];
    b.nearPrev = list.slice();
    const added = list.filter(function (code) { return prev.indexOf(code) === -1; });
    if (!added.length) return;
    const names = added.map(function (code) { return BLE_NEAR_NAMES[code] || code; }).join(', ');
    toast('Parede a menos de 10 cm: ' + names + '. Movimento bloqueado nessa direção.', 3800);
  }

  // Status TX do firmware: "A1F0N=F" (armado, failsafe, paredes perto)
  // Aceita também o formato antigo "LITO ARMED=1 ...".
  function handleBleStatus(text) {
    const b = state.ble;
    let armedNow = b.armed;
    let failNow = b.failsafe;

    const compact = /A(\d)F(\d)/.exec(text);
    if (compact) {
      armedNow = compact[1] === '1';
      failNow = compact[2] === '1';
    } else {
      const legacy = /ARMED=(\d)/.exec(text);
      if (legacy) {
        armedNow = legacy[1] === '1';
        const legacyFail = /FAILSAFE=(\d)/.exec(text);
        if (legacyFail) failNow = legacyFail[1] === '1';
      }
    }

    const nearMatch = /N=([A-Z]+)/.exec(text);
    const near = nearMatch ? nearMatch[1].split('') : [];

    const nearChanged = near.join('') !== b.near.join('');
    const changed = armedNow !== b.armed || failNow !== b.failsafe || nearChanged;

    b.armed = armedNow;
    b.failsafe = failNow;

    if (nearChanged) {
      b.near = near;
      announceNear(near);
    }
    if (changed) updateBleUi();
  }

  function updateBleUi() {
    const b = state.ble;
    const supported = bleSupported();

    els.btnBle.disabled = !supported || b.busy;
    els.btnBle.textContent = b.busy
      ? 'Conectando…'
      : b.connected
        ? 'Desconectar drone'
        : 'Conectar ao drone real';

    els.bleRow.dataset.state = b.armed ? 'armed' : b.connected ? 'connected' : 'off';

    let statusText;
    if (!supported) {
      statusText = 'Web Bluetooth indisponível neste navegador';
    } else if (b.busy) {
      statusText = 'Conectando ao drone…';
    } else if (!b.connected) {
      statusText = 'Drone Bluetooth desconectado';
    } else {
      statusText = 'Drone conectado · ' + (b.failsafe ? 'FAILSAFE' : b.armed ? 'ARMADO' : 'desarmado');
      if (b.near.length) {
        statusText += ' · ⚠ ' + b.near.map(function (code) {
          return BLE_NEAR_NAMES[code] || code;
        }).join(', ');
      }
    }
    els.bleStatus.textContent = statusText;
    els.bleRow.dataset.warn = b.connected && b.near.length ? '1' : '0';

    els.btnArm.hidden = !b.connected;
    els.btnArm.textContent = b.armed ? 'Desarmar motores' : 'Armar motores';
    els.btnArm.classList.toggle('danger', !b.armed);
  }

  function resetBleState() {
    const b = state.ble;
    b.device = null;
    b.rx = null;
    b.tx = null;
    b.connected = false;
    b.armed = false;
    b.failsafe = false;
    b.near = [];
    b.nearPrev = [];
    b.lastSend = 0;
    updateBleUi();
  }

  function onBleDisconnected() {
    const was = state.ble.connected;
    resetBleState();
    if (was) toast('Drone Bluetooth desconectado — motores cortados.', 3600);
  }

  async function bleConnect() {
    const b = state.ble;
    if (b.busy) return;

    if (b.connected) {
      await bleDisarm('desconectar');
      try {
        if (b.device && b.device.gatt) b.device.gatt.disconnect();
      } catch (e) {}
      b.device = null;
      b.rx = null;
      b.tx = null;
      b.connected = false;
      b.armed = false;
      updateBleUi();
      toast('Drone desconectado.', 2200);
      return;
    }

    if (!bleSupported()) {
      toast('Este navegador não tem Web Bluetooth. Use Chrome ou Edge em localhost ou https.', 5200);
      return;
    }

    b.busy = true;
    updateBleUi();
    audio.resume();

    try {
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ namePrefix: 'LITO' }],
        optionalServices: [BLE_SERVICE]
      });

      device.addEventListener('gattserverdisconnected', onBleDisconnected);

      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(BLE_SERVICE);
      const rx = await service.getCharacteristic(BLE_RX);

      b.device = device;
      b.rx = rx;
      b.connected = true;
      b.armed = false;
      b.failsafe = false;
      b.near = [];
      b.nearPrev = [];

      // notificações de estado (opcional)
      try {
        const tx = await service.getCharacteristic(BLE_TX);
        b.tx = tx;
        tx.addEventListener('characteristicvaluechanged', function (ev) {
          handleBleStatus(new TextDecoder().decode(ev.target.value));
        });
        await tx.startNotifications();
      } catch (e) {
        // sem notificações: segue funcionando
      }

      // mantém o link vivo e os motores parados até armar
      await bleSend('STOP\n');

      toast('Drone conectado! Motores desarmados — use "Armar motores" com as hélices livres.', 5400);
    } catch (err) {
      console.warn('[LITO] BLE:', err);
      const name = err && err.name;
      if (name === 'NotFoundError') {
        toast('Nenhum drone LITO-DRONE encontrado (ou a seleção foi cancelada).', 4200);
      } else {
        toast('Falha ao conectar: ' + (err && err.message ? err.message : String(err)), 4800);
      }
      resetBleState();
    } finally {
      b.busy = false;
      updateBleUi();
    }
  }

  async function bleArm() {
    const b = state.ble;
    if (!b.connected) return;

    if (b.armed) {
      await bleDisarm('comando');
      return;
    }

    const ok = window.confirm(
      'Armar os motores do drone real?\n\nConfirme: hélices longe de pessoas e o modelo preso (ou livre para decolar).'
    );
    if (!ok) return;

    // pausa o envio contínuo e garante comandos neutros antes do ARM
    b.arming = true;
    try {
      await bleSend('0.00,0.00,0.00\n');
      await bleSend('STOP\n');
      await new Promise(function (resolve) { setTimeout(resolve, 120); });
      await bleSend('ARM\n');
    } finally {
      b.arming = false;
      b.lastSend = performance.now();
    }

    b.armed = true;   // confirmação otimista (o TX do firmware também atualiza)
    updateBleUi();
    toast('ARM enviado. O acelerador só destrava no gesto de subida.', 4200);
  }

  async function bleDisarm(reason) {
    await bleSend('DISARM\n');
    state.ble.armed = false;
    updateBleUi();

    if (reason === 'mãos fora de vista') {
      toast('Mãos fora de vista — drone real desarmado por segurança.', 3800);
    } else if (reason === 'aba oculta') {
      toast('Aba em segundo plano — drone real desarmado por segurança.', 3800);
    }
  }

  function updateModeUi() {
    const badge = els.modeBadge;
    const kbOnly = state.mode === 'idle' && state.keys.size > 0;
    badge.dataset.mode = kbOnly ? 'keyboard' : state.mode;

    if (state.mode === 'camera') {
      const n = state.hands.length;
      badge.textContent = n >= 2
        ? 'Câmera · duas mãos'
        : n === 1
          ? 'Câmera · uma mão'
          : 'Câmera · procurando mãos';
    } else if (state.mode === 'mouse') {
      badge.textContent = 'Controle pelo mouse';
    } else if (kbOnly) {
      badge.textContent = 'Controle pelo teclado';
    } else {
      badge.textContent = 'Aguardando piloto';
    }

    syncHint();

    if (state.mode === 'mouse') {
      els.btnMouse.textContent = 'Sair do modo mouse';
      els.btnMouse.classList.add('primary');
    } else {
      els.btnMouse.textContent = 'Pilotar no mouse';
      els.btnMouse.classList.remove('primary');
    }

    els.btnCamera.textContent = state.mode === 'camera' ? 'Desligar câmera' : 'Ativar câmera';
    els.btnCamera.disabled = state.cameraBusy;

    state.hudSig = '';
    updateHud();
    updateBleUi();
  }

  /* ------------------------------------------------------------------ */
  /* câmera + mãos                                                       */
  /* ------------------------------------------------------------------ */
  async function startCamera() {
    if (state.cameraBusy) return;
    if (state.mode === 'camera') { stopCamera(); return; }

    state.cameraBusy = true;
    updateModeUi();
    els.camPlaceholderText.textContent = 'Carregando leitura de mãos…';
    audio.resume();

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('a câmera não está disponível neste contexto');
      }

      await LitoHands.load();

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false
      });

      state.stream = stream;
      els.video.srcObject = stream;
      await els.video.play().catch(function () {});
      if (!els.video.videoWidth) {
        await new Promise(function (resolve) {
          els.video.onloadedmetadata = resolve;
          setTimeout(resolve, 1500);
        });
      }

      document.body.classList.add('is-camera');
      state.mode = 'camera';
      state.hands = [];
      state.cmd = null;
      state.lastHandCount = -1;
      state.lastAnyHand = performance.now();
      state.videoTime = -1;
      state.landNotice = false;

      els.camPlaceholderText.textContent = 'Mostre as duas mãos para a câmera';
      els.camNote.textContent = 'Aponte as duas mãos para a câmera. A imagem é processada no seu navegador — nada é enviado para servidores.';
      toast('Câmera ligada! Duas mãos abertas = frente · fechadas = trás · com indicador e polegar dobrados, suba/desça movendo uma mão acima da outra.', 6200);
    } catch (err) {
      console.error('[LITO] falha ao iniciar câmera:', err);
      stopStream();
      els.camPlaceholderText.textContent = 'Câmera desligada';
      const msg = err && err.message ? err.message : String(err);
      toast('Não foi possível usar a câmera (' + msg + '). Sem problemas: o modo mouse já está ativo.', 5600);
      setMouseMode(true);
    } finally {
      state.cameraBusy = false;
      updateModeUi();
    }
  }

  function stopStream() {
    if (state.stream) {
      state.stream.getTracks().forEach(function (t) { t.stop(); });
      state.stream = null;
    }
    if (els.video.srcObject) els.video.srcObject = null;
    document.body.classList.remove('is-camera');
    state.hands = [];
    state.cmd = null;
    state.lastHandCount = -1;
    state.landNotice = false;
    clearCamCanvas();
  }

  function clearCamCanvas() {
    const c = els.camCanvas;
    const ctx = c.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
  }

  function stopCamera() {
    stopStream();
    if (state.mode === 'camera') state.mode = 'idle';
    els.camPlaceholderText.textContent = 'Câmera desligada';
    els.camNote.textContent = 'A imagem é processada no seu próprio navegador — nada é enviado para servidores.';
    updateModeUi();
  }

  function setMouseMode(on) {
    if (on) {
      if (state.mode === 'camera') stopStream();
      state.mode = 'mouse';
      state.mouse.inside = false;
      state.mouse.left = false;
      state.mouse.right = false;
      els.camPlaceholderText.textContent = 'Câmera desligada';
    } else if (state.mode === 'mouse') {
      state.mode = 'idle';
    }
    updateModeUi();
  }

  function updateHand(now) {
    const video = els.video;
    const canvas = els.camCanvas;
    const ctx = canvas.getContext('2d');
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (cw <= 0 || ch <= 0) return;

    const pw = Math.round(cw * dpr);
    const ph = Math.round(ch * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (video.readyState >= 2 && video.videoWidth > 0 && video.currentTime !== state.videoTime) {
      state.videoTime = video.currentTime;
      const res = LitoHands.detect(video, now);
      const hands = LitoHands.readHands(res, video.videoWidth / video.videoHeight);

      if (hands.length) {
        state.lastAnyHand = now;
        state.landNotice = false;
      }
      state.hands = hands;
      state.cmd = LitoHands.interpret(hands);

      if (hands.length !== state.lastHandCount) {
        state.lastHandCount = hands.length;
        updateModeUi();
      }
    }

    LitoHands.drawOverlay(ctx, cw, ch, state.hands, state.cmd);
  }

  /* ------------------------------------------------------------------ */
  /* controles                                                           */
  /* ------------------------------------------------------------------ */
  function computeControl(dt) {
    let roll = 0;
    let pitch = 0;
    let vertical = 0;

    if (state.mode === 'camera') {
      const cmd = state.cmd;
      if (cmd && cmd.ready) {
        roll = cmd.roll;
        pitch = cmd.pitch;
        vertical = cmd.vertical;
      }
      // sem um gesto válido: paira no lugar
    } else if (state.mode === 'mouse') {
      if (state.mouse.inside) {
        roll = dead(clamp((state.mouse.x - 0.5) * 2 * 1.9, -1, 1), 0.08);
        vertical = dead(clamp((0.5 - state.mouse.y) * 2.4, -1, 1), 0.1);
      }
      pitch = (state.mouse.left ? 1 : 0) - (state.mouse.right ? 1 : 0);
    }

    // teclado tem prioridade quando alguma tecla de voo está pressionada
    const k = state.keys;
    const kRoll = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const kPitch = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const kUp = k.has('Space');
    const kDown = k.has('ShiftLeft') || k.has('ShiftRight');

    if (kRoll !== 0 || kPitch !== 0 || kUp || kDown) {
      roll = kRoll;
      pitch = kPitch;
      vertical = kUp ? 1 : kDown ? -1 : 0;
    }

    roll = clamp(roll * state.sens, -1, 1);
    pitch = clamp(pitch * state.sens, -1, 1);
    vertical = clamp(vertical * state.sens, -1, 1);

    state.ctrl.roll = lerp(state.ctrl.roll, roll, ease(dt, 10));
    state.ctrl.pitch = lerp(state.ctrl.pitch, pitch, ease(dt, 10));
    state.ctrl.vertical = lerp(state.ctrl.vertical, vertical, ease(dt, 8));
  }

  /* ------------------------------------------------------------------ */
  /* gravador de voo + gráfico de telemetria                             */
  /* ------------------------------------------------------------------ */
  function recReset() {
    state.rec = { samples: [], t0: null, lastAt: 0, lastX: drone.x, lastZ: drone.z, distancia: 0 };
    drawFlightChart();
    updateRecStats();
  }

  function recSample(now) {
    const r = state.rec;
    const voando = drone.y > 0.08;
    if (!voando) {
      if (r.samples.length) { r.lastX = drone.x; r.lastZ = drone.z; }
      return;
    }
    if (r.t0 === null) {
      r.t0 = now;
      r.lastX = drone.x; r.lastZ = drone.z;
    }
    if (now - r.lastAt < 200) return;
    r.lastAt = now;
    const fator = drone.metersPerUnit || 0.1;
    r.distancia += Math.hypot(drone.x - r.lastX, drone.z - r.lastZ) * fator;
    r.samples.push({
      t: (now - r.t0) / 1000,
      alt: drone.altitudeMeters,
      velocidade: drone.speedKmh,
      vertical: drone.verticalMps,
      bateria: drone.battery
    });
    r.lastX = drone.x; r.lastZ = drone.z;
    if (r.samples.length > 3600) r.samples.shift();
  }

  function recStats() {
    const s = state.rec.samples;
    if (!s.length) return null;
    return {
      duracao: s[s.length - 1].t,
      altMax: Math.max.apply(null, s.map(function (a) { return a.alt; })),
      velMax: Math.max.apply(null, s.map(function (a) { return a.velocidade; })),
      distancia: state.rec.distancia
    };
  }

  function updateRecStats() {
    const st = recStats();
    els.recStats.textContent = !st
      ? 'Decole para começar a gravar telemetria.'
      : 'Tempo: ' + fmt(st.duracao, 1) + ' s · Alt. máx.: ' + fmt(st.altMax, 1) + ' m · Vel. máx.: ' +
        fmt(st.velMax, 0) + ' km/h · Percorrido: ' + fmt(st.distancia, 1) + ' m · ' +
        state.rec.samples.length + ' amostras';
  }

  function drawFlightChart() {
    const canvas = els.flightChart;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width; const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0a1220'; ctx.fillRect(0, 0, W, H);
    const s = state.rec.samples;
    ctx.font = '11px "Space Grotesk", sans-serif';
    if (s.length < 2) {
      ctx.fillStyle = '#93a3ba';
      ctx.fillText('Altitude (laranja) e velocidade (ciano) aparecerão aqui durante o voo.', 12, H / 2);
      return;
    }
    const tMax = Math.max(1, s[s.length - 1].t);
    const altMax = Math.max(1, Math.max.apply(null, s.map(function (a) { return a.alt; })));
    const velMax = Math.max(1, Math.max.apply(null, s.map(function (a) { return a.velocidade; })));
    const linha = function (pegValor, max, cor) {
      ctx.strokeStyle = cor; ctx.lineWidth = 2; ctx.beginPath();
      s.forEach(function (a, i) {
        const px = 8 + (a.t / tMax) * (W - 16);
        const py = H - 14 - (pegValor(a) / max) * (H - 32);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.stroke(); ctx.lineWidth = 1;
    };
    linha(function (a) { return a.alt; }, altMax, '#ff7a1a');
    linha(function (a) { return a.velocidade; }, velMax, '#38d0ff');
    ctx.fillStyle = '#ff7a1a'; ctx.fillText('alt máx ' + fmt(altMax, 1) + ' m', 10, 16);
    ctx.fillStyle = '#38d0ff'; ctx.fillText('vel máx ' + fmt(velMax, 0) + ' km/h', 130, 16);
    ctx.fillStyle = '#93a3ba'; ctx.fillText(fmt(tMax, 0) + ' s', W - 42, H - 4);
  }

  function exportFlightCsv() {
    const s = state.rec.samples;
    if (s.length < 2) { toast('Nenhum voo gravado ainda — decole um pouco primeiro.', 2800); return; }
    const linhas = ['tempo_s;altitude_m;velocidade_kmh;vel_vertical_ms;bateria_pct'];
    s.forEach(function (a) {
      linhas.push([a.t.toFixed(2), a.alt.toFixed(2), a.velocidade.toFixed(2), a.vertical.toFixed(2), a.bateria.toFixed(1)].join(';'));
    });
    const blob = new Blob(['\ufeff' + linhas.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'lito-voo-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    toast('Voo exportado em CSV (' + s.length + ' amostras).', 2800);
  }

  /* ------------------------------------------------------------------ */
  /* HUD                                                                 */
  /* ------------------------------------------------------------------ */
  function fmt(v, digits) {
    return v.toFixed(digits).replace('.', ',');
  }

  function updateCmdBadge() {
    const badge = els.cmdBadge;

    if (state.mode === 'camera') {
      badge.hidden = false;
      const cmd = state.cmd;
      if (!cmd) {
        badge.textContent = 'AGUARDANDO MÃOS';
        badge.dataset.command = 'hover';
        badge.dataset.ready = '0';
        return;
      }
      const pct = cmd.ready && cmd.intensity > 0.02 ? ' · ' + Math.round(cmd.intensity * 100) + '%' : '';
      badge.textContent = cmd.arrow + ' ' + cmd.label + pct;
      badge.dataset.command = cmd.command;
      badge.dataset.ready = cmd.ready ? '1' : '0';
    } else if (state.mode === 'mouse') {
      badge.hidden = false;
      badge.textContent = 'MOUSE · botão esq. = frente · botão dir. = trás';
      badge.dataset.command = 'hover';
      badge.dataset.ready = '1';
    } else {
      badge.hidden = true;
    }
  }

  function updateHud() {
    updateCmdBadge();

    const sig = [
      drone.altitudeMeters.toFixed(1),
      Math.round(drone.speedKmh),
      drone.verticalMps.toFixed(1),
      Math.round(drone.battery),
      state.mode,
      state.hands.length,
      state.cmd ? state.cmd.command + ':' + state.cmd.intensity.toFixed(2) : '-'
    ].join('|');
    if (sig === state.hudSig) return;
    state.hudSig = sig;

    els.hudAlt.textContent = fmt(drone.altitudeMeters, 1);
    els.hudSpeed.textContent = String(Math.round(drone.speedKmh));
    const vs = drone.verticalMps;
    els.hudVs.textContent = (vs > 0.05 ? '+' : vs < -0.05 ? '−' : '') + fmt(Math.abs(vs), 1);
    els.hudBat.textContent = String(Math.round(drone.battery));
    els.hudBat.style.color = drone.battery < 20 ? '#ff5d6c' : '';

    const st = drone.status;
    if (st.key !== state.lastStatusKey) {
      state.lastStatusKey = st.key;
      els.statusChip.dataset.state = st.key;
      els.statusChip.textContent = st.label;
    }

    if (!state.lowBatWarned && drone.battery < 20 && drone.battery > 0) {
      state.lowBatWarned = true;
      toast('Bateria baixa! O drone vai pousar sozinho em breve.', 3800);
    }
  }

  /* ------------------------------------------------------------------ */
  /* loop principal                                                      */
  /* ------------------------------------------------------------------ */
  function frame(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - state.lastFrame) / 1000));
    state.lastFrame = now;

    if (state.mode === 'camera') updateHand(now);

    computeControl(dt);

    // pouso automático de segurança quando as mãos somem
    let landing = false;
    if (state.mode === 'camera' && state.hands.length === 0) {
      landing = now - state.lastAnyHand > 1200;
      if (landing && !state.landNotice && drone.y > 0.2) {
        state.landNotice = true;
        toast('Mãos fora de vista — pousando por segurança.', 2600);
      }
    }

    if (landing && !state.wasLanding && state.ble.connected && state.ble.armed) {
      bleDisarm('mãos fora de vista');
    }
    state.wasLanding = landing;

    drone.landing = landing;
    drone.setInput(state.ctrl.roll, state.ctrl.pitch, state.ctrl.vertical);
    drone.update(dt);
    recSample(now);
    drone.render();
    syncHint();

    audio.update(drone.throttle, drone.vy, drone.y > 0.5);

    els.throttleFill.style.height = (clamp(0.5 + 0.5 * state.ctrl.vertical, 0, 1) * 100).toFixed(1) + '%';

    // envia os comandos para o drone real (~25 Hz)
    const b = state.ble;
    if (b.connected && !b.arming && !b.busy && now - b.lastSend >= BLE_SEND_MS) {
      b.lastSend = now;
      const c = state.ctrl;
      bleSend(c.roll.toFixed(2) + ',' + c.pitch.toFixed(2) + ',' + c.vertical.toFixed(2) + '\n');
    }

    state.hudAcc += dt;
    if (state.hudAcc >= 0.08) {
      state.hudAcc = 0;
      updateHud();
      drawFlightChart();
      updateRecStats();
    }

    requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------------ */
  /* eventos                                                             */
  /* ------------------------------------------------------------------ */
  els.btnCamera.addEventListener('click', function () {
    audio.resume();
    startCamera();
  });

  els.btnMouse.addEventListener('click', function () {
    audio.resume();
    if (state.mode === 'mouse') {
      setMouseMode(false);
      toast('Modo mouse desligado.', 1800);
    } else {
      setMouseMode(true);
      toast('Modo mouse: eixo X = esquerda/direita · eixo Y = sobe/desce · botão esquerdo = frente · botão direito = trás.', 5200);
    }
  });

  els.btnReset.addEventListener('click', function () {
    drone.reset();
    state.ctrl.roll = 0;
    state.ctrl.pitch = 0;
    state.ctrl.vertical = 0;
    state.lowBatWarned = false;
    state.landNotice = false;
    state.hudSig = '';
    recReset();
    toast('Voo reiniciado — drone de volta ao ponto de decolagem e gravação limpa.', 2200);
  });

  if (els.btnRecExport) {
    els.btnRecExport.addEventListener('click', exportFlightCsv);
  }
  if (els.btnRecClear) {
    els.btnRecClear.addEventListener('click', function () {
      recReset();
      toast('Gravação limpa. Decole para começar uma nova.', 2200);
    });
  }

  // sensibilidade dos gestos (persistida)
  function applySens(v, salvar) {
    state.sens = clamp(Number(v) || 1, 0.4, 1.8);
    if (els.sensRange) els.sensRange.value = String(state.sens);
    if (els.sensValue) els.sensValue.textContent = fmt(state.sens, 1).replace(',0', ',0') + '×';
    if (salvar) {
      try { localStorage.setItem('lito-sensibilidade', String(state.sens)); } catch (e) {}
    }
  }
  if (els.sensRange) {
    els.sensRange.addEventListener('input', function () { applySens(els.sensRange.value, true); });
  }
  try {
    const sensSalva = parseFloat(localStorage.getItem('lito-sensibilidade') || '');
    if (Number.isFinite(sensSalva)) applySens(sensSalva, false);
    else applySens(1, false);
  } catch (e) { applySens(state.sens, false); }

  els.btnSound.addEventListener('click', function () {
    audio.setEnabled(!audio.enabled);
    els.btnSound.setAttribute('aria-pressed', String(audio.enabled));
    els.btnSound.textContent = audio.enabled ? 'Som: ligado' : 'Som: desligado';
    if (audio.enabled) audio.resume();
  });

  els.btnBle.addEventListener('click', function () {
    bleConnect();
  });

  els.btnArm.addEventListener('click', function () {
    bleArm();
  });

  // mouse / toque sobre a cena
  function pointerPos(e) {
    const r = els.stage.getBoundingClientRect();
    state.mouse.x = clamp((e.clientX - r.left) / r.width, 0, 1);
    state.mouse.y = clamp((e.clientY - r.top) / r.height, 0, 1);
    state.mouse.inside = true;
    state.mouse.left = (e.buttons & 1) === 1;
    state.mouse.right = (e.buttons & 2) === 2;
  }

  els.stage.addEventListener('pointermove', pointerPos);
  els.stage.addEventListener('pointerdown', function (e) {
    audio.resume();
    pointerPos(e);
  });
  els.stage.addEventListener('pointerleave', function () {
    state.mouse.inside = false;
    state.mouse.left = false;
    state.mouse.right = false;
  });
  els.stage.addEventListener('pointercancel', function () {
    state.mouse.inside = false;
    state.mouse.left = false;
    state.mouse.right = false;
  });
  els.stage.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  window.addEventListener('pointerup', function () {
    state.mouse.left = false;
    state.mouse.right = false;
  });

  // teclado
  window.addEventListener('keydown', function (e) {
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;

    if (e.code === 'KeyR') {
      els.btnReset.click();
      return;
    }
    if (CONTROL_KEYS.indexOf(e.code) !== -1) {
      if (e.code === 'Space' || e.code.indexOf('Arrow') === 0) e.preventDefault();
      audio.resume();
      const wasEmpty = state.keys.size === 0;
      state.keys.add(e.code);
      if (wasEmpty && state.mode === 'idle') updateModeUi();
    }
  });

  window.addEventListener('keyup', function (e) {
    state.keys.delete(e.code);
    if (state.keys.size === 0 && state.mode === 'idle') updateModeUi();
  });

  window.addEventListener('blur', function () {
    const had = state.keys.size > 0;
    state.keys.clear();
    if (had && state.mode === 'idle') updateModeUi();
  });

  document.addEventListener('visibilitychange', function () {
    state.lastFrame = performance.now();
    if (document.hidden && state.ble.connected && state.ble.armed) {
      bleDisarm('aba oculta');
    }
  });

  // ao sair da página, tenta cortar os motores
  window.addEventListener('beforeunload', function () {
    const rx = state.ble.rx;
    if (!state.ble.connected || !rx) return;
    try {
      const data = new TextEncoder().encode('DISARM\n');
      if (rx.writeValueWithoutResponse) rx.writeValueWithoutResponse(data);
      else rx.writeValue(data);
    } catch (e) {}
  });

  window.addEventListener('resize', function () {
    drone.resize();
  });

  if (window.ResizeObserver) {
    new ResizeObserver(function () { drone.resize(); }).observe(els.stage);
  }

  // primeiro gesto do usuário libera o áudio
  window.addEventListener('pointerdown', function once() {
    audio.resume();
    window.removeEventListener('pointerdown', once);
  });

  /* ------------------------------------------------------------------ */
  /* início                                                              */
  /* ------------------------------------------------------------------ */
  updateModeUi();
  updateHud();
  drawFlightChart();
  updateRecStats();
  requestAnimationFrame(function (t) {
    state.lastFrame = t;
    requestAnimationFrame(frame);
  });
})();
