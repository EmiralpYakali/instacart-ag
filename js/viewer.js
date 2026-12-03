/* =========================================================================
   Bağımlılıksız WebGL2 ağ görüntüleyici
   - Düğümler: nokta sprite (gölgeli küre görünümü)
   - Kenarlar: tek bir LINES tamponu, eklemeli (additive) parlaklık
   - Vurgulu kenarlar: ekran uzayında kalın çizgi (instanced quad)
   - İki konum seti (p1, p5) arasında GPU'da geçiş (u_mix)
   ========================================================================= */
'use strict';

const M4 = {
  persp(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  },
  lookAt(e, c, up) {
    let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2];
    let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
      -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1]);
  },
  mul(a, b) {
    const o = new Float32Array(16);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s;
    }
    return o;
  }
};

const SH = {
  edgeVS: `#version 300 es
  in vec3 a_p1; in vec3 a_p5; in vec3 a_col;
  uniform mat4 u_mvp; uniform float u_mix; out vec3 v_col;
  void main(){ gl_Position = u_mvp * vec4(mix(a_p1, a_p5, u_mix), 1.0); v_col = a_col; }`,
  edgeFS: `#version 300 es
  precision mediump float; in vec3 v_col; uniform float u_gain; out vec4 o;
  void main(){ o = vec4(v_col * u_gain, 1.0); }`,
  nodeVS: `#version 300 es
  in vec3 a_p1; in vec3 a_p5; in vec3 a_col; in float a_size; in float a_alpha;
  uniform mat4 u_mvp; uniform mat4 u_view; uniform float u_mix; uniform float u_scale; uniform float u_maxPt;
  out vec3 v_col; out float v_alpha;
  void main(){
    vec3 p = mix(a_p1, a_p5, u_mix);
    vec4 vp = u_view * vec4(p, 1.0);
    float dz = -vp.z;
    if (dz < 2.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }  // kameranın dibindeki dev sprite'ları çizme
    gl_Position = u_mvp * vec4(p, 1.0);
    gl_PointSize = clamp(a_size * u_scale / dz, 1.6, u_maxPt);
    v_col = a_col; v_alpha = a_alpha * smoothstep(2.5, 8.0, dz);
  }`,
  nodeFS: `#version 300 es
  precision mediump float; in vec3 v_col; in float v_alpha; out vec4 o;
  void main(){
    vec2 c = gl_PointCoord * 2.0 - 1.0; float r = dot(c, c);
    if (r > 1.0) discard;
    float z = sqrt(1.0 - r);
    float light = 0.38 + 0.62 * max(dot(normalize(vec3(c.x, -c.y, z)), normalize(vec3(-0.4, 0.5, 0.75))), 0.0);
    float spec = pow(max(z - 0.15, 0.0), 8.0) * 0.35;
    float edge = smoothstep(1.0, 0.82, r);
    o = vec4(v_col * light + spec, v_alpha * edge);
  }`,
  lineVS: `#version 300 es
  in vec2 a_corner; in vec3 a_a1; in vec3 a_a5; in vec3 a_b1; in vec3 a_b5; in vec4 a_col; in float a_w; in float a_dash;
  uniform mat4 u_mvp; uniform float u_mix; uniform vec2 u_res;
  out vec4 v_col; out float v_t; out float v_dash; out float v_len;
  void main(){
    vec4 A = u_mvp * vec4(mix(a_a1, a_a5, u_mix), 1.0);
    vec4 B = u_mvp * vec4(mix(a_b1, a_b5, u_mix), 1.0);
    if (A.w < 0.05 || B.w < 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec2 sa = A.xy / A.w * 0.5 * u_res, sb = B.xy / B.w * 0.5 * u_res;
    vec2 d = sb - sa; float L = length(d); vec2 dir = L > 0.0001 ? d / L : vec2(1.0, 0.0);
    vec2 nrm = vec2(-dir.y, dir.x);
    vec4 P = mix(A, B, a_corner.x);
    P.xy += nrm * a_corner.y * a_w * 0.5 / (0.5 * u_res) * P.w;
    gl_Position = P; v_col = a_col; v_t = a_corner.x; v_dash = a_dash; v_len = L;
  }`,
  lineFS: `#version 300 es
  precision mediump float; in vec4 v_col; in float v_t; in float v_dash; in float v_len; out vec4 o;
  void main(){
    if (v_dash > 0.5 && mod(v_t * v_len / 7.0, 2.0) > 1.0) discard;
    o = v_col;
  }`
};

class NetViewer {
  constructor(canvas, onPick, onHover) {
    this.cv = canvas;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('webgl2');
    this.gl = gl; this.onPick = onPick; this.onHover = onHover;
    this.mix = 0; this.mixTarget = 0; this._mixTo = 0; this._mixFrom = 0; this._mixT0 = 0; this.gain = 1; this.boost = 1;
    this.theta = 0.6; this.phi = 1.15; this.dist = 260; this.target = [0, 0, 0];
    this.autoRotate = true; this.anim = null; this.lines = 0; this.labels = [];
    this.fov = 45 * Math.PI / 180;
    // performans durumu
    this.quality = 'auto';           // 'auto' | 'high' | 'low'
    this.resScale = 1;               // dinamik çözünürlük çarpanı (0.55–1)
    this.mobile = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;
    this.lodEdges = 20000;                          // 'Hızlı' modda çizilecek kenar sayısı
    this.edgeBudget = this.mobile ? 40000 : 120000; // Otomatik modda hareket halinde kenar bütçesi (ölçüme göre ayarlanır)
    this.edgeTargetMs = 6;                          // kenar çizimine ayrılan GPU süresi hedefi
    this._tq = null; this._qs = []; this.gpuMs = 0;
    this._ema = 16.7; this._slow = 0; this._fast = 0; this._lastT = 0;
    this._lastInput = -1e9; this.dirty = true; this._key = '';
    this.nEdgeVis = 0; this.fps = 0;
    this._tq = gl.getExtension('EXT_disjoint_timer_query_webgl2');   // GPU süresini ölçebiliyorsak kullan
    this.progEdge = this._prog(SH.edgeVS, SH.edgeFS);
    this.progNode = this._prog(SH.nodeVS, SH.nodeFS);
    this.progLine = this._prog(SH.lineVS, SH.lineFS);
    this._input();
    this._resize(); window.addEventListener('resize', () => this._resize());
    this._loop = this._loop.bind(this); requestAnimationFrame(this._loop);
    this.paused = false;
  }

  _prog(vs, fs) {
    const gl = this.gl;
    const mk = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh)); return sh; };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    p.u = {}; const nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < nu; i++) { const n = gl.getActiveUniform(p, i).name; p.u[n] = gl.getUniformLocation(p, n); }
    p.a = {}; const na = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
    for (let i = 0; i < na; i++) { const n = gl.getActiveAttrib(p, i).name; p.a[n] = gl.getAttribLocation(p, n); }
    return p;
  }
  _buf(data, usage) { const gl = this.gl, b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, usage || gl.STATIC_DRAW); return b; }

  setGraph(p1, p5, es, et) {
    const gl = this.gl;
    this.P1 = p1; this.P5 = p5; this.n = p1.length / 3; this.m = es.length;
    // düğümler
    this.vaoNode = gl.createVertexArray(); gl.bindVertexArray(this.vaoNode);
    const att = (prog, name, buf, size, stride = 0, off = 0, div = 0) => {
      const loc = prog.a[name]; if (loc === undefined || loc < 0) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off); gl.vertexAttribDivisor(loc, div);
    };
    this._att = att;
    this.bNodeP1 = this._buf(p1); this.bNodeP5 = this._buf(p5);
    this.nodeCol = new Float32Array(this.n * 3); this.nodeSize = new Float32Array(this.n); this.nodeAlpha = new Float32Array(this.n);
    this.bNodeCol = this._buf(this.nodeCol, gl.DYNAMIC_DRAW); this.bNodeSize = this._buf(this.nodeSize, gl.DYNAMIC_DRAW);
    this.bNodeAlpha = this._buf(this.nodeAlpha, gl.DYNAMIC_DRAW);
    const pn = this.progNode;
    att(pn, 'a_p1', this.bNodeP1, 3); att(pn, 'a_p5', this.bNodeP5, 3); att(pn, 'a_col', this.bNodeCol, 3);
    att(pn, 'a_size', this.bNodeSize, 1); att(pn, 'a_alpha', this.bNodeAlpha, 1);
    this.bIdxDim = gl.createBuffer(); this.bIdxBright = gl.createBuffer(); this.nDim = 0; this.nBright = 0;
    gl.bindVertexArray(null);
    // kenarlar
    const ep1 = new Float32Array(this.m * 6), ep5 = new Float32Array(this.m * 6);
    for (let k = 0; k < this.m; k++) {
      const a = es[k] * 3, b = et[k] * 3, o = k * 6;
      ep1[o] = p1[a]; ep1[o + 1] = p1[a + 1]; ep1[o + 2] = p1[a + 2]; ep1[o + 3] = p1[b]; ep1[o + 4] = p1[b + 1]; ep1[o + 5] = p1[b + 2];
      ep5[o] = p5[a]; ep5[o + 1] = p5[a + 1]; ep5[o + 2] = p5[a + 2]; ep5[o + 3] = p5[b]; ep5[o + 4] = p5[b + 1]; ep5[o + 5] = p5[b + 2];
    }
    this.edgeCol = new Float32Array(this.m * 6);
    this.edgeOrder = null; this.bEdgeIdx = gl.createBuffer();
    this.vaoEdge = gl.createVertexArray(); gl.bindVertexArray(this.vaoEdge);
    const pe = this.progEdge;
    att(pe, 'a_p1', this._buf(ep1), 3); att(pe, 'a_p5', this._buf(ep5), 3);
    this.bEdgeCol = this._buf(this.edgeCol, gl.DYNAMIC_DRAW); att(pe, 'a_col', this.bEdgeCol, 3);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.bEdgeIdx);   // VAO'ya bağlı indeks tamponu
    gl.bindVertexArray(null);
    this._idxScratch = new Uint32Array(this.m * 2);
    // kalın çizgiler
    const corners = new Float32Array([0, -1, 1, -1, 1, 1, 0, -1, 1, 1, 0, 1]);
    this.vaoLine = gl.createVertexArray(); gl.bindVertexArray(this.vaoLine);
    const pl = this.progLine;
    att(pl, 'a_corner', this._buf(corners), 2);
    this.bLine = gl.createBuffer(); const S = 18 * 4;
    att(pl, 'a_a1', this.bLine, 3, S, 0, 1); att(pl, 'a_a5', this.bLine, 3, S, 12, 1);
    att(pl, 'a_b1', this.bLine, 3, S, 24, 1); att(pl, 'a_b5', this.bLine, 3, S, 36, 1);
    att(pl, 'a_col', this.bLine, 4, S, 48, 1); att(pl, 'a_w', this.bLine, 1, S, 64, 1); att(pl, 'a_dash', this.bLine, 1, S, 68, 1);
    gl.bindVertexArray(null);
  }

  uploadNodes() {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bNodeCol); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.nodeCol);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bNodeSize); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.nodeSize);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bNodeAlpha); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.nodeAlpha);
    const dim = [], bright = [];
    for (let i = 0; i < this.n; i++) (this.nodeAlpha[i] < 0.55 ? dim : bright).push(i);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.bIdxDim); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(dim), gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.bIdxBright); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(bright), gl.DYNAMIC_DRAW);
    this.nDim = dim.length; this.nBright = bright.length;
    this.dirty = true;
  }
  /* kenar çizim sırası: en güçlüden zayıfa (hareket halinde yalnız baştaki kısım çizilir) */
  setEdgeOrder(order) { this.edgeOrder = order; }
  uploadEdges() {
    const gl = this.gl, ec = this.edgeCol, idx = this._idxScratch, ord = this.edgeOrder;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bEdgeCol); gl.bufferSubData(gl.ARRAY_BUFFER, 0, ec);
    // yalnızca görünür (siyah olmayan) kenarları indeks tamponuna koy → gizli kenarlar hiç çizilmez
    let c = 0;
    for (let j = 0; j < this.m; j++) {
      const k = ord ? ord[j] : j, o = 6 * k;
      if (ec[o] + ec[o + 1] + ec[o + 2] + ec[o + 3] + ec[o + 4] + ec[o + 5] > 0.004) { idx[c++] = 2 * k; idx[c++] = 2 * k + 1; }
    }
    this.nEdgeVis = c >> 1;
    gl.bindVertexArray(this.vaoEdge);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx.subarray(0, c), gl.DYNAMIC_DRAW);
    gl.bindVertexArray(null);
    this.dirty = true;
  }

  /* lines: [{a, b, col:[r,g,b,a], w, dash}] — a,b düğüm indeksleri */
  setLines(list) {
    const gl = this.gl, S = 18, buf = new Float32Array(list.length * S);
    list.forEach((L, k) => {
      const o = k * S, a = L.a * 3, b = L.b * 3;
      buf.set([this.P1[a], this.P1[a + 1], this.P1[a + 2], this.P5[a], this.P5[a + 1], this.P5[a + 2],
        this.P1[b], this.P1[b + 1], this.P1[b + 2], this.P5[b], this.P5[b + 1], this.P5[b + 2],
        L.col[0], L.col[1], L.col[2], L.col[3], L.w || 2, L.dash ? 1 : 0], o);
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bLine); gl.bufferData(gl.ARRAY_BUFFER, buf, gl.DYNAMIC_DRAW);
    this.lines = list.length; this.dirty = true;
  }

  pos(i, out) {
    const a = i * 3, t = this.mix; out = out || [0, 0, 0];
    out[0] = this.P1[a] + (this.P5[a] - this.P1[a]) * t; out[1] = this.P1[a + 1] + (this.P5[a + 1] - this.P1[a + 1]) * t;
    out[2] = this.P1[a + 2] + (this.P5[a + 2] - this.P1[a + 2]) * t; return out;
  }
  eye() {
    const s = Math.sin(this.phi);
    return [this.target[0] + this.dist * s * Math.cos(this.theta), this.target[1] + this.dist * Math.cos(this.phi), this.target[2] + this.dist * s * Math.sin(this.theta)];
  }
  _matrices() {
    const w = this.cv.width, h = this.cv.height;
    this.view = M4.lookAt(this.eye(), this.target, [0, 1, 0]);
    this.proj = M4.persp(this.fov, w / h, 1, 4000);
    this.proj[8] = -(this.shiftX || 0); this.proj[9] = -(this.shiftY || 0);   // sol paneli telafi etmek için görüntü merkezini sağa kaydır
    this.mvp = M4.mul(this.proj, this.view);
  }
  project(p, r) {
    const m = this.mvp, x = p[0], y = p[1], z = p[2];
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12], cy = m[1] * x + m[5] * y + m[9] * z + m[13], cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cw <= 0.05) return null;
    r = r || this._rect || (this._rect = this.cv.getBoundingClientRect());
    return [(cx / cw * 0.5 + 0.5) * r.width, (1 - (cy / cw * 0.5 + 0.5)) * r.height, cw];
  }
  pxSize(i, w) { return Math.min(56 * this.dpr, Math.max(1.6, this.nodeSize[i] * this._scale / Math.max(w, 0.5))) / this.dpr; }

  pick(mx, my) {
    let best = -1, bd = 1e9; const p = [0, 0, 0], rect = this.cv.getBoundingClientRect();
    for (let i = 0; i < this.n; i++) {
      if (this.nodeAlpha[i] < 0.3) continue;
      const s = this.project(this.pos(i, p), rect); if (!s) continue;
      const r = Math.max(5, this.pxSize(i, s[2]) / 2 + 2), dx = s[0] - mx, dy = s[1] - my, d2 = dx * dx + dy * dy;
      if (d2 < r * r) { const score = s[2] + d2 * 0.02; if (score < bd) { bd = score; best = i; } }
    }
    return best;
  }

  focus(i, dist) {
    const p = this.pos(i), from = this.target.slice(), fd = this.dist, td = dist || Math.min(this.dist, 70);
    this.autoRotate = false; this._fly = { t0: performance.now(), from, to: p, fd, td };
  }
  focusPoint(p, dist) { this.autoRotate = false; this._fly = { t0: performance.now(), from: this.target.slice(), to: p.slice(), fd: this.dist, td: dist || 80 }; }
  /* yumuşak yakınlaştırma (dönüş açık kalır) */
  zoomBy(f) {
    const fd = this._fly ? this._fly.td : this.dist, td = Math.min(900, Math.max(8, fd * f));
    this._fly = { t0: performance.now(), from: this.target.slice(), to: this.target.slice(), fd: this.dist, td };
    this._lastInput = performance.now();
  }
  reset() { this._fly = { t0: performance.now(), from: this.target.slice(), to: [0, 0, 0], fd: this.dist, td: 260 }; }

  _input() {
    const c = this.cv; let down = null, moved = false, btn = 0; const ptrs = new Set();
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('pointercancel', e => { ptrs.delete(e.pointerId); down = null; });
    c.addEventListener('pointerdown', e => { ptrs.add(e.pointerId); if (ptrs.size > 1) { moved = true; } down = [e.clientX, e.clientY]; if (ptrs.size === 1) moved = false; btn = e.button; c.setPointerCapture(e.pointerId); c.classList.add('drag'); this.autoRotate = false; });
    c.addEventListener('pointerup', e => {
      c.classList.remove('drag'); ptrs.delete(e.pointerId);
      if (ptrs.size > 0) { down = null; return; }      // iki parmaklı yakınlaştırma bitiyor: seçim yapma
      if (down && !moved) { const r = c.getBoundingClientRect(); this.onPick && this.onPick(this.pick(e.clientX - r.left, e.clientY - r.top)); }
      down = null;
    });
    c.addEventListener('pointermove', e => {
      const r = c.getBoundingClientRect();
      if (down && ptrs.size > 1) { this._lastInput = performance.now(); return; }   // iki parmak: döndürme yok (pinch aşağıda)
      if (down) {
        const dx = e.clientX - down[0], dy = e.clientY - down[1];
        if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
        if (btn === 2 || e.shiftKey) {
          const k = this.dist * 0.0014, ct = Math.cos(this.theta), st = Math.sin(this.theta);
          this.target[0] += (st * dx) * k; this.target[2] -= (ct * dx) * k; this.target[1] += dy * k;
        } else {
          this.theta += dx * 0.006; this.phi = Math.min(3.05, Math.max(0.09, this.phi - dy * 0.006));
        }
        down = [e.clientX, e.clientY]; this._lastInput = performance.now();
      } else if (this.onHover) {
        if (!this._hv) { this._hv = true; requestAnimationFrame(() => { this._hv = false; this.onHover(this.pick(e.clientX - r.left, e.clientY - r.top), e.clientX - r.left, e.clientY - r.top); }); }
      }
    });
    c.addEventListener('wheel', e => { e.preventDefault(); this.dist = Math.min(900, Math.max(8, this.dist * Math.exp(e.deltaY * 0.0012))); this._lastInput = performance.now(); }, { passive: false });
    let pinch = null;
    c.addEventListener('touchstart', e => { if (e.touches.length === 2) pinch = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); }, { passive: true });
    c.addEventListener('touchmove', e => {
      if (e.touches.length === 2 && pinch) {
        const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        this.dist = Math.min(900, Math.max(8, this.dist * pinch / d)); pinch = d; this._lastInput = performance.now();
      }
    }, { passive: true });
  }

  _resize() {
    const maxDpr = this.quality === 'low' ? 0.75 : Math.min(window.devicePixelRatio || 1, this.mobile ? 1.25 : 1.5);
    this.dpr = Math.max(0.5, maxDpr * (this.quality === 'auto' ? this.resScale : 1));
    const r = this.cv.getBoundingClientRect();
    this.cv.width = Math.max(1, Math.round(r.width * this.dpr)); this.cv.height = Math.max(1, Math.round(r.height * this.dpr));
    this.dirty = true;
  }

  /* Önceki karelerin GPU ölçümlerini oku (beklemeden) ve kenar bütçesini güncelle */
  _pollGpu() {
    const gl = this.gl, tq = this._tq; if (!tq || !this._qs.length) return;
    const disjoint = gl.getParameter(tq.GPU_DISJOINT_EXT);
    while (this._qs.length) {
      const it = this._qs[0];
      if (!gl.getQueryParameter(it.q, gl.QUERY_RESULT_AVAILABLE)) break;
      const ms = gl.getQueryParameter(it.q, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(it.q); this._qs.shift();
      if (disjoint || !(ms > 0)) continue;
      this.gpuMs = ms;
      const want = this.edgeTargetMs / (ms / it.ne);                  // hedef süreye sığan kenar sayısı
      this.edgeBudget = Math.round(Math.min(this.m, Math.max(15000, this.edgeBudget * 0.6 + want * 0.4)));
    }
  }

  _loop(now) {
    requestAnimationFrame(this._loop);
    if (this.paused || this.hold || !this.n) { this._lastT = 0; return; }
    // kare süresi ölçümü → otomatik kalite
    const dt = this._lastT ? now - this._lastT : 16.7; this._lastT = now;
    if (dt < 250 && this._drewLast) {
      this._ema = this._ema * 0.9 + dt * 0.1; this.fps = 1000 / this._ema;
      if (this.quality === 'auto') {
        // GPU zamanlayıcısı yoksa (çoğu telefon) kare süresine göre kenar bütçesini ayarla
        if (!this._tq && this._movingLast) {
          if (this._ema > 21) this.edgeBudget = Math.max(15000, this.edgeBudget * 0.9 | 0);
          else if (this._ema < 17.5) this.edgeBudget = Math.min(this.m, this.edgeBudget * 1.05 | 0);
        }
        // kenar bütçesi en alttayken hâlâ yavaşsa çözünürlüğü düşür
        if (this._ema > 24 && this.edgeBudget <= 16000) { if (++this._slow > 20 && this.resScale > 0.56) { this.resScale = Math.max(0.55, this.resScale * 0.85); this._slow = 0; this._resize(); } }
        else this._slow = 0;
        if (this._ema < 18) { if (++this._fast > 120 && this.resScale < 1) { this.resScale = Math.min(1, this.resScale * 1.1); this._fast = 0; this._resize(); } }
        else this._fast = 0;
      }
    }
    this._rect = this.cv.getBoundingClientRect();
    if (this.cv.width !== Math.round(this._rect.width * this.dpr)) this._resize();
    const pnl = this.leftPanel && this.leftPanel.offsetParent ? this.leftPanel.getBoundingClientRect() : null;
    this.shiftX = (pnl && this._rect.width > 760) ? Math.max(0, pnl.right - this._rect.left) / this._rect.width : 0;
    // mobilde panel alttan açılır: görüntü merkezini yukarı kaydır
    this.shiftY = (pnl && this._rect.width <= 760 && pnl.top > this._rect.top + this._rect.height * 0.3) ? Math.max(0, this._rect.bottom - pnl.top) / this._rect.height : 0;
    if (this.autoRotate) this.theta += 0.0011;
    if (this._fly) {
      const t = Math.min(1, (now - this._fly.t0) / 900), e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      for (let k = 0; k < 3; k++) this.target[k] = this._fly.from[k] + (this._fly.to[k] - this._fly.from[k]) * e;
      this.dist = this._fly.fd + (this._fly.td - this._fly.fd) * e; if (t >= 1) this._fly = null;
    }
    if (this.mixTarget !== this._mixTo) { this._mixTo = this.mixTarget; this._mixFrom = this.mix; this._mixT0 = now; }
    if (this.mix !== this.mixTarget) {
      const t = Math.min(1, (now - this._mixT0) / 1600), e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.mix = this._mixFrom + (this.mixTarget - this._mixFrom) * e; if (t >= 1) this.mix = this.mixTarget;
    }
    const gl = this.gl, w = this.cv.width, h = this.cv.height;
    this._pollGpu();
    const moving = (now - this._lastInput < 220) || !!this._fly || this.mix !== this.mixTarget;
    // hiçbir şey değişmediyse yeniden çizme (pil/GPU tasarrufu)
    const key = [this.theta, this.phi, this.dist, this.target[0], this.target[1], this.target[2], this.mix, this.gain, this.boost, w, h, this.shiftX, this.shiftY, moving].join(',');
    if (!this.dirty && key === this._key) { this._drewLast = false; return; }
    this._key = key; this.dirty = false; this._drewLast = true;
    gl.viewport(0, 0, w, h); gl.clearColor(0.027, 0.043, 0.086, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this._matrices();
    this._scale = h / (2 * Math.tan(this.fov / 2));
    // kenarlar (eklemeli)
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(this.progEdge); gl.bindVertexArray(this.vaoEdge);
    // Kenar sayısı: durağan görüntüde hepsi; dönerken/yakınlaşırken ölçülen GPU süresine göre en güçlü N bağ
    const movingB = moving || this.autoRotate; this._movingLast = movingB;
    let ne = this.nEdgeVis;
    if (this.quality === 'low') ne = Math.min(ne, this.lodEdges);
    else if (this.quality === 'auto' && movingB) ne = Math.min(ne, this.edgeBudget);
    const eb = ne < this.nEdgeVis ? Math.min(2, Math.sqrt(this.nEdgeVis / ne)) : 1;   // az bağ çizilince parlaklığı biraz telafi et
    gl.uniformMatrix4fv(this.progEdge.u.u_mvp, false, this.mvp); gl.uniform1f(this.progEdge.u.u_mix, this.mix);
    gl.uniform1f(this.progEdge.u.u_gain, this.gain * this.boost * eb);
    const timeIt = this._tq && this.quality === 'auto' && movingB && ne > 2000 && this._qs.length < 3;
    let q = null; if (timeIt) { q = gl.createQuery(); gl.beginQuery(this._tq.TIME_ELAPSED_EXT, q); }
    if (ne) gl.drawElements(gl.LINES, ne * 2, gl.UNSIGNED_INT, 0);
    if (q) { gl.endQuery(this._tq.TIME_ELAPSED_EXT); this._qs.push({ q, ne }); }
    // düğümler
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.progNode); gl.bindVertexArray(this.vaoNode);
    const pn = this.progNode;
    gl.uniformMatrix4fv(pn.u.u_mvp, false, this.mvp); gl.uniformMatrix4fv(pn.u.u_view, false, this.view);
    gl.uniform1f(pn.u.u_mix, this.mix); gl.uniform1f(pn.u.u_scale, this._scale); gl.uniform1f(pn.u.u_maxPt, 56 * this.dpr);
    if (this.nDim) { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.bIdxDim); gl.drawElements(gl.POINTS, this.nDim, gl.UNSIGNED_INT, 0); }
    if (this.nBright) { gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.bIdxBright); gl.drawElements(gl.POINTS, this.nBright, gl.UNSIGNED_INT, 0); gl.disable(gl.DEPTH_TEST); }
    // kalın vurgu çizgileri
    if (this.lines) {
      gl.useProgram(this.progLine); gl.bindVertexArray(this.vaoLine);
      const pl = this.progLine;
      gl.uniformMatrix4fv(pl.u.u_mvp, false, this.mvp); gl.uniform1f(pl.u.u_mix, this.mix); gl.uniform2f(pl.u.u_res, w, h);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.lines);
      // düğümleri çizgilerin üstüne tekrar çiz (yalnız parlaklar)
      gl.useProgram(this.progNode); gl.bindVertexArray(this.vaoNode);
      if (this.nBright && this.nBright < 3000) { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.bIdxBright); gl.drawElements(gl.POINTS, this.nBright, gl.UNSIGNED_INT, 0); }
    }
    gl.bindVertexArray(null);
    if (this.afterFrame) this.afterFrame();
  }
}
window.NetViewer = NetViewer;
