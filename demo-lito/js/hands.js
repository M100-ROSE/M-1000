/* LITO — leitura de duas mãos via MediaPipe Tasks Vision (HandLandmarker) */
(function () {
  'use strict';

  const VERSION = '0.10.14';
  const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + VERSION;
  const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

  const CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [17, 18], [18, 19], [19, 20],
    [0, 17]
  ];

  const GESTURE_LABEL = {
    open: 'ABERTA',
    fist: 'FECHADA',
    fold: 'DOBRADA',
    none: '—'
  };

  const COMMANDS = {
    forward: { label: 'FRENTE', arrow: '▲' },
    back: { label: 'TRÁS', arrow: '▼' },
    left: { label: 'ESQUERDA', arrow: '◀' },
    right: { label: 'DIREITA', arrow: '▶' },
    up: { label: 'SUBINDO', arrow: '↑' },
    down: { label: 'DESCENDO', arrow: '↓' },
    hover: { label: 'PAIRANDO', arrow: '●' }
  };

  let landmarker = null;
  let loading = null;

  function clamp(v, a, b) {
    return Math.min(b, Math.max(a, v));
  }

  async function load() {
    if (landmarker) return landmarker;
    if (loading) return loading;

    loading = (async function () {
      const vision = await import(CDN + '/vision_bundle.mjs');
      const fileset = await vision.FilesetResolver.forVisionTasks(CDN + '/wasm');

      const options = function (delegate) {
        return {
          baseOptions: { modelAssetPath: MODEL, delegate: delegate },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5
        };
      };

      try {
        landmarker = await vision.HandLandmarker.createFromOptions(fileset, options('GPU'));
      } catch (e) {
        landmarker = await vision.HandLandmarker.createFromOptions(fileset, options('CPU'));
      }
      return landmarker;
    })();

    try {
      return await loading;
    } catch (err) {
      loading = null;
      throw err;
    }
  }

  /* Medição ao vivo (demo do portfólio): ms por quadro (média móvel) e fps,
     exibidos em #demo-stats para o visitante ver o número neste aparelho. */
  let detMs = 0, detFrames = 0, detWindowStart = 0, detFps = 0, detLastUi = 0;

  function detect(video, timestamp) {
    if (!landmarker) return null;
    const t0 = performance.now();
    let res;
    try {
      res = landmarker.detectForVideo(video, timestamp);
    } catch (e) {
      return null;
    }
    const dur = performance.now() - t0;
    detMs = detMs ? detMs * .85 + dur * .15 : dur;
    const now = performance.now();
    detFrames++;
    if (!detWindowStart) detWindowStart = now;
    if (now - detWindowStart >= 1000) { detFps = detFrames; detFrames = 0; detWindowStart = now; }
    if (now - detLastUi > 500) {
      detLastUi = now;
      const el = document.getElementById('demo-stats');
      const fps = detFps || (detWindowStart && now > detWindowStart ? Math.round(detFrames * 1000 / (now - detWindowStart)) : 0);
      if (el) el.textContent = 'Detecção neste aparelho: ~' + detMs.toFixed(1) + ' ms/quadro · ' + fps + ' fps · 21 pontos por mão';
    }
    return res;
  }

  /* ------------------------------------------------------------------ */
  /* geometria de uma mão                                               */
  /* ------------------------------------------------------------------ */
  function handMetrics(lm, aspect) {
    const palmIds = [0, 5, 9, 13, 17];
    let px = 0;
    let py = 0;
    for (let i = 0; i < palmIds.length; i++) {
      px += lm[palmIds[i]].x;
      py += lm[palmIds[i]].y;
    }
    px /= palmIds.length;
    py /= palmIds.length;

    const d = function (a, b) {
      return Math.hypot((lm[a].x - lm[b].x) * aspect, lm[a].y - lm[b].y);
    };
    const handSize = Math.max(d(0, 9), 0.0001);

    // dedo estendido: a ponta fica mais longe do punho que a articulação média
    const extended = function (tip, pip) {
      return d(0, tip) > d(0, pip) * 1.12;
    };

    const index = extended(8, 6);
    const middle = extended(12, 10);
    const ring = extended(16, 14);
    const pinky = extended(20, 18);
    const count = (index ? 1 : 0) + (middle ? 1 : 0) + (ring ? 1 : 0) + (pinky ? 1 : 0);

    let gesture = 'none';
    if (index && count >= 3) {
      gesture = 'open';                              // mão aberta
    } else if (!index && middle && ring) {
      gesture = 'fold';                              // indicador dobrado, 3 dedos em pé
    } else if (count <= 1) {
      gesture = 'fist';                              // mão fechada
    }

    const pinch = d(4, 8) / handSize;
    const openness = clamp((pinch - 0.18) / (1.35 - 0.18), 0, 1);

    return {
      landmarks: lm,
      palm: { x: 1 - px, y: py },
      gesture: gesture,
      fingers: { index: index, middle: middle, ring: ring, pinky: pinky },
      handSize: handSize,
      pinch: pinch,
      openness: openness
    };
  }

  /** Resultado do MediaPipe → lista ordenada (esquerda, direita) no referencial espelhado. */
  function readHands(result, aspect) {
    const raw = result && result.landmarks ? result.landmarks : [];
    const list = [];
    for (let i = 0; i < raw.length; i++) {
      if (raw[i] && raw[i].length >= 21) list.push(handMetrics(raw[i], aspect));
    }
    list.sort(function (a, b) { return a.palm.x - b.palm.x; });

    return list.map(function (h, i) {
      const left = i === 0;
      h.side = left ? 'left' : 'right';
      h.sideLabel = left ? 'ESQ' : 'DIR';
      h.color = left ? '#ff7a1a' : '#38d0ff';
      return h;
    });
  }

  /* ------------------------------------------------------------------ */
  /* combinações de gestos → comando de voo                             */
  /* ------------------------------------------------------------------ */
  function interpret(hands) {
    const base = {
      command: 'hover',
      label: COMMANDS.hover.label,
      arrow: COMMANDS.hover.arrow,
      roll: 0,
      pitch: 0,
      vertical: 0,
      intensity: 0,
      ready: false,
      hands: hands ? hands.length : 0
    };

    if (!hands || hands.length < 2) {
      base.label = hands && hands.length === 1 ? 'USE AS DUAS MÃOS' : 'MOSTRE AS DUAS MÃOS';
      base.arrow = '✋';
      return base;
    }

    const left = hands[0];
    const right = hands[1];
    const L = left.gesture;
    const R = right.gesture;

    // altura média das mãos na tela (0 = topo, 1 = base)
    const avgY = (left.palm.y + right.palm.y) / 2;
    const speed = clamp((0.9 - avgY) / 0.7, 0, 1);

    function make(command, extra) {
      const c = COMMANDS[command];
      const out = {
        command: command,
        label: c.label,
        arrow: c.arrow,
        roll: 0,
        pitch: 0,
        vertical: 0,
        intensity: 0,
        ready: true,
        hands: 2
      };
      if (extra) {
        if (extra.roll !== undefined) out.roll = extra.roll;
        if (extra.pitch !== undefined) out.pitch = extra.pitch;
        if (extra.vertical !== undefined) out.vertical = extra.vertical;
        if (extra.intensity !== undefined) out.intensity = extra.intensity;
      }
      return out;
    }

    // mãos com indicador e polegar dobrados: esquerda acima = sobe, abaixo = desce
    if (L === 'fold' && R === 'fold') {
      const dy = right.palm.y - left.palm.y; // > 0 → mão esquerda acima
      const dist = Math.abs(dy);
      if (dist < 0.045) return make('hover', { intensity: 0 });

      const power = clamp((dist - 0.045) / 0.3, 0.15, 1);
      return dy > 0
        ? make('up', { vertical: power, intensity: power })
        : make('down', { vertical: -power, intensity: power });
    }

    if (L === 'open' && R === 'open') {
      return make('forward', { pitch: speed, intensity: speed });
    }
    if (L === 'fist' && R === 'fist') {
      return make('back', { pitch: -speed, intensity: speed });
    }
    if (L === 'open' && R === 'fist') {
      return make('left', { roll: -speed, intensity: speed });
    }
    if (L === 'fist' && R === 'open') {
      return make('right', { roll: speed, intensity: speed });
    }

    return make('hover', { intensity: 0 });
  }

  /* ------------------------------------------------------------------ */
  /* overlay da câmera                                                  */
  /* ------------------------------------------------------------------ */
  function roundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(x, y, w, h, r);
    } else {
      ctx.rect(x, y, w, h);
    }
  }

  function pill(ctx, x, y, w, h, color, textColor, text, fontPx) {
    ctx.fillStyle = 'rgba(7, 12, 20, 0.84)';
    roundedRect(ctx, x, y, w, h, Math.min(8, h / 2));
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = textColor;
    ctx.font = '600 ' + fontPx + 'px "Space Grotesk", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + w / 2, y + h / 2 + 0.5);
    ctx.textAlign = 'start';
    ctx.textBaseline = 'alphabetic';
  }

  function drawOverlay(ctx, width, height, hands, cmd) {
    ctx.clearRect(0, 0, width, height);
    if (!hands || !hands.length) return;

    const px = function (p) { return p.x * width; };
    const py = function (p) { return p.y * height; };

    for (let h = 0; h < hands.length; h++) {
      const hand = hands[h];
      const lm = hand.landmarks;

      // esqueleto espelhado
      ctx.save();
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
      ctx.lineWidth = Math.max(1.6, width * 0.0035);
      ctx.lineCap = 'round';
      ctx.strokeStyle = hand.color;
      ctx.globalAlpha = 0.8;
      ctx.shadowColor = hand.color;
      ctx.shadowBlur = 8;

      for (let i = 0; i < CONNECTIONS.length; i++) {
        const a = lm[CONNECTIONS[i][0]];
        const b = lm[CONNECTIONS[i][1]];
        ctx.beginPath();
        ctx.moveTo(px(a), py(a));
        ctx.lineTo(px(b), py(b));
        ctx.stroke();
      }

      ctx.shadowBlur = 0;
      for (let i = 0; i < lm.length; i++) {
        const big = i === 0 || i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
        ctx.beginPath();
        ctx.arc(px(lm[i]), py(lm[i]), big ? width * 0.009 : width * 0.005, 0, Math.PI * 2);
        ctx.fillStyle = big ? hand.color : 'rgba(230, 245, 255, 0.9)';
        ctx.fill();
      }
      ctx.restore();

      // etiqueta da mão
      const font = Math.max(9, Math.round(width * 0.026));
      const text = hand.sideLabel + ' · ' + GESTURE_LABEL[hand.gesture];
      const tw = ctx.measureText(text).width + 22;
      const bh = font + 9;
      let bx = hand.palm.x * width - tw / 2;
      let by = hand.palm.y * height + width * 0.035;
      bx = clamp(bx, 4, width - tw - 4);
      by = clamp(by, 4, height - bh - 4);
      pill(ctx, bx, by, tw, bh, hand.color, hand.color, text, font);
    }

    // ligação entre as mãos quando o comando é vertical
    if (cmd && cmd.ready && (cmd.command === 'up' || cmd.command === 'down') && hands.length === 2) {
      const a = hands[0].palm;
      const b = hands[1].palm;
      const ax = a.x * width;
      const ay = a.y * height;
      const bx2 = b.x * width;
      const by2 = b.y * height;

      ctx.save();
      ctx.strokeStyle = 'rgba(255, 200, 74, 0.75)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx2, by2);
      ctx.stroke();
      ctx.setLineDash([]);
      const mx = (ax + bx2) / 2;
      const my = (ay + by2) / 2;
      ctx.fillStyle = 'rgba(255, 200, 74, 0.95)';
      ctx.beginPath();
      ctx.arc(mx, my, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // comando atual no topo
    if (cmd) {
      const font = Math.max(10, Math.round(width * 0.03));
      const pct = cmd.intensity > 0.01 ? ' · ' + Math.round(cmd.intensity * 100) + '%' : '';
      const text = cmd.ready ? cmd.arrow + ' ' + cmd.label + pct : cmd.arrow + ' ' + cmd.label;
      const tw = ctx.measureText(text).width + 26;
      const bh = font + 11;
      const bx = (width - tw) / 2;
      const by = 8;
      const accent = !cmd.ready
        ? 'rgba(255, 200, 74, 0.9)'
        : cmd.command === 'hover'
          ? 'rgba(147, 163, 186, 0.85)'
          : 'rgba(56, 208, 255, 0.9)';
      pill(ctx, bx, by, tw, bh, accent, '#e8eef7', text, font);
    }
  }

  window.LitoHands = {
    load: load,
    detect: detect,
    readHands: readHands,
    interpret: interpret,
    drawOverlay: drawOverlay,
    GESTURE_LABEL: GESTURE_LABEL,
    CONNECTIONS: CONNECTIONS
  };
})();
