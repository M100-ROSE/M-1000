/* LITO — simulação e renderização do drone em Canvas 2D */
(function () {
  'use strict';

  const clamp = function (v, a, b) { return Math.min(b, Math.max(a, v)); };
  const lerp = function (a, b, t) { return a + (b - a) * t; };
  const ease = function (dt, rate) { return 1 - Math.exp(-dt * rate); };

  const MAX_ALT = 140;          // unidades de simulação
  const HOVER_THROTTLE = 0.42;  // acelerador "visual" equivalente a pairar
  const METERS_PER_UNIT = 0.1;  // 140 unidades = 14 m

  // gerador determinístico simples para os faróis de navegação
  let seed = 20261214;
  function rnd() {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  }

  const BEACONS = [];
  for (let i = 0; i < 26; i++) {
    const x = (rnd() * 2 - 1) * 240;
    const z = 30 + rnd() * 360;
    if (Math.abs(x) < 26 && z < 60) continue;
    BEACONS.push({
      x: x,
      z: z,
      c: rnd() > 0.5 ? '56, 208, 255' : '255, 122, 26'
    });
  }

  class Drone {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.input = { roll: 0, pitch: 0, vertical: 0 };
      this.W = 1;
      this.H = 1;
      this.dpr = 1;
      this.clouds = [];
      for (let i = 0; i < 22; i++) {
        this.clouds.push({
          x: (rnd() * 2 - 1) * 320,
          y: 45 + rnd() * 150,
          z: rnd() * 520 - 80,
          r: 10 + rnd() * 20
        });
      }
      this.propPhase = [0, 1.6, 3.2, 4.8];
      this.resize();
      this.reset();
    }

    reset() {
      this.x = 0;
      this.y = 0;
      this.z = 0;
      this.vx = 0;
      this.vy = 0;
      this.vz = 0;
      this.roll = 0;
      this.pitch = 0;
      this.throttle = 0;
      this.landing = false;
      this.battery = 100;
      this.time = 0;
      this.camX = 0;
      this.camY = 15;
      this.camZ = -62;
      this.forcingLand = false;
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.W = Math.max(1, rect.width);
      this.H = Math.max(1, rect.height);
      this.canvas.width = Math.round(this.W * this.dpr);
      this.canvas.height = Math.round(this.H * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.cx = this.W / 2;
      this.horizon = this.H * 0.38;
      this.f = Math.max(this.H * 0.78, 320);
    }

    /** roll -1..1 (direita), pitch -1..1 (frente), vertical -1..1 (sobe/desce) */
    setInput(roll, pitch, vertical) {
      this.input.roll = clamp(roll || 0, -1, 1);
      this.input.pitch = clamp(pitch || 0, -1, 1);
      this.input.vertical = clamp(vertical || 0, -1, 1);
    }

    get metersPerUnit() { return METERS_PER_UNIT; }
    get altitudeMeters() { return this.y * METERS_PER_UNIT; }
    get speedKmh() { return Math.hypot(this.vx, this.vz) * METERS_PER_UNIT * 3.6; }
    get verticalMps() { return this.vy * METERS_PER_UNIT; }

    get status() {
      if (this.battery <= 0 && this.y <= 0.01) return { key: 'bateria', label: 'BATERIA ESGOTADA' };
      if (this.y <= 0.01) {
        return this.throttle > HOVER_THROTTLE + 0.02
          ? { key: 'decolando', label: 'DECOLANDO' }
          : { key: 'solo', label: 'EM SOLO' };
      }
      if (this.vy < -2.5) return { key: 'descendo', label: 'DESCIDA' };
      if (this.vy > 2.5) return { key: 'subindo', label: 'SUBINDO' };
      return { key: 'pairando', label: 'PAIRANDO' };
    }

    update(dt) {
      this.time += dt;
      const inp = this.input;

      // comando vertical: -1 desce, 0 paira, +1 sobe
      const vertical = this.landing ? -1 : clamp(inp.vertical, -1, 1);
      const throttleTarget = clamp(HOVER_THROTTLE + vertical * 0.58, 0, 1);
      this.throttle = lerp(this.throttle, throttleTarget, ease(dt, 5.5));
      this.roll = lerp(this.roll, this.landing ? 0 : inp.roll, ease(dt, 7));
      this.pitch = lerp(this.pitch, this.landing ? 0 : inp.pitch, ease(dt, 7));

      // bateria
      if (this.battery > 0) {
        const drain = 0.16 + this.throttle * 0.8 + Math.abs(this.roll) * 0.16 + Math.abs(this.pitch) * 0.1;
        this.battery = Math.max(0, this.battery - dt * drain * 0.28);
      }
      if (this.battery <= 0) this.forcingLand = true;

      // eixo vertical
      let vyTarget = vertical * 58;
      if (this.forcingLand) vyTarget = -26;
      if (this.y <= 0.001 && vyTarget < 0) vyTarget = 0;
      if (this.y >= MAX_ALT && vyTarget > 0) vyTarget = 0;
      this.vy = lerp(this.vy, vyTarget, ease(dt, 3.4));
      this.y = clamp(this.y + this.vy * dt, 0, MAX_ALT);
      if (this.y === 0 && this.vy < 0) this.vy = 0;
      if (this.y === MAX_ALT && this.vy > 0) this.vy = 0;

      // autoridade lateral cresce com a altitude (no chão o drone fica parado)
      const auth = this.landing ? 0 : clamp(this.y / 8, 0, 1);
      const vxTarget = this.roll * 48 * auth;
      const vzTarget = this.pitch * 54 * auth;
      this.vx = lerp(this.vx, vxTarget, ease(dt, 2.4));
      this.vz = lerp(this.vz, vzTarget, ease(dt, 2.4));
      this.x += this.vx * dt;
      this.z += this.vz * dt;

      if (this.x < -300) { this.x = -300; this.vx = 0; }
      if (this.x > 300) { this.x = 300; this.vx = 0; }
      if (this.z < -140) { this.z = -140; this.vz = 0; }
      if (this.z > 430) { this.z = 430; this.vz = 0; }

      // câmera perseguidora
      this.camX = lerp(this.camX, this.x, ease(dt, 3));
      this.camZ = lerp(this.camZ, this.z - 62, ease(dt, 3));
      this.camY = lerp(this.camY, 15 + this.y * 0.9, ease(dt, 3.4));

      // rotação das hélices
      const spin = 7 + this.throttle * 48;
      for (let i = 0; i < 4; i++) {
        this.propPhase[i] += dt * spin * (i % 2 === 0 ? 1 : -1);
      }
    }

    project(wx, wy, wz) {
      const dz = wz - this.camZ;
      if (dz < 3) return null;
      const s = this.f / dz;
      return {
        x: this.cx + (wx - this.camX) * s,
        y: this.horizon - (wy - this.camY) * s,
        s: s,
        dz: dz
      };
    }

    /* ------------------------------------------------------------------ */
    /* render                                                             */
    /* ------------------------------------------------------------------ */
    render() {
      const ctx = this.ctx;
      const W = this.W;
      const H = this.H;

      ctx.clearRect(0, 0, W, H);
      this.drawSky(ctx, W, H);
      this.drawGround(ctx, W, H);
      this.drawPad(ctx);
      this.drawBeacons(ctx);

      const center = this.project(this.x, this.y, this.z);
      const droneDz = center ? center.dz : 0;

      const far = [];
      const near = [];
      for (let i = 0; i < this.clouds.length; i++) {
        const c = this.clouds[i];
        const dz = c.z - this.camZ;
        if (dz < 8) continue;
        if (dz > droneDz) far.push(c);
        else near.push(c);
      }
      far.sort(function (a, b) { return (b.z - a.z); });
      near.sort(function (a, b) { return (b.z - a.z); });

      for (let i = 0; i < far.length; i++) this.drawCloud(ctx, far[i]);
      this.drawShadow(ctx, center);
      if (center) this.drawDrone(ctx, center);
      for (let i = 0; i < near.length; i++) this.drawCloud(ctx, near[i]);

      this.drawVignette(ctx, W, H);
    }

    drawSky(ctx, W, H) {
      const hz = this.horizon;

      const sky = ctx.createLinearGradient(0, 0, 0, hz + 2);
      sky.addColorStop(0, '#04080f');
      sky.addColorStop(0.5, '#0a1728');
      sky.addColorStop(0.85, '#1b2b45');
      sky.addColorStop(1, '#3a4058');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, hz + 2);

      const sunX = W * 0.7;
      const sunY = hz - H * 0.03;
      const glow = ctx.createRadialGradient(sunX, sunY, 1, sunX, sunY, H * 0.3);
      glow.addColorStop(0, 'rgba(255, 186, 120, 0.5)');
      glow.addColorStop(0.25, 'rgba(255, 122, 26, 0.16)');
      glow.addColorStop(1, 'rgba(255, 122, 26, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(sunX - H * 0.32, sunY - H * 0.32, H * 0.64, H * 0.64);

      // silhueta de montanhas distantes
      ctx.beginPath();
      ctx.moveTo(0, hz + 2);
      for (let x = 0; x <= W; x += 6) {
        const y = hz - (H * 0.028 + Math.sin(x * 0.0052 + 1.2) * H * 0.02 + Math.sin(x * 0.016 + 0.3) * H * 0.008);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, hz + 2);
      ctx.closePath();
      ctx.fillStyle = 'rgba(12, 20, 34, 0.85)';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, hz + 2);
      for (let x = 0; x <= W; x += 6) {
        const y = hz - (H * 0.012 + Math.sin(x * 0.008 + 3.4) * H * 0.011 + Math.sin(x * 0.02) * H * 0.005);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, hz + 2);
      ctx.closePath();
      ctx.fillStyle = 'rgba(8, 14, 25, 0.92)';
      ctx.fill();
    }

    drawGround(ctx, W, H) {
      const hz = this.horizon;

      const ground = ctx.createLinearGradient(0, hz, 0, H);
      ground.addColorStop(0, '#16293c');
      ground.addColorStop(0.35, '#0d1a29');
      ground.addColorStop(1, '#060b13');
      ctx.fillStyle = ground;
      ctx.fillRect(0, hz - 1, W, H - hz + 1);

      // brilho do sol refletido no chão
      const sunX = W * 0.7;
      const refl = ctx.createRadialGradient(sunX, hz + 8, 2, sunX, hz + 8, H * 0.42);
      refl.addColorStop(0, 'rgba(255, 140, 60, 0.16)');
      refl.addColorStop(1, 'rgba(255, 140, 60, 0)');
      ctx.fillStyle = refl;
      ctx.fillRect(0, hz - 2, W, H - hz + 2);

      ctx.lineWidth = 1;

      // linhas longitudinais (paralelas à direção de voo)
      const x0 = Math.floor((this.camX - 260) / 12) * 12;
      for (let gx = x0; gx <= this.camX + 260; gx += 12) {
        const farP = this.project(gx, 0, this.camZ + 300);
        const nearP = this.project(gx, 0, this.camZ + 4);
        if (!farP || !nearP) continue;
        const fade = clamp(1 - Math.abs(gx - this.camX) / 280, 0, 1);
        ctx.strokeStyle = 'rgba(110, 185, 255, ' + (0.035 + 0.1 * fade).toFixed(3) + ')';
        ctx.beginPath();
        ctx.moveTo(nearP.x, nearP.y);
        ctx.lineTo(farP.x, farP.y);
        ctx.stroke();
      }

      // linhas transversais (profundidade)
      const z0 = Math.ceil((this.camZ + 5) / 12) * 12;
      for (let gz = z0; gz <= this.camZ + 300; gz += 12) {
        const p1 = this.project(this.camX - 280, 0, gz);
        const p2 = this.project(this.camX + 280, 0, gz);
        if (!p1 || !p2) continue;
        const dz = gz - this.camZ;
        const fade = clamp(1 - dz / 300, 0, 1);
        ctx.strokeStyle = 'rgba(110, 185, 255, ' + (0.03 + 0.16 * fade * fade).toFixed(3) + ')';
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }

      // marca do horizonte
      ctx.strokeStyle = 'rgba(120, 170, 220, 0.18)';
      ctx.beginPath();
      ctx.moveTo(0, hz);
      ctx.lineTo(W, hz);
      ctx.stroke();
    }

    drawPad(ctx) {
      const r = 17;
      const pts = [];
      const corners = [[-r, -r], [r, -r], [r, r], [-r, r]];
      for (let i = 0; i < corners.length; i++) {
        const p = this.project(corners[i][0], 0.08, corners[i][1]);
        if (!p) return;
        pts.push(p);
      }

      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 122, 26, 0.12)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 160, 90, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const c = this.project(0, 0.09, 0);
      if (!c) return;
      ctx.beginPath();
      ctx.arc(c.x, c.y, Math.max(2, c.s * 10), 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 175, 110, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 190, 140, 0.75)';
      ctx.font = '700 ' + Math.max(9, Math.round(c.s * 11)) + 'px "Syne", "Space Grotesk", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('L', c.x, c.y + 1);
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';
    }

    drawBeacons(ctx) {
      const list = [];
      for (let i = 0; i < BEACONS.length; i++) {
        const b = BEACONS[i];
        const base = this.project(b.x, 0, b.z);
        const top = this.project(b.x, 10, b.z);
        if (!base || !top) continue;
        if (base.x < -80 || base.x > this.W + 80) continue;
        list.push({ b: b, base: base, top: top });
      }
      list.sort(function (a, c) { return c.base.dz - a.base.dz; });

      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const fade = clamp(1 - item.base.dz / 330, 0, 1);
        if (fade <= 0.02) continue;
        const a = 0.12 + 0.55 * fade;

        ctx.strokeStyle = 'rgba(130, 170, 210, ' + (a * 0.55).toFixed(3) + ')';
        ctx.lineWidth = Math.max(1, item.base.s * 0.35);
        ctx.beginPath();
        ctx.moveTo(item.base.x, item.base.y);
        ctx.lineTo(item.top.x, item.top.y);
        ctx.stroke();

        const r = Math.max(1.6, item.top.s * 1.7);
        ctx.beginPath();
        ctx.arc(item.top.x, item.top.y, r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(' + item.b.c + ', ' + (0.25 + 0.6 * fade).toFixed(3) + ')';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(item.top.x, item.top.y, r * 2.4, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(' + item.b.c + ', ' + (0.06 * fade).toFixed(3) + ')';
        ctx.fill();
      }
    }

    drawCloud(ctx, c) {
      const p = this.project(c.x, c.y, c.z);
      if (!p) return;
      if (p.x < -this.W * 0.4 || p.x > this.W * 1.4) return;
      const fade = clamp(1 - p.dz / 620, 0, 1);
      if (fade <= 0.03) return;
      const r = Math.max(3, c.r * p.s);

      const g = ctx.createRadialGradient(p.x, p.y, r * 0.1, p.x, p.y, r * 2.2);
      g.addColorStop(0, 'rgba(200, 222, 250, ' + (0.12 * fade).toFixed(3) + ')');
      g.addColorStop(0.5, 'rgba(170, 200, 240, ' + (0.06 * fade).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(160, 190, 230, 0)');

      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    drawShadow(ctx, center) {
      const s = this.project(this.x, 0.02, this.z);
      if (!s) return;
      const h = clamp(this.y / 90, 0, 1);
      const alpha = 0.34 * (1 - h * 0.82) + 0.04;
      const rad = Math.max(3, s.s * (10 + h * 10));

      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.scale(1, 0.38);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rad);
      g.addColorStop(0, 'rgba(0, 0, 0, ' + alpha.toFixed(3) + ')');
      g.addColorStop(0.7, 'rgba(0, 0, 0, ' + (alpha * 0.45).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    drawDrone(ctx, p) {
      const s = p.s;
      const t = clamp(this.throttle, 0, 1);

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(this.roll * 0.42);
      const squash = 1 - 0.24 * Math.abs(this.pitch);
      ctx.scale(s * squash, s);
      ctx.translate(0, -this.pitch * 1.4);

      const motors = [
        [-8.4, -3.6], [8.4, -3.6],
        [-8.4, 3.6], [8.4, 3.6]
      ];

      // skids
      ctx.strokeStyle = 'rgba(12, 17, 26, 0.85)';
      ctx.lineWidth = 0.9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-6, 6.2);
      ctx.quadraticCurveTo(0, 7.6, 6, 6.2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-4.5, 5.0);
      ctx.lineTo(-6, 6.2);
      ctx.moveTo(4.5, 5.0);
      ctx.lineTo(6, 6.2);
      ctx.stroke();

      // braços
      for (let i = 0; i < motors.length; i++) {
        const m = motors[i];
        ctx.strokeStyle = '#232c3d';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(m[0], m[1]);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(120, 150, 190, 0.5)';
        ctx.lineWidth = 0.35;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(m[0], m[1]);
        ctx.stroke();
      }

      // motores
      for (let i = 0; i < motors.length; i++) {
        const m = motors[i];
        ctx.beginPath();
        ctx.arc(m[0], m[1], 1.7, 0, Math.PI * 2);
        ctx.fillStyle = '#0c1119';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(m[0], m[1], 1.7, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(150, 180, 215, 0.35)';
        ctx.lineWidth = 0.25;
        ctx.stroke();
      }

      // hélices
      for (let i = 0; i < motors.length; i++) {
        const m = motors[i];
        const phase = this.propPhase[i];
        const discAlpha = 0.05 + t * 0.16;

        ctx.beginPath();
        ctx.ellipse(m[0], m[1], 5.4, 1.05 + t * 1.5, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(190, 222, 255, ' + discAlpha.toFixed(3) + ')';
        ctx.fill();
        ctx.strokeStyle = 'rgba(200, 230, 255, ' + (0.22 + t * 0.3).toFixed(3) + ')';
        ctx.lineWidth = 0.28;
        ctx.stroke();

        const bladeAlpha = 0.28 + t * 0.55;
        ctx.strokeStyle = 'rgba(228, 240, 255, ' + bladeAlpha.toFixed(3) + ')';
        ctx.lineWidth = 0.55;
        ctx.beginPath();
        ctx.moveTo(m[0] - Math.cos(phase) * 5.1, m[1] - Math.sin(phase) * 0.9);
        ctx.lineTo(m[0] + Math.cos(phase) * 5.1, m[1] + Math.sin(phase) * 0.9);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(m[0] - Math.cos(phase + 1.4) * 4.4, m[1] - Math.sin(phase + 1.4) * 0.8);
        ctx.lineTo(m[0] + Math.cos(phase + 1.4) * 4.4, m[1] + Math.sin(phase + 1.4) * 0.8);
        ctx.stroke();
      }

      // corpo
      const body = ctx.createLinearGradient(0, -4.2, 0, 4.6);
      body.addColorStop(0, '#3a465c');
      body.addColorStop(0.5, '#1c2432');
      body.addColorStop(1, '#0f151f');
      ctx.beginPath();
      ctx.ellipse(0, 0, 5.4, 3.9, 0, 0, Math.PI * 2);
      ctx.fillStyle = body;
      ctx.fill();
      ctx.strokeStyle = 'rgba(150, 180, 215, 0.28)';
      ctx.lineWidth = 0.3;
      ctx.stroke();

      // faixa laranja central
      ctx.beginPath();
      ctx.ellipse(0, 0.15, 4.55, 1.0, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#ff7a1a';
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(0, -0.2, 4.0, 0.32, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 214, 175, 0.5)';
      ctx.fill();

      // sensor frontal (câmera do drone)
      ctx.beginPath();
      ctx.ellipse(0, -3.0, 2.1, 0.95, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#101722';
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(0, -3.0, 1.75, 0.66, 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(140, 205, 255, 0.4)';
      ctx.lineWidth = 0.3;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -3.0, 0.7, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(120, 225, 255, 0.95)';
      ctx.fill();

      // nome
      ctx.fillStyle = 'rgba(235, 244, 255, 0.92)';
      ctx.font = '600 1.75px "Syne", "Space Grotesk", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('LITO', 0, 2.15);
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';

      // LEDs (frente ciano, trás vermelho piscando)
      for (let i = 0; i < motors.length; i++) {
        const m = motors[i];
        const front = m[1] < 0;
        const blink = front || Math.sin(this.time * 6) > -0.2;
        if (!blink) continue;
        ctx.beginPath();
        ctx.arc(m[0], m[1] + (front ? -1.05 : 1.05), 0.75, 0, Math.PI * 2);
        ctx.fillStyle = front ? 'rgba(120, 235, 255, 0.95)' : 'rgba(255, 80, 90, 0.9)';
        ctx.shadowColor = front ? 'rgba(120, 235, 255, 0.9)' : 'rgba(255, 80, 90, 0.9)';
        ctx.shadowBlur = 5;
        ctx.fill();
        ctx.shadowBlur = 0;
      }

      ctx.restore();
    }

    drawVignette(ctx, W, H) {
      const g = ctx.createRadialGradient(W / 2, H * 0.52, Math.min(W, H) * 0.35, W / 2, H * 0.52, Math.max(W, H) * 0.78);
      g.addColorStop(0, 'rgba(0, 0, 0, 0)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0.42)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
  }

  window.LitoDrone = {
    Drone: Drone,
    MAX_ALT: MAX_ALT,
    HOVER_THROTTLE: HOVER_THROTTLE,
    METERS_PER_UNIT: METERS_PER_UNIT
  };
})();
