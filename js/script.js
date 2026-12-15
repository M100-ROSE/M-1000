const nameSvg = document.querySelector('.name-blob');
if (nameSvg) {
  const shapes = nameSvg.querySelector('#blob-shapes');
  const baseLayer = nameSvg.querySelector('.name-blob__base-layer');
  const altLayer = nameSvg.querySelector('.name-blob__alt-layer');
  let hovering = false, rafId = 0;
  let tx = 0, ty = 0, bx = 0, by = 0;

  const toLocal = e => {
    const pt = nameSvg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    return pt.matrixTransform(nameSvg.getScreenCTM().inverse());
  };

  // o blob persegue o mouse com uma leve inércia (efeito líquido)
  const follow = () => {
    bx += (tx - bx) * 0.25;
    by += (ty - by) * 0.25;
    shapes.setAttribute('transform', `translate(${bx.toFixed(2)} ${by.toFixed(2)})`);
    if (hovering) rafId = requestAnimationFrame(follow);
  };

  const resetBlob = () => {
    hovering = false;
    cancelAnimationFrame(rafId);
    altLayer.style.opacity = '0';
    baseLayer.removeAttribute('mask');
  };

  const revealBlob = e => {
    const p = toLocal(e);
    tx = bx = p.x;
    ty = by = p.y;
    shapes.setAttribute('transform', `translate(${bx.toFixed(2)} ${by.toFixed(2)})`);
    baseLayer.setAttribute('mask', 'url(#blob-mask-inv)');
    altLayer.style.opacity = '1';
    if (!hovering) {
      hovering = true;
      rafId = requestAnimationFrame(follow);
    }
  };

  nameSvg.addEventListener('pointerenter', revealBlob);
  nameSvg.addEventListener('pointermove', e => {
    if (!hovering) return;
    const p = toLocal(e);
    tx = p.x;
    ty = p.y;
  });
  nameSvg.addEventListener('pointerleave', resetBlob);
  resetBlob();
}

const intro = document.getElementById('intro');
const site = document.getElementById('site');
const fade = document.getElementById('swallow-fade');
const canvas = document.getElementById('galaxy');
const hit = document.getElementById('blackhole-hit');
const introUI = document.querySelector('.intro-ui');
const gl = canvas.getContext('webgl', { antialias: false, alpha: false });
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ========== AJUSTES DA GALÁXIA ========== */
const WIND = 2.7;    // quanto os braços enrolam (maior = mais voltas)
const TILT0 = .88;   // inclinação inicial (0 = visto de cima, 1.5 = de lado)
const DIST = 3.2;    // distância da câmera (menor = perspectiva mais forte)
const ANGLE = -.20;  // giro do disco na tela, em radianos
const SPIN = .022;   // velocidade de rotação
const SPAN = 1.3;    // área coberta pela textura (raio do disco = 1)
const TRAIL = 24;    // pontos do rastro do mouse na nuvem

const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
const rand = (a, b) => a + Math.random() * (b - a);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp = v => Math.max(0, Math.min(1, v));

/* ========== NUVEM (desenhada uma única vez numa textura) ========== */
const QUAD_VS = `attribute vec2 aPos; varying vec2 vPos;
  void main() { vPos = aPos; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const BAKE_FS = `
  precision highp float;
  varying vec2 vPos;
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
    return v;
  }
  void main() {
    vec2 q = vPos * ${SPAN.toFixed(2)};
    float r = length(q) + 1e-4;
    float th = atan(q.y, q.x) - ${WIND.toFixed(2)} * log(r);   // coordenada que acompanha a espiral
    vec2 sp = vec2(cos(th), sin(th));                          // sem emenda em 360 graus
    float warp = (fbm(q * 4.0) - 0.5) * 1.5;
    float fil = fbm(sp * 5.0 + vec2(r * 9.0, -r * 7.0));       // filamentos alongados no braço
    float fine = fbm(q * 22.0 + warp);

    float main2 = pow(0.5 + 0.5 * cos(2.0 * th + warp), 2.2);
    float side = pow(0.5 + 0.5 * cos(5.0 * th + warp * 2.5 + 1.0), 3.0);
    float arm = clamp(main2 + side * 0.45 * smoothstep(0.2, 0.6, r), 0.0, 1.0);

    float edge = 1.0 - smoothstep(0.7, 1.12, r + (fil - 0.5) * 0.35);
    float disk = exp(-r * 1.5) * edge;

    vec3 warm = vec3(1.0, 0.76, 0.50), pale = vec3(0.70, 0.72, 0.76), blue = vec3(0.30, 0.52, 0.95);
    vec3 tint = mix(warm, pale, smoothstep(0.15, 0.48, r));
    tint = mix(tint, blue, smoothstep(0.42, 0.82, r));

    float cloud = disk * (0.34 + 1.35 * arm) * (0.35 + 1.3 * fil) * (0.6 + 0.8 * fine);
    vec3 col = tint * cloud * 0.95;

    // faixas de poeira escura na borda interna dos braços
    float lane = pow(0.5 + 0.5 * cos(2.0 * th + warp + 1.35), 5.0)
               + 0.6 * pow(0.5 + 0.5 * cos(5.0 * th + warp * 2.5 + 2.4), 6.0);
    float dust = clamp(lane * smoothstep(0.32, 0.75, fbm(sp * 9.0 + vec2(r * 17.0, r * 5.0)) + (fine - 0.5) * 0.6) * 1.5, 0.0, 1.0);
    dust *= smoothstep(0.07, 0.2, r) * (1.0 - smoothstep(0.75, 1.05, r));
    col *= mix(vec3(1.0), vec3(0.34, 0.17, 0.11), dust * 0.95);

    // veios finos de poeira e granulação
    float vein = 1.0 - abs(2.0 * fbm(sp * 14.0 + vec2(r * 26.0 + warp * 2.0, r * 11.0)) - 1.0);
    col *= mix(vec3(1.0), vec3(0.55, 0.40, 0.32), smoothstep(0.82, 0.98, vein) * smoothstep(0.1, 0.25, r) * (0.35 + 0.65 * arm));
    col *= 0.78 + 0.44 * noise(q * 190.0);

    // regiões de formação de estrelas (manchas azuis e rosadas)
    float knot = smoothstep(0.66, 0.82, fbm(q * 34.0 + 7.0)) * arm * edge * smoothstep(0.25, 0.45, r);
    col += mix(vec3(0.45, 0.68, 1.0), vec3(1.0, 0.45, 0.50), step(0.62, noise(q * 13.0))) * knot * 0.75 * (1.0 - dust);

    // bojo central brilhante, levemente alongado
    float b = length(q * vec2(0.82, 1.2));
    vec3 bulge = vec3(1.0, 0.72, 0.42) * exp(-b * b / 0.040) * 0.62 + vec3(1.0, 0.90, 0.72) * exp(-b * b / 0.006) * 0.75;
    col += bulge * (1.0 - dust * 0.55) * (0.82 + 0.36 * fine);

    col = 1.0 - exp(-col * 1.25);
    gl_FragColor = vec4(col, 1.0);
  }`;

const CLOUD_FS = `
  precision highp float;
  uniform sampler2D uTex;
  uniform vec2 uRes, uCenter;
  uniform float uDpr, uRg, uRot, uE, uRadius, uTilt;
  uniform vec3 uTrail[${TRAIL}];
  void main() {
    vec2 s = vec2(gl_FragCoord.x, uRes.y * uDpr - gl_FragCoord.y) / uDpr;
    float thin = 0.0;
    vec2 push = vec2(0.0);
    for (int i = 0; i < ${TRAIL}; i++) {             // o mouse abre a nuvem; o rastro some e ela reagrupa
      vec2 d = s - uTrail[i].xy;
      float f = uTrail[i].z * exp(-dot(d, d) / (uRadius * uRadius * 0.55));
      push += vec2(d.x - d.y * 0.9, d.y + d.x * 0.9) * f;
      thin = max(thin, f);
    }
    float pl = length(push);
    if (pl > uRadius * 0.09) push *= uRadius * 0.09 / pl;
    vec2 d = s - push - uCenter;
    float edgeR = 0.0;
    if (uE > 0.0) {                                  // zoom no BH: câmera voa ao centro, nuvem espirala
      edgeR = length(d / uRes) * 2.0;                // 0 no centro → ~1.4 nos cantos
      d /= 1.0 + uE * (0.9 + uE * 0.8) * edgeR * edgeR; // bordas distorcem (barril) durante o zoom
      float r0 = length(d);
      float a = -uE * 5.0 * (0.22 * uRg) / (r0 + 0.10 * uRg); // distorção forte perto do centro
      d = vec2(d.x * cos(a) - d.y * sin(a), d.x * sin(a) + d.y * cos(a));
      d /= 1.0 + uE * 22.0;                          // zoom rápido: o centro preenche a tela
    }
    float c = cos(${ANGLE.toFixed(3)}), sn = sin(${ANGLE.toFixed(3)});
    vec2 v = vec2(c * d.x + sn * d.y, -sn * d.x + c * d.y) / uRg;
    float D = ${DIST.toFixed(2)}, ct = cos(uTilt), st = sin(uTilt);
    float cr = cos(uRot), sr = sin(uRot);
    vec3 col = vec3(0.0);
    for (int i = -2; i <= 2; i++) {                    // fatias empilhadas dão espessura ao disco
      float h = float(i) * 0.022;
      float den = D * ct + v.y * st;
      if (den < 0.05) continue;
      float y = (v.y * (D - h * ct) + D * h * st) / den;
      float x = v.x * (D - y * st - h * ct) / D;
      vec2 q = vec2(cr * x + sr * y, -sr * x + cr * y);
      if (max(abs(q.x), abs(q.y)) >= ${SPAN.toFixed(2)}) continue;
      float w = i == 0 ? 0.52 : (i == 1 || i == -1 ? 0.19 : 0.07);
      w *= mix(1.0, exp(-dot(q, q) * 1.5) + 0.35, min(abs(float(i)), 1.0));
      col += texture2D(uTex, q / ${(2 * SPAN).toFixed(2)} + 0.5).rgb * w;
    }
    vec2 g = vec2(v.x, v.y / (0.55 + 0.45 * ct));      // brilho esférico do bojo
    col += vec3(1.0, 0.76, 0.48) * exp(-dot(g, g) / 0.022) * 0.28;
    gl_FragColor = vec4(col * (1.0 - thin * 0.93) * (1.0 - uE * 0.75) * (1.0 - uE * 0.45 * clamp(edgeR * edgeR * 0.5, 0.0, 1.0)), 1.0);
  }`;

/* ========== ESTRELAS DO DISCO ========== */
const stardust = [];
function build() {
  const q = reduced || innerWidth < 700 ? .5 : 1; // menos partículas no celular
  const add = (r, th, size, color, alpha, z = gauss() * .085 * (1.2 - Math.min(1, r))) =>
    stardust.push({ r, th, size, color, alpha, z });
  const armStar = spread => {
    const r = Math.max(.07, Math.pow(Math.random(), .8));
    return [r, WIND * Math.log(r) + (Math.random() < .5 ? 0 : Math.PI) + gauss() * spread];
  };
  for (let i = 0; i < 22000 * q; i++) {         // poeira fina nos braços
    const [r, th] = armStar(.6);
    const c = r < .3 ? [1, .88, .66] : mix([.88, .9, 1], [.55, .74, 1], clamp((r - .4) * 2));
    add(r + gauss() * .03, th, rand(1.4, 3.4), c, rand(.25, .75));
  }
  for (let i = 0; i < 11000 * q; i++)           // estrelas espalhadas pelo disco inteiro
    add(Math.max(.05, Math.abs(gauss()) * 1.25), rand(0, 6.283), rand(1.2, 3), [.86, .88, 1], rand(.2, .6));
  for (let i = 0; i < 260 * q; i++) {           // aglomerados estelares
    const [r0, th0] = armStar(.3), blue = r0 > .35;
    for (let j = 0; j < 14; j++)
      add(Math.max(.07, r0 + gauss() * .025), th0 + gauss() * .07, rand(1.2, 3.6),
        blue ? [.66, .82, 1] : [1, .86, .66], rand(.35, .85));
  }
  for (let i = 0; i < 6000 * q; i++) {          // bojo central: uma bola de estrelas
    const x = gauss() * .24, y = gauss() * .24, z = gauss() * .16;
    add(Math.hypot(x, y), Math.atan2(y, x), rand(1.2, 3), [1, .84, .60], rand(.14, .45), z);
  }
  for (let i = 0; i < 1200 * q; i++) {          // halo esparso em volta
    const x = gauss() * 1.3, y = gauss() * 1.3, z = gauss() * .7;
    add(Math.hypot(x, y), Math.atan2(y, x), rand(1.2, 2.4), [.82, .86, 1], rand(.15, .45), z);
  }
  for (let i = 0; i < 900 * q; i++) {           // estrelas jovens brilhantes
    const [r, th] = armStar(.4);
    add(r, th, rand(4, 8), r < .3 ? [1, .92, .75] : [.72, .85, 1], rand(.5, .95));
  }
}

/* ========== WEBGL ========== */
function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  return p;
}

let points, hole, cloud, quad, tex, W, H, dpr, Rg, cx, cy, disk, stars;
let state = 'idle', swallowT0 = 0, raf, last = 0;
const mouse = { x: -999, y: -999 };
const view = { yaw: 0, tilt: TILT0, vy: 0, vt: 0 };
let drag = null;
const trail = new Float32Array(TRAIL * 3);
let head = 0, lastX = -999, lastY = -999;

function initGL() {
  points = program(`
    attribute vec2 aPos; attribute float aSize; attribute vec4 aColor; attribute float aSpike;
    uniform vec2 uRes; uniform float uDpr;
    varying vec4 vColor; varying float vSpike;
    void main() {
      vec2 p = aPos / uRes * 2.0 - 1.0;
      gl_Position = vec4(p.x, -p.y, 0.0, 1.0);
      gl_PointSize = aSize * uDpr;
      vColor = aColor; vSpike = aSpike;
    }`, `
    precision mediump float;
    varying vec4 vColor; varying float vSpike;
    void main() {
      vec2 c = gl_PointCoord * 2.0 - 1.0;
      float d = length(c);
      float a = pow(max(0.0, 1.0 - d), 1.3);
      if (vSpike > 0.5) {
        a = exp(-d * d * 90.0) + 0.3 * exp(-d * d * 18.0)
          + max(0.0, 1.0 - d) * 0.6 * (exp(-abs(c.x) * 60.0) + exp(-abs(c.y) * 60.0));
      }
      gl_FragColor = vec4(vColor.rgb, vColor.a * a);
    }`);
  cloud = program(QUAD_VS, CLOUD_FS);
  hole = program(QUAD_VS, `
    precision highp float;
    uniform vec2 uCenter; uniform float uR;
    void main() {
      vec2 p = gl_FragCoord.xy - uCenter;
      float r = length(p) / uR;
      float shadow = 1.0 - smoothstep(0.95, 1.04, r);
      float ring = exp(-pow((r - 1.12) * 7.0, 2.0));
      float glow = exp(-pow((r - 1.35) * 2.2, 2.0)) * 0.5 * (1.0 - shadow);
      float a = clamp(shadow + ring + glow, 0.0, 1.0);
      gl_FragColor = vec4(vec3(1.0, 0.90, 0.70) * (ring + glow) / max(a, 0.001) * (1.0 - shadow), a);
    }`);
  quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
  bake();
}

function drawQuad(p) {
  for (let i = 0; i < 4; i++) gl.disableVertexAttribArray(i);
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  const loc = gl.getAttribLocation(p, 'aPos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

function bake() {
  const size = Math.min(2048, gl.getParameter(gl.MAX_TEXTURE_SIZE));
  tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  for (const [n, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
    gl.texParameteri(gl.TEXTURE_2D, n, v);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.viewport(0, 0, size, size);
  const p = program(QUAD_VS, BAKE_FS);
  gl.useProgram(p); drawQuad(p);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(fb);
}

function makeGroup(list) {
  const n = list.length;
  return { list, n, data: new Float32Array(n * 8), phys: new Float32Array(n * 4), buf: gl.createBuffer() };
}

function resize() {
  dpr = Math.min(devicePixelRatio || 1, 2);
  W = innerWidth; H = innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  Rg = Math.min(W * .46, H * .52);      // raio da galáxia na tela
  cx = W / 2; cy = H * .42;             // o buraco negro fica no centro dela
  hit.style.left = cx + 'px'; hit.style.top = cy + 'px';
  hit.style.width = hit.style.height = Math.max(64, Rg * .24) + 'px';
  introUI.style.top = (H - introUI.offsetHeight / 2 - (W < 640 ? 70 : 28)) + 'px';
}

function makeStars() {
  const list = [];
  for (let i = 0; i < 650; i++) {
    const big = Math.random() < .04, t = Math.random();
    list.push({ fx: Math.random(), fy: Math.random(), size: big ? rand(4, 7) : rand(1.4, 3.4), spike: 0,
      color: t < .6 ? [.95, .96, 1] : t < .8 ? [.6, .76, 1] : [1, .62, .42], alpha: rand(.25, .85) });
  }
  // algumas estrelas grandes com "raios", como nas fotos de telescópio
  for (const [fx, fy, size] of [[.17,.30,42], [.80,.56,36], [.71,.12,26], [.26,.70,22]])
    list.push({ fx, fy, size, spike: 1, color: [.85, .92, 1], alpha: .9 });
  return makeGroup(list);
}

function draw(g) {
  gl.useProgram(points);
  gl.uniform2f(gl.getUniformLocation(points, 'uRes'), W, H);
  gl.uniform1f(gl.getUniformLocation(points, 'uDpr'), dpr);
  gl.bindBuffer(gl.ARRAY_BUFFER, g.buf);
  gl.bufferData(gl.ARRAY_BUFFER, g.data, gl.DYNAMIC_DRAW);
  let off = 0;
  for (const [name, len] of [['aPos', 2], ['aSize', 1], ['aColor', 4], ['aSpike', 1]]) {
    const loc = gl.getAttribLocation(points, name);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, len, gl.FLOAT, false, 32, off * 4);
    off += len;
  }
  gl.drawArrays(gl.POINTS, 0, g.n);
}

function drawCloud(rot, e, radius) {
  gl.useProgram(cloud);
  const u = n => gl.getUniformLocation(cloud, n);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.uniform2f(u('uRes'), W, H); gl.uniform2f(u('uCenter'), cx, cy);
  gl.uniform1f(u('uDpr'), dpr); gl.uniform1f(u('uRg'), Rg);
  gl.uniform1f(u('uRot'), rot); gl.uniform1f(u('uE'), e); gl.uniform1f(u('uRadius'), radius);
  gl.uniform1f(u('uTilt'), view.tilt);
  gl.uniform3fv(u('uTrail[0]'), trail);
  drawQuad(cloud);
}

// estrelas: giram com o disco, são empurradas pelo mouse e voltam como uma mola
function update(g, rot, dt, e, radius) {
  const { list, data, phys } = g;
  const r2 = radius * radius, zoom = 1 + e * 22; // zoom para dentro do BH (sem implosão)
  const ca = Math.cos(ANGLE), sa = Math.sin(ANGLE), ct = Math.cos(view.tilt), st = Math.sin(view.tilt);
  const dim = Math.min(1, .4 + .6 * ct / Math.cos(TILT0));
  for (let i = 0; i < g.n; i++) {
    const p = list[i];
    const X = Math.cos(p.th + rot) * p.r, Y = Math.sin(p.th + rot) * p.r;
    const f3 = DIST / Math.max(.6, DIST - Y * st - p.z * ct); // perspectiva
    const u = X * f3 * Rg, v = (Y * ct - p.z * st) * f3 * Rg;
    let dx = u * ca - v * sa, dy = u * sa + v * ca;
    if (e > 0) {
      const turn = e * 9 * (.3 * Rg) / (Math.hypot(dx, dy) + .15 * Rg);
      const c = Math.cos(turn), sn = Math.sin(turn);
      const rx = dx * c - dy * sn, ry = dx * sn + dy * c;
      const er = Math.hypot(rx / W, ry / H) * 2;               // 0 centro → ~1.4 cantos
      const ef = 1 / (1 + e * (0.9 + e * .8) * er * er);      // bordas distorcem junto com a nuvem
      dx = rx * ef * zoom; dy = ry * ef * zoom;
    }
    const x = cx + dx, y = cy + dy;

    const h = i * 4;
    let ox = phys[h], oy = phys[h+1], vx = phys[h+2], vy = phys[h+3];
    if (state === 'idle' && drag !== 'mouse') {
      const mx = x + ox - mouse.x, my = y + oy - mouse.y, d2 = mx*mx + my*my;
      if (d2 < r2) {
        const d = Math.sqrt(d2) || 1, f = (1 - d / radius) ** 2 * (1.6 + (i % 7) * .35) * dt;
        vx += (mx - my * .7) / d * f;
        vy += (my + mx * .7) / d * f;
      }
    }
    vx = (vx - ox * .006 * dt) * (1 - .09 * dt);
    vy = (vy - oy * .006 * dt) * (1 - .09 * dt);
    ox += vx * dt; oy += vy * dt;
    phys[h] = ox; phys[h+1] = oy; phys[h+2] = vx; phys[h+3] = vy;

    const o = i * 8, c = p.color;
    data[o] = x + ox; data[o+1] = y + oy; data[o+2] = Math.max(1.3, p.size * f3 * Rg / 480 * (1 + e * 2.5));
    data[o+3] = c[0]; data[o+4] = c[1]; data[o+5] = c[2]; data[o+6] = p.alpha * dim * (1 - e * .55);
  }
}

function updateStars(t, e) {
  const { list, data } = stars;
  list.forEach((s, i) => {
    const tw = .75 + .25 * Math.sin(t * (1 + i % 5 * .3) + i);
    const px = ((s.fx * W - view.yaw * 45) % W + W) % W; // fundo acompanha o giro
    data.set([px, s.fy * H + (view.tilt - TILT0) * 30, s.size, ...s.color, s.alpha * tw * (1 - e), s.spike], i * 8);
  });
}

function updateTrail(dt) {
  for (let i = 0; i < TRAIL; i++) trail[i*3+2] *= Math.pow(.975, dt); // reagrupamento
  if (state !== 'idle' || drag === 'mouse' || mouse.x < -900) return;
  if (Math.hypot(mouse.x - lastX, mouse.y - lastY) > 22) {
    lastX = mouse.x; lastY = mouse.y;
    head = (head + 1) % TRAIL;
    trail.set([mouse.x, mouse.y, .9], head * 3);
  } else {
    trail[head*3+2] = Math.max(trail[head*3+2], .7);
  }
}

function turn(dyaw, dtilt) {
  view.yaw += dyaw;
  view.tilt = Math.max(.05, Math.min(1.35, view.tilt + dtilt));
}

function frame(now) {
  if (state === 'done') return;
  const dt = Math.min(3, last ? (now - last) / 16.7 : 1); last = now;
  const prog = state === 'swallow' ? Math.min(1, (performance.now() - swallowT0) / 1000) : 0;
  const e = Math.pow(prog, 1.6); // zoom imediato e cada vez mais rápido
  const t = reduced ? 0 : now / 1000;
  if (!drag) { view.vy *= Math.pow(.94, dt); view.vt *= Math.pow(.9, dt); turn(view.vy * dt, view.vt * dt); }
  const rot = -t * SPIN + view.yaw, radius = Math.max(70, Rg * .26);

  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(.012, .013, .018, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND);
  const light = () => gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

  updateTrail(dt); updateStars(t, e); update(disk, rot, dt, e, radius);

  light(); drawCloud(rot, e, radius); draw(stars); draw(disk);

  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.useProgram(hole);
  gl.uniform2f(gl.getUniformLocation(hole, 'uCenter'), cx * dpr, (H - cy) * dpr);
  gl.uniform1f(gl.getUniformLocation(hole, 'uR'), Math.max(11, Rg * .045) * (1 + e * 64) * dpr); // preto cresce ate cobrir a tela
  drawQuad(hole);

  if (state === 'swallow') {
    // distorção da tela inteira: o texto e arrastado para fora do centro, cresce e desfoca no zoom
    introUI.style.transform = `translate(-50%,-50%) translateY(${e * H * .34}px) scale(${1 + e * 2.4})`;
    introUI.style.opacity = Math.max(0, 1 - e * 1.6);
    introUI.style.filter = `blur(${e * 7}px)`;
    if (prog > .70) fade.classList.add('on');
    if (prog >= 1) return finish();
  }
  if (state === 'capturar') {                  // logo após desenhar, o quadro ainda pode ser copiado
    const foto = document.createElement('canvas');
    foto.width = W; foto.height = H;
    foto.getContext('2d').drawImage(canvas, 0, 0, W, H);
    return finish(false, foto);
  }
  raf = requestAnimationFrame(frame);
}

function swallow() {
  if (state !== 'idle') return;
  if (reduced || !gl) return finish(true);
  state = 'capturar';
}
function finish(instant, foto) {
  state = 'done'; cancelAnimationFrame(raf);
  try { sessionStorage.setItem('entrou', '1'); } catch {}
  document.body.classList.remove('locked');
  if (foto) { intro.classList.add('leaving'); setTimeout(() => intro.style.display = 'none', 700); }
  else intro.style.display = 'none';
  fade.classList.remove('on');
  site.hidden = false;
  scrollTo(0, 0);
  // vindo do buraco negro, as partículas viram o girassol (sem tela preta)
  dispatchEvent(new CustomEvent('entrou', { detail: { foto, x: cx, y: cy } }));
}

addEventListener('pointermove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
addEventListener('pointerup', e => { if (e.pointerType === 'touch') mouse.x = mouse.y = -999; });
addEventListener('pointercancel', () => { mouse.x = mouse.y = -999; });
document.documentElement.addEventListener('mouseleave', () => { mouse.x = mouse.y = -999; });
canvas.style.touchAction = 'none';
canvas.style.cursor = 'grab';
canvas.addEventListener('pointerdown', e => {
  drag = e.pointerType; view.vy = view.vt = 0;
  canvas.setPointerCapture(e.pointerId);
  canvas.style.cursor = 'grabbing';
});
canvas.addEventListener('pointermove', e => {
  if (!drag || state !== 'idle') return;
  view.vy = -e.movementX * .006; view.vt = -e.movementY * .005;
  turn(view.vy, view.vt);
});
for (const type of ['pointerup', 'pointercancel'])
  canvas.addEventListener(type, () => { drag = null; canvas.style.cursor = 'grab'; });
document.querySelector('.hint').innerHTML = 'Arraste para girar<br>Clique no buraco negro para entrar';
hit.addEventListener('click', swallow);
document.getElementById('skip-intro').addEventListener('click', () => finish(true));

// quem já entrou (ex.: voltando de outra página) não revê a introdução
// (recarregar a página mostra a introdução de novo)
const recarregou = performance.getEntriesByType('navigation')[0]?.type === 'reload';
let jaEntrou = !!location.hash;
try { jaEntrou = jaEntrou || !!sessionStorage.getItem('entrou'); } catch {}
if (recarregou) { jaEntrou = false; history.replaceState(null, '', location.pathname); history.scrollRestoration = 'manual'; }

if (gl && !jaEntrou) {
  initGL();
  build();
  disk = makeGroup(stardust);
  stars = makeStars();
  addEventListener('resize', resize);
  resize();
  raf = requestAnimationFrame(frame);
}


/* ========== GIRASSOL 3D (fundo da home) ==========
   A pétala cai quando o mouse passa e volta quando ele sai do lugar dela. */
(() => {
const caixa = document.querySelector('.bg-flower');
if (!caixa) return;
const tela = document.createElement('canvas');
caixa.appendChild(tela);
const gl = tela.getContext('webgl', { antialias: true, premultipliedAlpha: true });
if (!gl) return;

const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ESPERA = 2.5;                   // segundos que a pétala espera antes de voltar
const DIST = 4;                       // distância da câmera (menor = mais perspectiva)
const rand = (a, b) => a + Math.random() * (b - a);
const limitar = v => Math.max(0, Math.min(1, v));

/* ---------- matrizes 4x4 ---------- */
const mul = (...ms) => ms.reduce((a, b) => {
  const o = new Array(16);
  for (let c = 0; c < 4; c++)
    for (let l = 0; l < 4; l++)
      o[c*4+l] = a[l]*b[c*4] + a[4+l]*b[c*4+1] + a[8+l]*b[c*4+2] + a[12+l]*b[c*4+3];
  return o;
});
const T = (x, y, z) => [1,0,0,0, 0,1,0,0, 0,0,1,0, x,y,z,1];
const S = (x, y, z) => [x,0,0,0, 0,y,0,0, 0,0,z,0, 0,0,0,1];
const RX = a => [1,0,0,0, 0,Math.cos(a),Math.sin(a),0, 0,-Math.sin(a),Math.cos(a),0, 0,0,0,1];
const RY = a => [Math.cos(a),0,-Math.sin(a),0, 0,1,0,0, Math.sin(a),0,Math.cos(a),0, 0,0,0,1];
const RZ = a => [Math.cos(a),Math.sin(a),0,0, -Math.sin(a),Math.cos(a),0,0, 0,0,1,0, 0,0,0,1];

/* ---------- shaders ---------- */
const VS = `
  attribute vec3 aPos, aNorm, aCor;
  uniform mat4 uM;
  uniform vec2 uTela, uCentro; uniform float uRaio;
  varying vec3 vN, vCor, vP;
  void main() {
    vec3 p = (uM * vec4(aPos, 1.0)).xyz;
    vN = mat3(uM[0].xyz, uM[1].xyz, uM[2].xyz) * aNorm;
    vCor = aCor; vP = p;
    float w = max(0.2, (${DIST}.0 - p.z) / ${DIST}.0);
    vec2 px = uCentro + vec2(p.x, -p.y) * uRaio / w;
    vec2 n = vec2(px.x / uTela.x * 2.0 - 1.0, 1.0 - px.y / uTela.y * 2.0);
    gl_Position = vec4(n * w, -p.z / 4.0 * w, w);
  }`;
const FS = `
  precision mediump float;
  varying vec3 vN, vCor, vP;
  uniform float uPetala, uAlfa, uTom;
  void main() {
    vec3 n = normalize(vN);
    if (n.z < 0.0) n = -n;
    vec3 luz = normalize(vec3(-0.45, 0.6, 0.65));
    vec3 cor = vCor;
    float brilho = 0.0;
    if (uPetala > 0.5 && uPetala < 1.5) {         // vCor = (lado -1..1, comprimento 0..1)
      float s = vCor.x, t = vCor.y;
      cor = mix(vec3(0.80, 0.30, 0.02), vec3(1.0, 0.68, 0.03), smoothstep(0.0, 0.45, t));
      cor = mix(cor, vec3(1.0, 0.86, 0.22), smoothstep(0.55, 1.0, t));
      float veia = pow(abs(sin(s * 14.0 + sin(t * 3.0) * 0.6)), 10.0);
      float nervura = exp(-pow(abs(s) * 14.0, 2.0)) + 0.6 * exp(-pow((abs(s) - 0.42) * 16.0, 2.0));
      cor *= 1.0 - 0.14 * veia - 0.24 * nervura * (1.0 - t * 0.6);
      cor *= uTom;
      brilho = pow(abs(s), 3.0) * 0.16;           // borda translúcida
    }
    if (uPetala > 1.5 && uPetala < 2.5) {          // tulipa azul-escura
      float s = vCor.x, t = vCor.y;
      cor = mix(vec3(0.015, 0.015, 0.11), vec3(0.04, 0.09, 0.46), smoothstep(0.02, 0.42, t));
      cor = mix(cor, vec3(0.13, 0.24, 0.76), smoothstep(0.5, 1.0, t));
      cor *= 1.0 - 0.15 * pow(abs(sin(s * 13.0 + t * 2.0)), 8.0) - 0.16 * exp(-pow(s * 11.0, 2.0)) * (1.0 - t);
      cor *= uTom;
      brilho = pow(abs(s), 3.0) * 0.22 + smoothstep(0.85, 1.0, t) * 0.18;
    }
    if (uPetala > 2.5) {                           // lírio rosa
      float s = vCor.x, t = vCor.y;
      cor = mix(vec3(0.70, 0.76, 0.34), vec3(0.93, 0.30, 0.56), smoothstep(0.04, 0.32, t));
      cor = mix(cor, vec3(1.0, 0.80, 0.88), smoothstep(0.35, 0.95, abs(s)));
      cor = mix(cor, vec3(0.80, 0.10, 0.42), exp(-pow(s * 8.0, 2.0)) * smoothstep(0.2, 0.5, t) * 0.55);
      vec2 q = vec2(s * 8.0, t * 19.0), c = floor(q);
      float h = fract(sin(dot(c, vec2(12.99, 78.23))) * 43758.5);
      float pinta = step(0.62, h) * (1.0 - smoothstep(0.14, 0.32, length(fract(q) - 0.5)));
      cor = mix(cor, vec3(0.46, 0.02, 0.24), pinta * (1.0 - smoothstep(0.38, 0.66, t)) * (1.0 - smoothstep(0.55, 0.85, abs(s))));
      cor *= uTom;
      brilho = pow(abs(s), 3.0) * 0.1;
    }
    float dif = max(dot(n, luz), 0.0);
    float esp = pow(max(dot(reflect(-luz, n), vec3(0, 0, 1)), 0.0), 18.0);
    float ehP = min(uPetala, 1.0);
    vec3 reflexo = uPetala > 1.5 && uPetala < 2.5 ? vec3(0.35, 0.5, 1.0) : vec3(1.0, 0.9, 0.7);
    cor = cor * (mix(0.34, 0.62, ehP) + mix(0.76, 0.48, ehP) * dif + brilho) + reflexo * esp * 0.14;
    cor *= 0.82 + 0.18 * clamp(vP.z * 2.5 + 0.6, 0.0, 1.0);   // sombra no fundo da flor
    gl_FragColor = vec4(cor * uAlfa, uAlfa);
  }`;

const prog = gl.createProgram();
for (const [tipo, fonte] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
  const s = gl.createShader(tipo);
  gl.shaderSource(s, fonte); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
  gl.attachShader(prog, s);
}
gl.linkProgram(prog); gl.useProgram(prog);
const U = {};
for (const n of ['uM', 'uTela', 'uCentro', 'uRaio', 'uPetala', 'uAlfa', 'uTom']) U[n] = gl.getUniformLocation(prog, n);
const atributos = ['aPos', 'aNorm', 'aCor'].map(n => gl.getAttribLocation(prog, n));

function malha(dados) {               // vértices: posição, normal, cor
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(dados), gl.STATIC_DRAW);
  return { buf, n: dados.length / 9 };
}
function desenhar(m, matriz, petala, alfa, tom) {
  gl.bindBuffer(gl.ARRAY_BUFFER, m.buf);
  atributos.forEach((a, i) => { gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 3, gl.FLOAT, false, 36, i * 12); });
  gl.uniformMatrix4fv(U.uM, false, matriz);
  gl.uniform1f(U.uPetala, petala); gl.uniform1f(U.uAlfa, alfa); gl.uniform1f(U.uTom, tom);
  gl.drawArrays(gl.TRIANGLES, 0, m.n);
}

// superfície paramétrica -> triângulos com normais
function superficie(f, cor, nu, nv, dados) {
  const vert = (u, v) => {
    const p = f(u, v), e = .001;
    const a = f(u + e, v), b = f(u - e, v), c = f(u, v + e), d = f(u, v - e);
    const x = [a[0]-b[0], a[1]-b[1], a[2]-b[2]], y = [c[0]-d[0], c[1]-d[1], c[2]-d[2]];
    const n = [x[1]*y[2]-x[2]*y[1], x[2]*y[0]-x[0]*y[2], x[0]*y[1]-x[1]*y[0]];
    const L = Math.hypot(...n) || 1;
    dados.push(...p, n[0]/L, n[1]/L, n[2]/L, ...cor(u, v));
  };
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++)
      for (const [a, b] of [[0,0],[1,0],[0,1],[1,0],[1,1],[0,1]]) vert((i + a) / nu, (j + b) / nv);
  return dados;
}

/* ---------- formato das pétalas ---------- */
function formaPetala(comp, larg, curva) {
  const largura = t => larg * Math.pow(Math.sin(Math.PI * Math.min(.999, Math.max(.001, t * .93 + .035))), .85) * (1 - Math.pow(t, 6));
  return (u, t) => {
    const s = u * 2 - 1, w = largura(t);
    const z = curva * (t * t - .35 * t)             // ponta curvada
      + .55 * w * (s * s - .3)                      // formato de concha
      - .012 * Math.exp(-s * s * 40)                // nervura central
      + .006 * Math.cos(s * 9) * t;
    return [s * w, (t - .5) * comp, z];
  };
}

/* ---------- montagem da flor ---------- */
const petalas = [];
const CAMADAS = [  //  qtd,  base, compr, largura, curva, z,   inclinação, tom
  [24, .30, .72, .112, -.20, -.07, -.10, .78],
  [21, .30, .66, .108,  .10, -.02,  .10, .92],
  [17, .29, .50, .086,  .20,  .03,  .30, 1.05],
];
CAMADAS.forEach(([qtd, base, comp, larg, curva, z, incl, tom], c) => {
  const f = formaPetala(comp, larg, curva);
  const m = malha(superficie(f, (u, t) => [u * 2 - 1, t, 0], 10, 14, []));
  const contorno = [];
  for (let i = 0; i <= 10; i++) contorno.push(f(0, i / 10));
  for (let i = 10; i >= 0; i--) contorno.push(f(1, i / 10));
  for (let i = 0; i < qtd; i++) {
    const tam = rand(.9, 1.08);
    petalas.push({
      m, contorno, ang: (i + c * .37) / qtd * Math.PI * 2 + rand(-.04, .04),
      centro: base + comp * tam / 2, tam, z: z + rand(-.008, .008),
      incl: incl + rand(-.09, .09), torce: rand(-.14, .14), tom: tom * rand(.93, 1.06),
      fase: rand(0, 6.28), estado: 'presa', t: 0,
      off: [0, 0, 0], vel: [0, 0, 0], giro: [0, 0, 0], vgiro: [0, 0, 0], de: null, alfa: 1,
    });
  }
});

// folhas verdes atrás das pétalas
const folha = malha(superficie(formaPetala(.5, .105, -.22), (u, v) => {
  const k = .8 + .35 * v - .2 * Math.exp(-Math.pow((u - .5) * 9, 2));
  return [.16 * k, .36 * k, .09 * k];
}, 8, 10, []));
const folhas = Array.from({ length: 18 }, (_, i) => mul(RZ(i / 18 * Math.PI * 2 + .2), T(0, .62, -.17), RX(-.12 + (i % 2) * .1)));

// miolo: cúpula escura coberta de sementes
const MIOLO = .345;
const alturaMiolo = r => .02 + .13 * Math.sqrt(Math.max(0, 1 - Math.pow(r / MIOLO, 2) * .85));
const dadosMiolo = superficie((u, v) => {
  const a = u * Math.PI * 2, r = v * MIOLO;
  return [Math.cos(a) * r, Math.sin(a) * r, alturaMiolo(r) - .03 - .06 * v * v * v];
}, () => [.12, .055, .02], 48, 10, []);
const SEMENTES = 620;
for (let i = 0; i < SEMENTES; i++) {
  const k = (i + .5) / SEMENTES, r = MIOLO * .97 * Math.sqrt(k), a = i * 2.399963;
  const x = Math.cos(a) * r, y = Math.sin(a) * r, z = alturaMiolo(r) - .03;
  const tam = .0085 + .0085 * Math.sqrt(k);
  let cor = k < .12 ? [.36, .36, .06] : k < .62 ? [.24, .11, .035] : k < .86 ? [.46, .22, .05] : [.98, .62, .05];
  const v = rand(.8, 1.2); cor = cor.map(n => n * v);
  const alto = tam * (k > .86 ? 2 : 1.15);
  superficie((u, w) => {
    const g = u * Math.PI * 2, h = w * Math.PI / 2;
    return [x + Math.cos(g) * Math.cos(h) * tam, y + Math.sin(g) * Math.cos(h) * tam, z + Math.sin(h) * alto];
  }, (u, w) => cor.map(n => n * (.6 + .7 * w)), 6, 2, dadosMiolo);
}
const miolo = malha(dadosMiolo);

// grãos de pólen flutuando em volta
const graoDados = superficie((u, v) => {
  const a = u * Math.PI * 2, b = (v - .5) * Math.PI;
  return [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)];
}, () => [1, .8, .2], 6, 4, []);
const grao = malha(graoDados);
const polen = Array.from({ length: 0 }, () => ({
  r: rand(.3, 1.25), a: rand(0, 6.28), z: rand(.05, .6), tam: rand(.003, .008), v: rand(.02, .09), f: rand(0, 6.28),
}));

/* ---------- lírio e tulipas ---------- */
for (const p of petalas) { p.f = 0; p.modo = 1; }

function formaTulipa(h, escala) {                       // pétala em concha, de pé
  return (u, t) => {
    const s = u * 2 - 1;
    const meia = .82 * Math.pow(Math.sin(Math.PI * (t * .84 + .1)), .55) * (1 - Math.pow(t, 5) * .97);
    const r = (.02 + .23 * Math.pow(Math.sin(Math.min(1, t * 1.02 + .02) * Math.PI * .74), .7)) * escala * (1 + .05 * s * s);
    const a = s * meia;
    return [Math.sin(a) * r, t * h * (1 - .06 * s * s) - h / 2, Math.cos(a) * r];
  };
}
function novaFlor(f, modo, qtd, base, comp, forma, z, incl, tom, giro, nu) {
  const m = malha(superficie(forma, (u, t) => [u * 2 - 1, t, 0], nu, 16, []));
  const contorno = [];
  for (let i = 0; i <= 10; i++) contorno.push(forma(0, i / 10));
  for (let i = 10; i >= 0; i--) contorno.push(forma(1, i / 10));
  contorno.splice(11, 0, forma(.25, 1), forma(.5, 1), forma(.75, 1));
  for (let i = 0; i < qtd; i++)
    petalas.push({
      f, modo, m, contorno, ang: i / qtd * Math.PI * 2 + giro + rand(-.05, .05),
      centro: base + comp / 2, tam: rand(.95, 1.05), z: z + i * .004, incl: incl + rand(-.05, .05),
      torce: rand(-.08, .08), tom: tom * rand(.94, 1.06), fase: rand(0, 6.28), estado: 'presa', t: 0,
      off: [0, 0, 0], vel: [0, 0, 0], giro: [0, 0, 0], vgiro: [0, 0, 0], de: null, alfa: 1,
    });
}
novaFlor(1, 3, 3, .02, .78, formaPetala(.78, .125, -.34), -.03, .30, .96, .2, 10);
novaFlor(1, 3, 3, .02, .76, formaPetala(.76, .175, -.30),  .02, .34, 1.04, 1.25, 10);
const TULIPAS = [2, 3, 4];
for (const f of TULIPAS) {
  const giro = f * .9;
  novaFlor(f, 2, 3, -.29, .58, formaTulipa(.58, 1), 0, 0, 1.0, giro, 12);
  novaFlor(f, 2, 3, -.29, .57, formaTulipa(.57, .88), 0, 0, 1.15, giro + 1.047, 12);
  for (const p of petalas) if (p.f === f) { p.tulipa = true; p.z = 0; p.centro = 0; p.incl = 0; p.torce = 0; }
}

const bolinha = (x, y, z, rx, ry, cor, dados) => superficie((u, v) => {
  const a = u * Math.PI * 2, b = (v - .5) * Math.PI;
  return [x + Math.cos(a) * Math.cos(b) * rx, y + Math.sin(a) * Math.cos(b) * ry, z + Math.sin(b) * rx];
}, () => cor, 8, 6, dados);
const filete = (ate, grossura, cor, dados) => superficie((u, v) => {
  const a = u * Math.PI * 2;
  return [ate[0] * v * v + Math.cos(a) * grossura, ate[1] * v * v + Math.sin(a) * grossura, ate[2] * v + .02];
}, () => cor, 6, 10, dados);

// caule e folha das tulipas
const dadosCaule = superficie((u, v) => {
  const a = u * Math.PI * 2;
  return [Math.cos(a) * .026 + Math.sin(v * Math.PI) * .07, -.27 - v * 2.6, Math.sin(a) * .026];
}, (u, v) => [.10, .32 - v * .08, .10], 8, 24, []);
superficie((u, v) => {
  const s = u * 2 - 1, w = .10 * Math.pow(Math.sin(Math.PI * (v * .9 + .08)), .8) * (1 - v * v * .5);
  return [s * w - .34 * v * v, -1.55 + v * 1.0, .5 * w * s * s + .1 * v * v];
}, (u, v) => [.08 + .06 * v, .27 + .16 * v, .09], 8, 16, dadosCaule);
const caule = malha(dadosCaule);
// estames longos do lírio
const dadosLirio = bolinha(0, 0, .01, .05, .05, [.55, .66, .25], []);
for (let i = 0; i < 6; i++) {
  const a = i / 6 * Math.PI * 2 + .5, ate = [Math.cos(a) * .24, Math.sin(a) * .24, .36];
  filete(ate, .007, [.82, .88, .55], dadosLirio);
  bolinha(ate[0], ate[1], ate[2] + .02, .02, .048, [.72, .24, .04], dadosLirio);
}
filete([-.05, -.09, .46], .01, [.70, .80, .45], dadosLirio);
bolinha(-.05, -.09, .48, .028, .028, [.55, .62, .22], dadosLirio);
const miolos = [miolo, malha(dadosLirio), caule, caule, caule];

//           dx     dy    dz   escala  giroY  giroX
const ARRANJO = [null,
  [-1.14,  .54, .10, .70,  .42,  .28],     // lírio rosa
  [-1.30, -.46, .15, .86,  .20,  .10],     // tulipas
  [-.98,  -.72, .35, .80, -.30,  .16],
  [-1.60, -.82, .05, .72,  .60,  .06],
];

/* ---------- mouse ---------- */
let mouse = null, soltar = 0;
const mira = { x: 0, y: 0 }, olhar = { x: 0, y: 0 };
function mover(e) {
  clearTimeout(soltar);
  mouse = [e.clientX, e.clientY];
  mira.x = e.clientX / innerWidth - .5; mira.y = e.clientY / innerHeight - .5;
}
addEventListener('pointermove', mover);
addEventListener('pointerdown', mover);
addEventListener('pointerup', e => { if (e.pointerType === 'touch') soltar = setTimeout(() => mouse = null, 1600); });
addEventListener('pointercancel', () => mouse = null);
document.documentElement.addEventListener('mouseleave', () => mouse = null);

function dentro([px, py], pts) {
  let d = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) d = !d;
  }
  return d;
}

/* ---------- animação ---------- */
let W = 0, H = 0, raio = 0, ultimo = 0, abertura = 0, proximaQueda = 5;

function ajustar() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  W = innerWidth; H = innerHeight;
  tela.width = W * dpr; tela.height = H * dpr;
  gl.viewport(0, 0, tela.width, tela.height);
  raio = Math.max(W * .39, H * .5);
}
addEventListener('resize', ajustar);
ajustar();

function derrubar(p) {
  p.estado = 'caindo'; p.t = 0; p.fora = 0;
  const fx = -Math.sin(p.ang), fy = Math.cos(p.ang);       // empurrão para fora da flor
  p.vel = [fx * rand(.15, .35), fy * rand(.1, .3) + .15, rand(.25, .55)];
  p.vgiro = [rand(-3, 3), rand(-4, 4), rand(-2, 2)];
}

function voltar(p) {
  p.estado = 'voltando'; p.t = 0;
  const volta = a => Math.atan2(Math.sin(a), Math.cos(a)); // volta pelo giro mais curto
  p.de = { off: [...p.off], giro: p.giro.map(volta) };
}

function animarPetala(p, dt) {
  p.t += dt;
  if (p.estado === 'caindo') {
    p.vel[1] -= 1.25 * dt;                                  // gravidade
    const ar = Math.exp(-dt * 1.3);                         // resistência do ar
    p.vel = p.vel.map(v => v * ar);
    const balanco = Math.sin(p.t * 4.2 + p.fase);
    p.off[0] += (p.vel[0] + balanco * .38 * limitar(p.t)) * dt;
    p.off[1] += p.vel[1] * dt;
    p.off[2] += p.vel[2] * dt;
    p.giro[0] += p.vgiro[0] * dt * .7;
    p.giro[1] += p.vgiro[1] * dt * .5 + balanco * 2 * dt;
    p.giro[2] += p.vgiro[2] * dt * .4;
    p.alfa = 1 - limitar((p.t - 2.2) / .9);
  } else if (p.estado === 'voltando') {
    const k = limitar(p.t / 1.9), e = 1 - Math.pow(1 - k, 3), mola = Math.sin(k * Math.PI);
    p.off = p.de.off.map(v => v * (1 - e));
    p.off[2] += mola * .22;                                 // volta fazendo um arco
    p.giro = p.de.giro.map(v => v * (1 - e));
    p.alfa += (1 - p.alfa) * limitar(dt * 9);
    if (k === 1) { p.estado = 'presa'; p.alfa = 1; p.off = [0, 0, 0]; p.giro = [0, 0, 0]; }
  }
}

function quadro(agora) {
  requestAnimationFrame(quadro);
  const dt = Math.min(.05, (agora - ultimo) / 1000 || .016); ultimo = agora;
  const pose = window.florPose;
  if (!caixa.offsetWidth || !pose || document.hidden) { abertura = 0; return; }
  tela.style.opacity = pose.alfa * (window.florMistura ?? 1);
  if (pose.alfa < .02) return;                              // fora de cena: não gasta processamento
  const t = calmo ? 0 : (window.florParado ? window.florInstante : agora / 1000);
  const foto = window.florFoto;
  abertura = calmo || foto || window.florParado ? 1 : Math.min(1, abertura + dt / 1.8);  // a flor desabrocha ao entrar

  if (!window.florParado) {
    olhar.x += (mira.x - olhar.x) * limitar(dt * 2.5);
    olhar.y += (mira.y - olhar.y) * limitar(dt * 2.5);
  }
  const flor = mul(
    RY(pose.ry + olhar.x * .22 + Math.sin(t * .35) * .04),
    RX(.20 + olhar.y * .18 + Math.sin(t * .47) * .03),
    RZ(pose.rz + (window.florVento || 0) + Math.sin(t * .22) * .035 - (1 - abertura) ** 2 * .7));

  const cx = W * pose.x, cy = H * pose.y, R = raio * pose.s;
  const flores = ARRANJO.map((a, i) => {
    if (!a) return flor;
    const [dx, dy, dz, esc, gy, gx] = a;
    const lado = (pose.lado ?? 1) * (i >= 2 ? 1 - 2 * (pose.par || 0) : 1);
    const nasce = .4 + .6 * abertura, balanco = Math.sin(t * .6 + i * 2.1);
    return mul(
      T(dx * lado, dy + (i >= 2 ? (pose.par || 0) * .95 : 0) + balanco * .018, dz - (1 - Math.abs(lado)) * .4),
      RY(gy * lado + olhar.x * .3 + balanco * .05), RX(gx + olhar.y * .25),
      RZ((window.florVento || 0) * 1.5 + balanco * .04), S(esc * nasce, esc * nasce, esc * nasce));
  });
  const projetar = (m, [x, y, z]) => {
    const X = m[0]*x + m[4]*y + m[8]*z + m[12], Y = m[1]*x + m[5]*y + m[9]*z + m[13], Z = m[2]*x + m[6]*y + m[10]*z + m[14];
    const w = (DIST - Z) / DIST;
    return [cx + X * R / w, cy - Y * R / w, Z];
  };

  // posição de cada pétala "no lugar", e qual delas está sob o mouse (a da frente)
  let alvo = null, frente = -1e9;
  for (const p of petalas) {
    const abre = 1 - Math.pow(1 - limitar(abertura * 1.6 - (p.ang % 1.3) * .4), 3);
    p.abre = abre;
    p.incAtual = p.incl + (1 - abre) * (p.tulipa ? .5 : 1.35) + Math.sin(t * 1.1 + p.fase) * .025;
    p.base = p.tulipa ? RY(p.ang) : mul(RZ(p.ang), T(0, p.centro, p.z + (1 - abre) * .25));
    if (!mouse || window.florParado || abertura < 1 || pose.alfa < .6) continue;
    const lugar = mul(flores[p.f], p.base, RX(p.incAtual), RY(p.torce), S(1, p.tam, 1));
    const pts = p.contorno.map(v => projetar(lugar, v));
    p.sob = dentro(mouse, pts);
    const prof = pts[10][2] * .3 + pts[5][2] * .7;
    if (p.sob && prof > frente) { frente = prof; alvo = p; }
  }
  if (!calmo && abertura === 1 && !window.florParado && (proximaQueda -= dt) < 0) {
    proximaQueda = rand(3.5, 7);                              // de vez em quando uma pétala se solta
    const soltas = petalas.filter(p => p.estado === 'presa');
    if (soltas.length) derrubar(soltas[Math.floor(Math.random() * soltas.length)]);
  }
  for (const p of petalas) {
    if (!mouse) p.sob = false;
    if (p === alvo && p.estado !== 'caindo') derrubar(p);
    else if (p.estado === 'caindo') {
      p.fora = p.sob ? 0 : (p.fora || 0) + dt;              // só conta com o mouse fora do lugar
      if (p.fora > ESPERA) voltar(p);
    }
    animarPetala(p, dt);
  }

  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.uniform2f(U.uTela, W, H); gl.uniform2f(U.uCentro, cx, cy); gl.uniform1f(U.uRaio, R);

  for (const f of folhas) desenhar(folha, mul(flor, f), 0, 1, 1);
  miolos.forEach((m, i) => desenhar(m, flores[i], 0, 1, 1));
  for (const p of petalas) {
    if (p.alfa <= 0) continue;
    desenhar(p.m, mul(T(...p.off), flores[p.f], p.base,
      RZ(p.giro[2]), RY(p.torce + p.giro[1]), RX(p.incAtual + p.giro[0]), S(1, p.tam, 1)), p.modo, p.alfa, p.tom);
  }
  for (const g of polen) {
    const sobe = (t * g.v + g.f) % 1;
    const a = g.a + t * g.v * .6;
    desenhar(grao, mul(T(Math.cos(a) * g.r, Math.sin(a) * g.r + (sobe - .5) * .25, g.z + Math.sin(t + g.f) * .05),
      S(g.tam, g.tam, g.tam)), 0, Math.sin(sobe * Math.PI) * .8 * abertura, 1);
  }
  if (foto) {                                               // copia a flor pronta para a transição
    window.florFoto = null; window.florParado = true; window.florInstante = t;
    foto(tela);
  }
}
requestAnimationFrame(quadro);
})();

/* ========== HISTÓRIA NA ROLAGEM ========== */
(() => {
const site = document.getElementById('site');
if (!site) return;
const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
const limitar = v => Math.max(0, Math.min(1, v));
const rand = (a, b) => a + Math.random() * (b - a);
const cenas = [...document.querySelectorAll('[data-cena]')];
const barra = document.querySelector('.progresso');
const links = [...document.querySelectorAll('.nav a')];

/* ---- a "câmera": como o girassol aparece em cada cena ---- */
const POSES = {
  //          x     y    tamanho  giroY  giroZ  opacidade  lado  par
  inicio:  [ .91,  .50,  .62, -.45,  0,   1,    1,  0],
  sobre:   [-.06,  .50,  .90,  .60,  .9,  .7,  -1,  0],
  projeto: [1.08, 1.02,  .55, -.90, 1.8,  .3,   1,  0],
  cosmos:  [ .50, 1.55,  .55,  0,   1.2,  0,    0,  0],
  nome:    [ .50, 1.50,  .60,  0,   2.4,  0,    0,  0],
  contato: [ .50, 1.22,  .66,  0,  3.14,  .95,  1,  1],
};
const poseDe = c => {
  const p = [...POSES[c.dataset.cena]];
  if (innerWidth < 760) {                      // celular: nome em cima, flores embaixo
    if (c.dataset.cena === 'inicio') [p[0], p[1], p[2]] = [.63, .70, .35];
    else p[5] *= .25;                          // nas outras cenas o texto vem na frente
  }
  return p;
};
let atual = null;
function alvo() {
  const meio = scrollY + innerHeight / 2;
  const centros = cenas.map(c => c.offsetTop + c.offsetHeight / 2);
  let i = 0;
  while (i < cenas.length - 2 && meio > centros[i + 1]) i++;
  let k = limitar((meio - centros[i]) / (centros[i + 1] - centros[i]));
  k = k * k * (3 - 2 * k);
  const a = poseDe(cenas[i]), b = poseDe(cenas[i + 1]);
  return a.map((v, j) => v + (b[j] - v) * k);
}
const publicar = p => window.florPose = { x: p[0], y: p[1], s: p[2], ry: p[3], rz: p[4], alfa: p[5], lado: p[6], par: p[7] };

/* ---- títulos que se embaralham ao aparecer ---- */
const SIMBOLOS = '!<>-_\\/[]{}=+*^?#01';
function embaralhar(el) {
  const texto = el.dataset.texto || (el.dataset.texto = el.textContent);
  el.setAttribute('aria-label', texto);
  if (calmo) return;
  const t0 = performance.now();
  (function passo(agora) {
    const k = limitar((agora - t0) / 900);
    el.textContent = [...texto].map((c, i) =>
      c === ' ' || i < k * texto.length ? c : SIMBOLOS[Math.floor(Math.random() * SIMBOLOS.length)]).join('');
    if (k < 1) requestAnimationFrame(passo);
    else separar(el, texto);
  })(t0);
}
let letras = [];
function separar(el, texto) {                     // cada letra passa a reagir ao mouse
  el.innerHTML = '';
  texto.split(' ').forEach((palavra, i) => {
    if (i) el.append(' ');
    const p = el.appendChild(document.createElement('span'));
    p.className = 'palavra'; p.setAttribute('aria-hidden', 'true');
    for (const c of palavra) {
      const l = p.appendChild(document.createElement('span'));
      l.className = 'letra'; l.textContent = c; letras.push(l);
    }
  });
  letras = letras.filter(l => l.isConnected);
}
const observador = new IntersectionObserver(entradas => {
  for (const e of entradas) {
    if (!e.isIntersecting) continue;
    e.target.classList.add('visivel');
    e.target.querySelectorAll('[data-embaralhar]').forEach(embaralhar);
    observador.unobserve(e.target);
  }
}, { threshold: .3 });

/* ---- desenhos dos projetos (um vídeo dentro da <figure> substitui o desenho) ---- */
const AMARELO = '#ffc61a';
const linha = (c, x1, y1, x2, y2) => { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };
const ponto = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, 6.29); c.fill(); };
const DESENHOS = {
  orbitas(c, w, h, t, m) {                        // M-1000: astronomia e matemática
    const R = Math.min(w, h) * .46;
    for (let i = 1; i <= 5; i++) {
      const rx = R * i / 5, ry = rx * (.38 + m.y * .2), a = t * (1.4 / i) + i * 1.7;
      c.strokeStyle = 'rgba(255,255,255,.16)';
      c.beginPath(); c.ellipse(w / 2, h / 2, rx, ry, -.35, 0, 6.29); c.stroke();
      const x = Math.cos(a) * rx, y = Math.sin(a) * ry;
      c.fillStyle = i === 3 ? AMARELO : '#fff';
      ponto(c, w / 2 + x * Math.cos(-.35) - y * Math.sin(-.35), h / 2 + x * Math.sin(-.35) + y * Math.cos(-.35), i === 3 ? 7 : 3.5);
    }
    c.fillStyle = AMARELO; ponto(c, w / 2, h / 2, R * .07);
  },
  sensor(c, w, h, t, m) {                         // ESP32: leituras chegando dos sensores
    const x0 = w * .08, larg = w * .84;
    [[.28, 2.1, AMARELO], [.5, 3.3, '#fff'], [.72, 1.4, '#777']].forEach(([alt, f, cor], n) => {
      const valor = x => Math.sin(x * f * 6 + t * (1.5 + n * .4)) * .6 + Math.sin(x * f * 17 - t * 3) * .25 * (1 + m.y);
      c.strokeStyle = cor; c.beginPath();
      for (let i = 0; i <= 160; i++) {
        const k = i / 160;
        c[i ? 'lineTo' : 'moveTo'](x0 + k * larg, h * alt + valor(k) * h * .07);
      }
      c.stroke();
      c.fillStyle = cor; ponto(c, x0 + larg, h * alt + valor(1) * h * .07, 4);
    });
  },
  mao(c, w, h, t, m) {                            // visão computacional: pontos de uma mão
    const s = Math.min(w, h) * .0042, cx = w / 2 + m.x * 30, cy = h * .84 + m.y * 20;
    const dedos = [[-52,-52,-30,26], [-28,-112,-12,30], [0,-118,0,34], [27,-110,12,31], [50,-95,24,26]];
    const P = (x, y) => [cx + x * s, cy + y * s];
    const pulso = P(0, 0), pts = [pulso];
    c.strokeStyle = 'rgba(255,255,255,.4)';
    dedos.forEach(([bx, by, dx, comp], d) => {
      const dobra = (1 - Math.cos(t * 1.6 - d * .55)) * .32;
      let x = bx, y = by, ant = P(x, y);
      linha(c, ...pulso, ...ant); pts.push(ant);
      for (let j = 0; j < 3; j++) {
        const a = Math.atan2(-60, dx) + dobra * (j + 1) * (d ? (bx < 0 ? -.35 : .35) : 1);
        x += Math.cos(a) * comp * (1 - j * .14); y += Math.sin(a) * comp * (1 - j * .14) * (1 - dobra * .25);
        const p = P(x, y); linha(c, ...ant, ...p); ant = p; pts.push(p);
      }
    });
    c.fillStyle = AMARELO; pts.forEach(p => ponto(c, p[0], p[1], 3.5));
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x0 = Math.min(...xs) - 16, y0 = Math.min(...ys) - 16, x1 = Math.max(...xs) + 16, y1 = Math.max(...ys) + 16;
    c.strokeStyle = AMARELO;                       // cantos da "detecção"
    for (const [x, y, sx, sy] of [[x0,y0,1,1], [x1,y0,-1,1], [x0,y1,1,-1], [x1,y1,-1,-1]]) {
      linha(c, x, y, x + 18 * sx, y); linha(c, x, y, x, y + 18 * sy);
    }
  },
};
const figuras = [...document.querySelectorAll('figure[data-desenho]')]
  .filter(f => !f.querySelector('video'))
  .map(f => {
    const tela = f.appendChild(document.createElement('canvas'));
    return { f, tela, ctx: tela.getContext('2d'), desenho: DESENHOS[f.dataset.desenho] };
  });
const mouse = { x: 0, y: 0 };
addEventListener('pointermove', e => { mouse.x = e.clientX / innerWidth - .5; mouse.y = e.clientY / innerHeight - .5; });

const acender = document.querySelector('[data-acender]');
if (acender) acender.innerHTML = acender.textContent.trim().split(/\s+/).map(p => `<span>${p}</span>`).join(' ');
const palavras = acender ? [...acender.children] : [];

const anel = document.querySelector('.cursor-anel');
const fino = matchMedia('(pointer: fine)').matches;
const rato = { x: -99, y: -99, ax: -99, ay: -99 };
addEventListener('pointermove', e => {
  rato.x = e.clientX; rato.y = e.clientY;
  anel.classList.toggle('grande', !!e.target.closest('a, button, .name-blob'));
});

/* ---- céu ---- */
const ceu = document.getElementById('ceu'), ctx = ceu.getContext('2d');
let estrelas = [], dpr = 1, antesY = scrollY, veloc = 0;
const ondas = [];
addEventListener('pointerdown', e => { if (!site.hidden && !calmo) ondas.push({ x: e.clientX, y: e.clientY, r: 0 }); });
function ajustar() {
  dpr = Math.min(devicePixelRatio || 1, 2);
  ceu.width = innerWidth * dpr; ceu.height = innerHeight * dpr;
  estrelas = Array.from({ length: Math.min(260, innerWidth * innerHeight / 5000) }, () =>
    ({ x: rand(0, innerWidth), y: rand(0, innerHeight), r: rand(.3, 1.1), f: rand(0, 6.28), p: rand(.04, .25) }));
}
addEventListener('resize', ajustar);
ajustar();

/* ---- transição: os pontos da galáxia viajam e montam o girassol ---- */
function transformar(galaxia, cx, cy) {
  const tela = document.getElementById('transicao');
  const W = innerWidth, H = innerHeight;
  const gl = tela.getContext('webgl', { premultipliedAlpha: true });
  if (!gl) return;
  window.florMistura = 0;
  window.florFoto = flor => {
    const copia = document.createElement('canvas');
    copia.width = W; copia.height = H;
    const c = copia.getContext('2d', { willReadFrequently: true });
    c.drawImage(flor, 0, 0, W, H);
    animar(c.getImageData(0, 0, W, H).data);
  };

  function animar(flor) {
    const gal = galaxia.getContext('2d').getImageData(0, 0, W, H).data;
    // destino: uma grade sobre os pixels da flor (mais fina = mais partículas)
    let area = 0;
    for (let i = 3; i < flor.length; i += 64) if (flor[i] > 120) area++;
    const passo = Math.max(2, Math.sqrt(area * 16 / (innerWidth < 760 ? 16000 : 60000)));
    const destinos = [];
    for (let y = 0; y < H; y += passo)
      for (let x = 0; x < W; x += passo) {
        const i = ((y | 0) * W + (x | 0)) * 4, a = flor[i+3];
        if (a > 90) destinos.push([x, y, flor[i] / a, flor[i+1] / a, flor[i+2] / a]);
      }
    // origem: pontos da galáxia, mais densos onde há mais luz
    const origem = () => {
      let x, y, i, tentativas = 0;
      do {
        x = Math.random() * W | 0; y = Math.random() * H | 0; i = (y * W + x) * 4;
      } while (++tentativas < 40 && (gal[i] + gal[i+1] + gal[i+2]) / 765 < Math.random() * .8 + .06);
      return [x, y, gal[i] / 255, gal[i+1] / 255, gal[i+2] / 255];
    };
    const dados = new Float32Array(destinos.length * 11);
    destinos.forEach(([x, y, r, g, b], n) => {
      const [ox, oy, or, og, ob] = origem();
      dados.set([ox, oy, x, y, or, og, ob, r, g, b, Math.random()], n * 11);
    });

    const prog = gl.createProgram();
    for (const [tipo, fonte] of [[gl.VERTEX_SHADER, `
      attribute vec2 aDe, aPara; attribute vec3 aCorDe, aCorPara; attribute float aSorte;
      uniform float uT, uDpr, uPasso; uniform vec2 uRes, uC;
      varying vec4 vCor;
      vec2 gira(vec2 v, float a) { return vec2(v.x * cos(a) - v.y * sin(a), v.x * sin(a) + v.y * cos(a)); }
      void main() {
        // 1) a galáxia espirala para dentro do buraco negro
        float k = clamp(uT / 1.5, 0.0, 1.0); k = k * k * (3.0 - 2.0 * k);
        vec2 v = aDe - uC;
        float volta = k * (2.2 + 260.0 / (length(v) + 70.0));
        vec2 perto = uC + gira(v, volta) * (1.0 - 0.9 * k);
        // 2) e sai em arco, montando a flor
        float m = clamp((uT - 1.25 - aSorte * 0.7) / 1.7, 0.0, 1.0);
        float e = m < 0.5 ? 4.0 * m * m * m : 1.0 - pow(-2.0 * m + 2.0, 3.0) / 2.0;
        vec2 rumo = aPara - uC;
        vec2 p = mix(perto, aPara, e) + vec2(-rumo.y, rumo.x) * sin(e * 3.14159) * (0.25 + aSorte * 0.3);
        gl_Position = vec4(p.x / uRes.x * 2.0 - 1.0, 1.0 - p.y / uRes.y * 2.0, 0.0, 1.0);
        float voo = sin(e * 3.14159);
        gl_PointSize = mix(2.0 + aSorte, uPasso * 1.55, e * e) * (1.0 + voo * 0.3) * uDpr;
        vec3 cor = mix(aCorDe * 1.25, aCorPara, e) + vec3(1.0, 0.75, 0.2) * voo * 0.35;
        float luz = dot(aCorDe, vec3(0.33));                     // pontos escuros não viram manchas
        vCor = vec4(cor, mix(smoothstep(0.04, 0.3, luz), 1.0, e) * (1.0 - clamp((uT - 3.7) / 0.7, 0.0, 1.0)));
      }`], [gl.FRAGMENT_SHADER, `
      precision mediump float; varying vec4 vCor;
      void main() {
        float a = smoothstep(0.5, 0.36, length(gl_PointCoord - 0.5)) * vCor.a;
        gl_FragColor = vec4(vCor.rgb * a, a);
      }`]]) {
      const sh = gl.createShader(tipo);
      gl.shaderSource(sh, fonte); gl.compileShader(sh);
      gl.attachShader(prog, sh);
    }
    gl.linkProgram(prog); gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, dados, gl.STATIC_DRAW);
    let desloc = 0;
    for (const [nome, tam] of [['aDe', 2], ['aPara', 2], ['aCorDe', 3], ['aCorPara', 3], ['aSorte', 1]]) {
      const loc = gl.getAttribLocation(prog, nome);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, tam, gl.FLOAT, false, 44, desloc * 4);
      desloc += tam;
    }
    const d = Math.min(devicePixelRatio || 1, 2);
    tela.width = W * d; tela.height = H * d; tela.hidden = false;
    gl.viewport(0, 0, tela.width, tela.height);
    gl.uniform1f(gl.getUniformLocation(prog, 'uDpr'), d);
    gl.uniform1f(gl.getUniformLocation(prog, 'uPasso'), passo);
    gl.uniform2f(gl.getUniformLocation(prog, 'uRes'), W, H);
    gl.uniform2f(gl.getUniformLocation(prog, 'uC'), cx, cy);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const uT = gl.getUniformLocation(prog, 'uT');
    let t = 0, antes = 0, mostrou = false;
    (function quadro(agora) {
      if (antes) t += Math.min(.05, (agora - antes) / 1000);     // não pula partes em máquinas lentas
      antes = agora || 0;
      gl.uniform1f(uT, t);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.POINTS, 0, destinos.length);
      window.florMistura = limitar((t - 3.2) / .6);
      if (t > 2.4 && !mostrou) { mostrou = true; revelarCenas(); }
      if (t < 4.4) return requestAnimationFrame(quadro);
      tela.hidden = true; window.florParado = false; window.florMistura = 1;
    })();
  }
}

/* ---- som ambiente (desligado até a pessoa ligar) ---- */
const botaoSom = document.getElementById('som');
let audio = null, volume = null, ligado = false;
botaoSom?.addEventListener('click', () => {
  if (!audio) {
    audio = new AudioContext();
    volume = audio.createGain(); volume.gain.value = 0;
    const filtro = audio.createBiquadFilter(); filtro.type = 'lowpass'; filtro.frequency.value = 520;
    filtro.connect(volume).connect(audio.destination);
    [55, 82.5, 110.3, 164.6, 220.4].forEach((f, i) => {           // acorde grave e lento
      const o = audio.createOscillator(), g = audio.createGain(), lfo = audio.createOscillator(), prof = audio.createGain();
      o.type = i < 2 ? 'sine' : 'triangle'; o.frequency.value = f;
      g.gain.value = .22 / (i + 1);
      lfo.frequency.value = .04 + i * .023; prof.gain.value = g.gain.value * .7;
      lfo.connect(prof).connect(g.gain);
      o.connect(g).connect(filtro); o.start(); lfo.start();
    });
  }
  ligado = !ligado;
  audio.resume();
  volume.gain.setTargetAtTime(ligado ? .5 : 0, audio.currentTime, .6);
  botaoSom.setAttribute('aria-pressed', ligado);
  botaoSom.querySelector('span').textContent = ligado ? 'ligado' : 'desligado';
});

/* ---- KAIKE feito de poeira: o mouse desfaz e ele se reagrupa ---- */
const telaNome = document.getElementById('poeira'), cn = telaNome.getContext('2d');
let graos = [], nw = 0, nh = 0;
function montarNome() {
  nw = telaNome.clientWidth; nh = telaNome.clientHeight;
  telaNome.width = nw * dpr; telaNome.height = nh * dpr;
  const m = document.createElement('canvas'); m.width = nw; m.height = nh;
  const c = m.getContext('2d', { willReadFrequently: true });
  c.font = '800 100px Syne, sans-serif';
  const tam = Math.min(100 * nw * .86 / c.measureText('KAIKE').width, nh * .5);
  c.font = `800 ${tam}px Syne, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('KAIKE', nw / 2, nh / 2);
  const d = c.getImageData(0, 0, nw, nh).data, passo = nw < 760 ? 4 : 6;
  graos = [];
  for (let y = 0; y < nh; y += passo)
    for (let x = 0; x < nw; x += passo)
      if (d[(y * nw + x) * 4 + 3] > 128)
        graos.push({ hx: x, hy: y, x: rand(0, nw), y: rand(0, nh), vx: 0, vy: 0, tam: rand(1.4, 3), k: rand(.6, 1.4), ouro: Math.random() < .12 });
}
addEventListener('resize', () => graos = []);
function poeira(dt) {
  const r = telaNome.getBoundingClientRect();
  if (r.bottom < 0 || r.top > innerHeight) { graos = []; return; }  // ao voltar, ele se forma de novo
  if (!graos.length) montarNome();
  const mx = rato.x - r.left, my = rato.y - r.top, f = Math.min(3, dt * 60);
  cn.setTransform(dpr, 0, 0, dpr, 0, 0);
  cn.clearRect(0, 0, nw, nh);
  for (const g of graos) {
    const dx = g.x - mx, dy = g.y - my, d2 = dx * dx + dy * dy;
    if (d2 < 12000) {
      const dist = Math.sqrt(d2) || 1, forca = (1 - dist / 110) * 2.4 * g.k * f;
      g.vx += (dx - dy * .6) / dist * forca; g.vy += (dy + dx * .6) / dist * forca;
    }
    g.vx = (g.vx + (g.hx - g.x) * .012 * g.k * f) * Math.pow(.88, f);
    g.vy = (g.vy + (g.hy - g.y) * .012 * g.k * f) * Math.pow(.88, f);
    g.x += g.vx * f; g.y += g.vy * f;
    cn.fillStyle = g.ouro ? AMARELO : '#f4f2ec';
    cn.fillRect(g.x, g.y, g.tam, g.tam);
  }
}

/* ---- ciclo ---- */
let ultimo = 0;
function quadro(agora) {
  requestAnimationFrame(quadro);
  const dt = Math.min(.05, (agora - ultimo) / 1000 || .016); ultimo = agora;
  if (site.hidden) return;
  const t = calmo ? 1 : agora / 1000;

  const destino = alvo(), k = calmo ? 1 : limitar(dt * 6);
  atual = atual ? atual.map((v, i) => v + (destino[i] - v) * k) : destino;
  publicar(atual);

  barra.style.transform = `scaleX(${limitar(scrollY / (document.documentElement.scrollHeight - innerHeight))})`;
  const meio = scrollY + innerHeight * .5;
  const cena = cenas.filter(c => c.offsetTop <= meio).pop() || cenas[0];
  links.forEach(a => a.classList.toggle('ativo', a.hash === '#' + cena.closest('[id]').id));

  if (palavras.length) {
    const r = acender.getBoundingClientRect();
    const lido = limitar((innerHeight * .85 - r.top) / (innerHeight * .45)) * palavras.length;
    palavras.forEach((p, i) => p.classList.toggle('aceso', calmo || i < lido));
  }
  if (fino) {
    rato.ax += (rato.x - rato.ax) * limitar(dt * 14); rato.ay += (rato.y - rato.ay) * limitar(dt * 14);
    anel.style.translate = `${rato.ax}px ${rato.ay}px`;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  ctx.fillStyle = '#fff';
  veloc += ((scrollY - antesY) / Math.max(dt, .001) - veloc) * limitar(dt * 8);
  antesY = scrollY;
  window.florVento = calmo ? 0 : Math.max(-.22, Math.min(.22, veloc * .00008)); // a rolagem balança a flor
  for (const o of ondas) o.r += 700 * dt;
  while (ondas.length && ondas[0].r > 700) ondas.shift();
  const perto = [];
  for (const s of estrelas) {
    let x = s.x, y = ((s.y - scrollY * s.p) % innerHeight + innerHeight) % innerHeight; // profundidade na rolagem
    for (const o of ondas) {                                     // a onda do clique empurra as estrelas
      const dx = x - o.x, dy = y - o.y, d = Math.hypot(dx, dy) || 1;
      const f = Math.max(0, 1 - Math.abs(d - o.r) / 60) * (1 - o.r / 700) * 28;
      x += dx / d * f; y += dy / d * f;
    }
    const rastro = calmo ? 0 : Math.min(90, Math.abs(veloc) * s.p * .12);     // dobra espacial
    ctx.globalAlpha = .15 + .35 * Math.abs(Math.sin(t * .5 + s.f)) + Math.min(.4, rastro / 60);
    ctx.fillRect(x, y - (veloc < 0 ? rastro : 0), s.r * 1.6, s.r * 1.6 + rastro);
    if (fino && Math.hypot(x - rato.x, y - rato.y) < 150) perto.push([x, y]);
  }
  ctx.strokeStyle = '#fff'; ctx.lineWidth = .6;                   // constelação ao redor do mouse
  perto.forEach(([x, y], i) => {
    ctx.globalAlpha = .28 * (1 - Math.hypot(x - rato.x, y - rato.y) / 150);
    linha(ctx, x, y, rato.x, rato.y);
    for (let j = i + 1; j < perto.length; j++)
      if (Math.hypot(x - perto[j][0], y - perto[j][1]) < 90) linha(ctx, x, y, ...perto[j]);
  });
  for (const o of ondas) {
    ctx.globalAlpha = .35 * (1 - o.r / 700);
    ctx.beginPath(); ctx.arc(o.x, o.y, o.r, 0, 6.29); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  for (const l of letras) {                                       // letras dos títulos
    const r = l.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) continue;
    const f = fino ? Math.max(0, 1 - Math.hypot(rato.x - r.left - r.width / 2, rato.y - r.top - r.height / 2) / 140) : 0;
    l.style.translate = `0 ${-f * f * 18}px`;
    l.style.color = f > .45 ? AMARELO : '';
  }
  poeira(dt);

  for (const f of figuras) {
    const r = f.f.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) continue;            // só desenha o que está na tela
    const w = Math.round(r.width), h = Math.round(r.height);
    if (f.tela.width !== w * dpr || f.tela.height !== h * dpr) { f.tela.width = w * dpr; f.tela.height = h * dpr; }
    f.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    f.ctx.clearRect(0, 0, w, h);
    f.ctx.lineWidth = 1.2;
    f.desenho(f.ctx, w, h, t, mouse);
  }
}

const revelarCenas = () => cenas.forEach(c => observador.observe(c));
function comecar(detalhe) {
  atual = alvo(); publicar(atual);
  if (detalhe?.foto && !calmo) { scrollTo(0, 0); transformar(detalhe.foto, detalhe.x, detalhe.y); }
  else revelarCenas();
  if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
}
addEventListener('entrou', e => comecar(e.detail));
if (typeof jaEntrou !== 'undefined' && jaEntrou) {
  document.getElementById('intro').style.display = 'none';
  document.body.classList.remove('locked');
  site.hidden = false;
  comecar();
}
requestAnimationFrame(quadro);

/* ---- carregamento ---- */
const carga = document.getElementById('carregando');
if (carga) {
  const num = carga.querySelector('span'), t0 = performance.now();
  let pronto = false;
  Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 2500))]).then(() => pronto = true);
  (function conta(agora) {
    const k = limitar((agora - t0) / 900);
    num.textContent = Math.round(k * (pronto ? 100 : 90));
    if (k < 1 || !pronto) return requestAnimationFrame(conta);
    carga.classList.add('fim');
  })(t0);
}
})();

/* ========== COSMOS: sistema solar e a Lua de hoje ========== */
(() => {
const tela = document.getElementById('planetas');
if (!tela) return;
const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ficha = document.getElementById('ficha'), dataEl = document.getElementById('data-orbita');
const rad = g => g * Math.PI / 180;
// nome, período (dias), longitude média em 01/01/2000, raio desenhado, cor, curiosidade
const PLANETAS = [
  ['Mercúrio', 87.97, 252.25, 4, '#b5ada2', 'Um ano em Mercúrio dura só 88 dias.'],
  ['Vênus', 224.7, 181.98, 7, '#e8c48a', 'Gira ao contrário da maioria dos planetas.'],
  ['Terra', 365.26, 100.46, 7.5, '#4f8fe0', 'Cerca de 71% da superfície é coberta por água.'],
  ['Marte', 686.98, 355.45, 5.5, '#d0603a', 'Abriga o Olympus Mons, o maior vulcão conhecido.'],
  ['Júpiter', 4332.6, 34.40, 16, '#d8b08a', 'O maior planeta. Sua Mancha Vermelha é uma tempestade.'],
  ['Saturno', 10759, 49.94, 13, '#e3cd95', 'Seus anéis são feitos principalmente de gelo.'],
  ['Urano', 30687, 313.23, 10, '#9fdde0', 'Gira praticamente deitado.'],
  ['Netuno', 60190, 304.88, 10, '#5474e8', 'Um ano em Netuno dura cerca de 165 anos da Terra.'],
];
const J2000 = Date.UTC(2000, 0, 1, 12), DIA = 864e5;
let dias = (Date.now() - J2000) / DIA, escolhido = -1, travado = -1, mouse = null, ultimo = 0;
tela.addEventListener('pointermove', e => mouse = [e.offsetX, e.offsetY]);
tela.addEventListener('pointerleave', () => mouse = null);
tela.addEventListener('pointerdown', e => { mouse = [e.offsetX, e.offsetY]; travado = -1; setTimeout(() => travado = escolhido, 60); });

function esfera(c, x, y, r, cor, luzX, luzY) {
  const d = Math.hypot(luzX - x, luzY - y) || 1, lx = (luzX - x) / d, ly = (luzY - y) / d;
  const g = c.createRadialGradient(x + lx * r * .5, y + ly * r * .5, r * .1, x, y, r * 1.25);
  g.addColorStop(0, '#fff'); g.addColorStop(.18, cor); g.addColorStop(1, '#05060a');
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 6.29); c.fill();
}

function quadro(agora) {
  requestAnimationFrame(quadro);
  const dt = Math.min(.05, (agora - ultimo) / 1000 || .016); ultimo = agora;
  const caixa = tela.getBoundingClientRect();
  if (!caixa.width || caixa.bottom < 0 || caixa.top > innerHeight) return;
  const dpr = Math.min(devicePixelRatio || 1, 2), w = Math.round(caixa.width), h = Math.round(caixa.height);
  if (tela.width !== w * dpr || tela.height !== h * dpr) { tela.width = w * dpr; tela.height = h * dpr; }
  const c = tela.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  if (!calmo && escolhido < 0) dias += dt * 18;              // passa o tempo; parar sobre um planeta congela
  dataEl.textContent = new Date(J2000 + dias * DIA).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

  const cx = w / 2, cy = h / 2, max = Math.min(w / 2 - 20, (h / 2 - 20) / .46), achatar = .46;
  const corpos = PLANETAS.map(([, per, lon, r, cor], i) => {
    const orbita = max * (.14 + .86 * i / 7), a = rad(lon) + dias / per * Math.PI * 2;
    return { i, orbita, x: cx + Math.cos(a) * orbita, y: cy - Math.sin(a) * orbita * achatar, r: r * Math.max(.6, Math.min(1.25, max / 520)), cor };
  });
  escolhido = travado;
  if (mouse) for (const p of corpos) if (Math.hypot(mouse[0] - p.x, mouse[1] - p.y) < p.r + 14) escolhido = p.i;

  for (const p of corpos) {
    c.strokeStyle = p.i === escolhido ? 'rgba(255,198,26,.6)' : 'rgba(255,255,255,.11)';
    c.beginPath(); c.ellipse(cx, cy, p.orbita, p.orbita * achatar, 0, 0, 6.29); c.stroke();
  }
  const sol = max * .06;
  const g = c.createRadialGradient(cx, cy, sol * .3, cx, cy, sol * 3);
  g.addColorStop(0, '#fff6d8'); g.addColorStop(.3, '#ffc61a'); g.addColorStop(.36, 'rgba(255,150,20,.35)'); g.addColorStop(1, 'rgba(255,120,0,0)');
  let solFeito = false;
  const desenharSol = () => { c.fillStyle = g; c.beginPath(); c.arc(cx, cy, sol * 3, 0, 6.29); c.fill(); solFeito = true; };
  for (const p of [...corpos].sort((a, b) => a.y - b.y)) {     // quem está atrás é desenhado primeiro
    if (!solFeito && p.y > cy) desenharSol();
    const anel = (de, ate) => {
      c.strokeStyle = 'rgba(230,210,160,.75)'; c.lineWidth = p.r * .35;
      c.beginPath(); c.ellipse(p.x, p.y, p.r * 1.9, p.r * .62, -.25, de, ate); c.stroke(); c.lineWidth = 1;
    };
    if (p.i === 5) anel(Math.PI, Math.PI * 2);
    esfera(c, p.x, p.y, p.r, p.cor, cx, cy);
    if (p.i === 5) anel(0, Math.PI);
    if (p.i === escolhido) {
      c.fillStyle = '#f4f2ec'; c.font = '500 13px "Space Grotesk", sans-serif'; c.textAlign = 'center';
      c.fillText(PLANETAS[p.i][0], p.x, p.y - p.r - 10);
    }
  }
  if (!solFeito) desenharSol();
  const texto = escolhido < 0 ? 'Passe o mouse ou toque em um planeta.' : `${PLANETAS[escolhido][0]}: ${PLANETAS[escolhido][5]}`;
  if (ficha.textContent !== texto) ficha.textContent = texto;
}
requestAnimationFrame(quadro);

/* ---- fase da Lua (vista do hemisfério sul) ---- */
const lua = document.getElementById('lua-tela');
if (!lua) return;
const CICLO = 29.530588853;
const idade = (((Date.now() - Date.UTC(2000, 0, 6, 18, 14)) / DIA) % CICLO + CICLO) % CICLO;
const fase = idade / CICLO, iluminada = (1 - Math.cos(fase * Math.PI * 2)) / 2;
const nomes = ['Lua nova', 'Crescente', 'Quarto crescente', 'Crescente gibosa', 'Lua cheia', 'Minguante gibosa', 'Quarto minguante', 'Minguante'];
document.getElementById('lua-nome').textContent = nomes[Math.round(fase * 8) % 8];
document.getElementById('lua-info').textContent =
  `${Math.round(iluminada * 100)}% iluminada · ${idade.toFixed(1).replace('.', ',')} dias desde a lua nova`;

const L = 640; lua.width = lua.height = L;
const c = lua.getContext('2d'), img = c.createImageData(L, L);
const ruido = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const suave = (x, y) => {
  const i = Math.floor(x), j = Math.floor(y), u = (x - i) ** 2 * (3 - 2 * (x - i)), v = (y - j) ** 2 * (3 - 2 * (y - j));
  return ruido(i, j) * (1-u) * (1-v) + ruido(i+1, j) * u * (1-v) + ruido(i, j+1) * (1-u) * v + ruido(i+1, j+1) * u * v;
};
const crateras = Array.from({ length: 90 }, (_, i) => [ruido(i, 1) * 2 - 1, ruido(i, 2) * 2 - 1, .015 + ruido(i, 3) ** 3 * .11]);
// no hemisfério sul, a parte iluminada da crescente fica à esquerda
const ang = fase * Math.PI * 2, sol = [-Math.sin(ang), 0, -Math.cos(ang)];
for (let py = 0; py < L; py++)
  for (let px = 0; px < L; px++) {
    const x = (px - L / 2) / (L / 2 - 4), y = (py - L / 2) / (L / 2 - 4), d2 = x * x + y * y;
    if (d2 > 1) continue;
    const z = Math.sqrt(1 - d2);
    let tom = .74 - .3 * Math.max(0, suave(x * 2.3 + 9, y * 2.3 + 4) - .45) * 2 + (suave(x * 11, y * 11) - .5) * .18 + (suave(x * 40, y * 40) - .5) * .1;
    for (const [a, b, r] of crateras) {
      const d = Math.hypot(x - a, y - b) / r;
      if (d < 1.25) tom += d < .85 ? -.09 * (1 - d) - .02 : .1 * (1 - Math.abs(d - 1.05) / .2);
    }
    const luz = Math.max(0, x * sol[0] + z * sol[2]);
    const v = tom * (.07 + .98 * Math.pow(luz, .65)) * 255, o = (py * L + px) * 4;
    img.data[o] = v; img.data[o+1] = v * .98; img.data[o+2] = v * .95;
    img.data[o+3] = Math.min(1, (1 - Math.sqrt(d2)) * L / 3) * 255;
  }
c.putImageData(img, 0, 0);
})();