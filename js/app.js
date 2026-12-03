/* =========================================================================
   Instacart Ürün Ağı — uygulama mantığı
   Tüm sayılar data/ag.json'dan (gerçek ağdan dışa aktarılan veri) okunur.
   ========================================================================= */
'use strict';

const TR_DEPT = {
  'produce': 'Taze ürünler', 'dairy eggs': 'Süt ve yumurta', 'snacks': 'Atıştırmalık', 'beverages': 'İçecek',
  'frozen': 'Dondurulmuş', 'pantry': 'Kiler', 'bakery': 'Fırın', 'deli': 'Şarküteri', 'canned goods': 'Konserve',
  'dry goods pasta': 'Kuru gıda ve makarna', 'meat seafood': 'Et ve deniz ürünleri', 'breakfast': 'Kahvaltılık',
  'household': 'Ev bakım', 'babies': 'Bebek', 'international': 'Dünya mutfağı', 'personal care': 'Kişisel bakım',
  'alcohol': 'Alkollü içecek', 'missing': 'Eksik (missing)', 'bulk': 'Açık ürün', 'pets': 'Evcil hayvan', 'other': 'Diğer'
};
const DEPT_HEX = {
  'produce': '#4ade80', 'dairy eggs': '#60a5fa', 'snacks': '#f472b6', 'beverages': '#22d3ee', 'frozen': '#a5b4fc',
  'pantry': '#fb923c', 'bakery': '#fbbf24', 'deli': '#c084fc', 'canned goods': '#f87171', 'dry goods pasta': '#fdba74',
  'meat seafood': '#fb7185', 'breakfast': '#facc15', 'household': '#94a3b8', 'babies': '#f9a8d4', 'international': '#2dd4bf',
  'personal care': '#e879f9', 'alcohol': '#a78bfa', 'missing': '#64748b', 'bulk': '#bef264', 'pets': '#fcd34d', 'other': '#475569'
};
const FALLBACK = ['#4ade80', '#60a5fa', '#f472b6', '#22d3ee', '#fbbf24', '#c084fc', '#fb923c', '#f87171', '#2dd4bf', '#a3e635'];

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const nf = (x, d = 0) => Number(x).toLocaleString('tr-TR', { maximumFractionDigits: d, minimumFractionDigits: d });
const pc = (x, d = 1) => '%' + nf(x * 100, d);
const hex2rgb = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const trLower = s => String(s).toLocaleLowerCase('tr-TR');

let D, V, n, m;
const G = {};                       // hazırlanmış diziler
const S = { inter: false, phase: 1, sel: -1, deptOn: new Set(), T: 100, metric: 'pr', p4: { tam: true, ikame: true, hacim: false }, p4n: 60, comm: -1, path: null, labels: [] };

/* ------------------------------------------------------------------ */
/* Sekmeler                                                            */
/* ------------------------------------------------------------------ */
function showTab(id) {
  $$('nav.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === id));
  $$('.page').forEach(p => p.classList.toggle('show', p.id === id));
  const is3d = id === 'p3d';
  $('#p3d').style.display = is3d ? 'block' : 'none';
  $('.search').style.visibility = is3d ? 'visible' : 'hidden';
  if (V) V.paused = !is3d;
  history.replaceState(null, '', '#' + id);
}
function initTabs() {
  $$('nav.tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
  document.addEventListener('click', e => {
    const g = e.target.closest('[data-go]');
    if (g) { showTab('p3d'); setPhase(+g.dataset.go); }
  });
  const h = location.hash.slice(1);
  showTab(h && $('#' + h) && h.startsWith('p') ? h : 'p3d');
  initQR();
}
/* QR kodu: ortada büyük gösterilir, arka plan bulanıklaşır.
   Açıkken 3D çizim durdurulur; böylece bulanıklık her karede yeniden hesaplanmaz (kasma olmaz). */
function initQR() {
  const m = $('#qrModal');
  const open = () => { m.classList.add('show'); m.setAttribute('aria-hidden', 'false'); if (V) V.hold = true; $('#qrClose').focus(); };
  const close = () => { m.classList.remove('show'); m.setAttribute('aria-hidden', 'true'); if (V) { V.hold = false; V.dirty = true; } };
  $('#qrBtn').onclick = open; $('#qrClose').onclick = close;
  m.addEventListener('click', e => { if (e.target === m) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && m.classList.contains('show')) { e.stopImmediatePropagation(); close(); } }, true);
}

/* ------------------------------------------------------------------ */
/* Veri hazırlığı                                                      */
/* ------------------------------------------------------------------ */
/* Sıkıştırılmış kenar biçimi (format 2) → s, t, w, lift.
   s sıralı olduğu için yalnız her düğümün kenar sayısı (sn), t ise aynı s içinde farkla (td) saklanır;
   lift = w·N / (s_i·s_j) formülüyle birebir yeniden hesaplanır (2 basamağa yuvarlanmış, orijinalle aynı). */
function unpackEdges(D) {
  const E = D.edges; if (!E.sn) return;
  const m = E.w.length, s = new Array(m), t = new Array(m), lift = new Array(m), sales = D.nodes.sales, NS = D.meta.siparis;
  let k = 0;
  for (let i = 0; i < E.sn.length; i++) for (let j = 0; j < E.sn[i]; j++, k++) {
    s[k] = i; t[k] = j === 0 ? i + E.td[k] : t[k - 1] + E.td[k];
    lift[k] = Math.round(E.w[k] * NS / (sales[i] * sales[t[k]]) * 100) / 100;
  }
  D.edges = { s, t, w: E.w, lift };
}
function prepare() {
  const N = D.nodes, E = D.edges;
  n = N.id.length; m = E.s.length;
  G.P1 = Float32Array.from(N.p1); G.P5 = Float32Array.from(N.p5);
  G.es = Int32Array.from(E.s); G.et = Int32Array.from(E.t); G.w = Float64Array.from(E.w); G.lift = Float64Array.from(E.lift);
  G.dept = Int32Array.from(N.dept); G.comm = Int32Array.from(N.comm); G.sales = Float64Array.from(N.sales);
  G.maxSales = Math.max(...N.sales);
  G.sizeK = Math.min(1, Math.max(0.45, Math.sqrt(2500 / n)));     // kalabalık ağlarda düğümleri küçült
  G.gain0 = Math.min(1, Math.max(0.05, 15000 / m));                 // çok kenarlı ağlarda parlaklığı düşür
  G.lnMin = Math.log(Math.max(1, D.meta.esik || 100)); G.lnMax = Math.log(D.meta.w_max);
  G.I = new Float32Array(m);
  for (let k = 0; k < m; k++) { const t = (Math.log(G.w[k]) - G.lnMin) / (G.lnMax - G.lnMin); G.I[k] = 0.02 + 0.55 * Math.pow(Math.max(0, t), 1.25); }
  // komşuluk (CSR)
  const cnt = new Int32Array(n + 1);
  for (let k = 0; k < m; k++) { cnt[G.es[k] + 1]++; cnt[G.et[k] + 1]++; }
  for (let i = 0; i < n; i++) cnt[i + 1] += cnt[i];
  G.off = cnt; G.nb = new Int32Array(2 * m); G.eid = new Int32Array(2 * m);
  const fill = cnt.slice(0, n);
  for (let k = 0; k < m; k++) {
    const a = G.es[k], b = G.et[k];
    G.nb[fill[a]] = b; G.eid[fill[a]++] = k; G.nb[fill[b]] = a; G.eid[fill[b]++] = k;
  }
  // renkler
  G.deptRGB = D.depts.map((d, i) => hex2rgb(DEPT_HEX[d] || FALLBACK[i % FALLBACK.length]));
  const K = D.topluluklar.length;
  G.commRGB = Array.from({ length: K }, (_, k) => hsl2rgb((k * 137.508) % 360, k < 12 ? 0.78 : 0.55, k < 12 ? 0.62 : 0.55));
  // sıralamalar
  const rank = arr => { const o = Array.from({ length: n }, (_, i) => i).sort((a, b) => arr[b] - arr[a]); const r = new Int32Array(n); o.forEach((i, k) => r[i] = k + 1); return [o, r]; };
  [G.bySales, G.rSales] = rank(N.sales); [G.byPr, G.rPr] = rank(N.pr); [G.byBtw, G.rBtw] = rank(N.btw);
  G.lname = N.name.map(trLower);
  // topluluk merkezleri (evre 5 konumunda)
  G.commC = Array.from({ length: K }, () => [0, 0, 0, 0]);
  for (let i = 0; i < n; i++) { const c = G.commC[G.comm[i]]; c[0] += G.P5[3 * i]; c[1] += G.P5[3 * i + 1]; c[2] += G.P5[3 * i + 2]; c[3]++; }
  G.commC.forEach(c => { c[0] /= c[3]; c[1] /= c[3]; c[2] /= c[3]; });
  buildCommLabels();
}
function hsl2rgb(h, s, l) {
  const a = s * Math.min(l, 1 - l), f = k => { const x = (k + h / 30) % 12; return l - a * Math.max(-1, Math.min(x - 3, 9 - x, 1)); };
  return [f(0), f(8), f(4)];
}
const rgbCss = c => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;
const deptName = d => TR_DEPT[D.depts[d]] || D.depts[d];
const aisleName = a => { const s = D.aisles[a] || ''; return s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1); };
const commName = k => `Topluluk ${k + 1} · ${G.commLabel ? G.commLabel[k] : aisleName(D.topluluklar[k].aisle)}`;
// Topluluğu en çok "temsil eden" reyon: toplulukta, genel ağdaki payına göre en fazla fazlalığı olan reyon.
// (Yoğurt reyonu çok büyük olduğu için "en sık reyon" birçok topluluğa aynı adı veriyordu.)
function buildCommLabels() {
  const K = D.topluluklar.length, A = D.aisles.length, N = D.nodes;
  const glob = new Float64Array(A); N.aisle.forEach(a => glob[a]++);
  const cnt = Array.from({ length: K }, () => new Float64Array(A));
  for (let i = 0; i < n; i++) cnt[G.comm[i]][N.aisle[i]]++;
  // organik oranı: büyük karışık topluluklar asıl olarak "organik sepet" / "konvansiyonel sepet" diye ayrışıyor
  const isOrg = N.name.map(s => /organic/i.test(s));
  const orgAll = isOrg.filter(Boolean).length / n, orgC = new Float64Array(K);
  for (let i = 0; i < n; i++) if (isOrg[i]) orgC[G.comm[i]]++;
  G.commOrg = Array.from(orgC, (c, k) => c / D.topluluklar[k].boyut); G.orgAll = orgAll;
  G.commLabel = cnt.map((c, k) => {
    const size = D.topluluklar[k].boyut, sc = [];
    for (let a = 0; a < A; a++) if (c[a] >= Math.max(2, 0.04 * size) || (size < 8 && c[a] > 0))
      sc.push([a, c[a] / size - glob[a] / n]);
    sc.sort((x, y) => y[1] - x[1]);
    const good = sc.filter(x => x[1] > 0.03);
    const parts = [];
    if (size >= 100 && G.commOrg[k] >= 1.4 * orgAll) parts.push('Organik ağırlıklı');
    else if (size >= 300 && G.commOrg[k] <= 0.4 * orgAll) parts.push('Konvansiyonel (organik dışı)');
    if (good.length) parts.push(good.slice(0, parts.length ? 1 : 2).map(x => aisleName(x[0])).join(' + '));
    else if (!parts.length) parts.push('Karışık sepet');
    return parts.join(' · ');
  });
}
const nodeSizeBase = i => (0.9 + 3.4 * Math.sqrt(G.sales[i] / G.maxSales)) * G.sizeK;

/* ------------------------------------------------------------------ */
/* Görsel durum hesaplama                                              */
/* ------------------------------------------------------------------ */
function giantMask(T) {
  const par = new Int32Array(n); for (let i = 0; i < n; i++) par[i] = i;
  const f = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  let ek = 0;
  for (let k = 0; k < m; k++) if (G.w[k] >= T) { ek++; const a = f(G.es[k]), b = f(G.et[k]); if (a !== b) par[a] = b; }
  const size = new Int32Array(n); for (let i = 0; i < n; i++) size[f(i)]++;
  let best = 0; for (let i = 1; i < n; i++) if (size[i] > size[best]) best = i;
  const mask = new Uint8Array(n); let comps = 0;
  for (let i = 0; i < n; i++) { if (f(i) === best) mask[i] = 1; if (par[i] === i) comps++; }
  return { mask, giant: size[best], edges: ek, comps };
}

function render() {
  if (!V) return;
  const nc = V.nodeCol, ns = V.nodeSize, na = V.nodeAlpha, ec = V.edgeCol, ph = S.phase;
  const lines = []; S.labels = [];
  let g2 = null;
  if (ph === 2) { g2 = giantMask(S.T); S.g2 = g2; }
  const metric = ph === 3 ? (S.metric === 'pr' ? D.nodes.pr : S.metric === 'btw' ? D.nodes.btw : D.nodes.sales) : null;
  const mMax = metric ? Math.max(...metric) : 1;
  // ---- düğümler
  const inv4 = new Uint8Array(n);
  if (ph === 4) {
    if (S.p4.tam) D.tamamlayici.slice(0, S.p4n).forEach(k => { inv4[G.es[k]] = 1; inv4[G.et[k]] = 1; });
    if (S.p4.hacim) D.hacim.forEach(k => { inv4[G.es[k]] = 1; inv4[G.et[k]] = 1; });
    if (S.p4.ikame) D.ikame.slice(0, S.p4n).forEach(r => { inv4[r[0]] = 1; inv4[r[1]] = 1; });
  }
  for (let i = 0; i < n; i++) {
    let c = G.deptRGB[G.dept[i]], s = nodeSizeBase(i), a = 1;
    if (ph === 1 && S.deptOn.size && !S.deptOn.has(G.dept[i])) { c = [0.3, 0.34, 0.42]; a = 0.1; }   // seçili olmayan departman söner
    if (ph === 2 && !g2.mask[i]) { c = [0.32, 0.36, 0.45]; a = 0.14; s *= 0.7; }
    if (ph === 3) s = (0.4 + 6.5 * Math.pow(metric[i] / mMax, 0.8)) * G.sizeK;
    if (ph === 4 && !inv4[i]) { c = c.map(x => x * 0.55); a = 0.22; }
    if (ph === 5) { c = G.commRGB[G.comm[i]]; if (S.comm >= 0 && G.comm[i] !== S.comm) { a = 0.07; c = [0.3, 0.34, 0.42]; } }
    nc[3 * i] = c[0]; nc[3 * i + 1] = c[1]; nc[3 * i + 2] = c[2]; ns[i] = s; na[i] = a;
  }
  // ---- kenarlar
  let vis = 0;
  for (let k = 0; k < m; k++) {
    const a = G.es[k], b = G.et[k], I = G.I[k], o = 6 * k;
    let r, g, bl, r2, g2c, b2;
    const ca = G.deptRGB[G.dept[a]], cb = G.deptRGB[G.dept[b]];
    r = ca[0] * I; g = ca[1] * I; bl = ca[2] * I; r2 = cb[0] * I; g2c = cb[1] * I; b2 = cb[2] * I;
    if (ph === 1 && S.deptOn.size && !(S.deptOn.has(G.dept[a]) && S.deptOn.has(G.dept[b]))) { r = g = bl = r2 = g2c = b2 = 0; }
    else if (ph === 2) {
      if (G.w[k] < S.T) { r = g = bl = r2 = g2c = b2 = 0; }
      else { const J = Math.min(1, I * 1.6); r = r2 = 0.35 * J; g = g2c = 0.62 * J; bl = b2 = 0.95 * J; }
    } else if (ph === 3) {
      if (G.dept[a] !== G.dept[b]) { r = r2 = 0.75 * I; g = g2c = 0.46 * I; bl = b2 = 0.14 * I; }
      else { r = r2 = 0.16 * I; g = g2c = 0.26 * I; bl = b2 = 0.5 * I; }
    } else if (ph === 4) { const J = I * 0.22; r = r2 = 0.35 * J; g = g2c = 0.45 * J; bl = b2 = 0.7 * J; }
    else if (ph === 5) {
      const same = G.comm[a] === G.comm[b];
      const hidden = S.comm >= 0 && (G.comm[a] !== S.comm || G.comm[b] !== S.comm);
      if (hidden) { r = g = bl = r2 = g2c = b2 = 0; }
      else if (same) { const c = G.commRGB[G.comm[a]]; r = r2 = c[0] * I * 1.1; g = g2c = c[1] * I * 1.1; bl = b2 = c[2] * I * 1.1; }
      else if (S.inter) { const J = I * 0.35; r = r2 = 0.5 * J; g = g2c = 0.55 * J; bl = b2 = 0.7 * J; }
      else { r = g = bl = r2 = g2c = b2 = 0; }
    }
    ec[o] = r; ec[o + 1] = g; ec[o + 2] = bl; ec[o + 3] = r2; ec[o + 4] = g2c; ec[o + 5] = b2;
    if (r + g + bl > 0) vis++;
  }
  V.boost = Math.min(10, Math.max(1, Math.sqrt(m / Math.max(1, vis))));   // az kenar görünürken parlaklığı artır
  // ---- evreye özel vurgular
  if (ph === 2 && S.path) {
    S.path.nodes.forEach((i, j) => { if (j < S.path.nodes.length - 1) lines.push({ a: i, b: S.path.nodes[j + 1], col: [1, 0.84, 0.25, 0.95], w: 4 }); });
    S.path.nodes.forEach(i => { na[i] = 1; ns[i] = Math.max(ns[i], 2.6); nc[3 * i] = 1; nc[3 * i + 1] = 0.84; nc[3 * i + 2] = 0.25; S.labels.push({ i, t: D.nodes.name[i] }); });
  }
  if (ph === 3) G['by' + (S.metric === 'pr' ? 'Pr' : S.metric === 'btw' ? 'Btw' : 'Sales')].slice(0, 10).forEach(i => S.labels.push({ i, t: D.nodes.name[i] }));
  if (ph === 4) {
    const lr = D.tamamlayici.map(k => G.lift[k]), lm = Math.max(...lr, 1);
    if (S.p4.hacim) D.hacim.forEach((k, j) => lines.push({ a: G.es[k], b: G.et[k], col: [0.42, 0.68, 1, 0.75], w: 1.4 + 4 * Math.sqrt(G.w[k] / D.meta.w_max) }));
    if (S.p4.tam) D.tamamlayici.slice(0, S.p4n).forEach((k, j) => lines.push({ a: G.es[k], b: G.et[k], col: [0.3, 0.95, 0.6, 0.85], w: 1.3 + 2.6 * Math.sqrt(G.lift[k] / lm) }));
    if (S.p4.ikame) D.ikame.slice(0, S.p4n).forEach(r => lines.push({ a: r[0], b: r[1], col: [0.98, 0.42, 0.86, 0.85], w: 1.8, dash: true }));
    if (S.p4.tam) D.tamamlayici.slice(0, 3).forEach(k => { S.labels.push({ i: G.es[k], t: D.nodes.name[G.es[k]] }); S.labels.push({ i: G.et[k], t: D.nodes.name[G.et[k]] }); });
    if (S.p4.ikame) D.ikame.slice(0, 2).forEach(r => { S.labels.push({ i: r[0], t: D.nodes.name[r[0]] }); S.labels.push({ i: r[1], t: D.nodes.name[r[1]] }); });
  }
  if (ph === 5) {
    // yalnızca anlamlı büyüklükteki toplulukları etiketle (küçükler merkezde üst üste biniyordu)
    const lim = S.comm >= 0 ? [S.comm] : D.topluluklar.map((_, k) => k).filter(k => D.topluluklar[k].boyut >= 25).slice(0, 8);
    lim.forEach(k => S.labels.push({ c: k, t: commName(k), big: true }));
  }
  // ---- seçili düğüm
  if (S.sel >= 0) {
    const i = S.sel, nbset = new Set([i]), es = [];
    for (let p = G.off[i]; p < G.off[i + 1]; p++) { nbset.add(G.nb[p]); es.push(G.eid[p]); }
    for (let j = 0; j < n; j++) if (!nbset.has(j)) na[j] = Math.min(na[j], 0.12); else na[j] = Math.max(na[j], 0.9);
    es.sort((x, y) => G.w[y] - G.w[x]);
    es.slice(0, 60).forEach((k, j) => lines.push({ a: G.es[k], b: G.et[k], col: [0.92, 0.96, 1, 0.25 + 0.6 * G.I[k] / 0.57], w: 1 + 3 * G.I[k] / 0.57 }));
    ns[i] *= 1.5; na[i] = 1;
    S.labels = S.labels.filter(l => l.c === undefined || l.c === G.comm[i]);
    S.labels.push({ i, t: D.nodes.name[i], big: true });
    es.slice(0, 5).forEach(k => { const o = G.es[k] === i ? G.et[k] : G.es[k]; S.labels.push({ i: o, t: `${D.nodes.name[o]} · ${nf(G.w[k])}` }); });
  }
  V.mixTarget = ph === 5 ? 1 : 0;
  V.uploadNodes(); V.uploadEdges(); V.setLines(lines);
  syncLabels();
}
let rq = 0; const renderSoon = () => { if (!rq) rq = requestAnimationFrame(() => { rq = 0; render(); }); };

/* ------------------------------------------------------------------ */
/* Etiketler ve ipucu                                                   */
/* ------------------------------------------------------------------ */
function syncLabels() {
  const box = $('#labels'); box.innerHTML = '';
  S.labels.forEach(l => { const d = document.createElement('div'); d.className = 'lbl' + (l.big ? ' big' : ''); d.textContent = l.t; box.appendChild(d); l.el = d; });
}
function placeLabels() {
  const p = [0, 0, 0];
  S.labels.forEach(l => {
    let q;
    if (l.c !== undefined) { const c = G.commC[l.c]; q = [c[0] * V.mix, c[1] * V.mix, c[2] * V.mix]; }
    else q = V.pos(l.i, p);
    const s = V.project(q);
    if (!s || (l.c !== undefined && V.mix < 0.6)) { l.el.style.display = 'none'; return; }
    l.el.style.display = 'block'; l.el.style.left = s[0] + 'px'; l.el.style.top = s[1] + 'px';
  });
}
function onHover(i, x, y) {
  const t = $('#tip');
  if (i < 0) { t.style.display = 'none'; return; }
  t.innerHTML = `<b>${esc(D.nodes.name[i])}</b><br><span class="mini">${esc(deptName(G.dept[i]))} · ${nf(G.sales[i])} sipariş</span>`;
  t.style.display = 'block'; t.style.left = (x + 14) + 'px'; t.style.top = (y + 12) + 'px';
}

/* ------------------------------------------------------------------ */
/* Düğüm paneli                                                         */
/* ------------------------------------------------------------------ */
function select(i, fly) {
  S.sel = i;
  const P = $('#nodePanel');
  if (i < 0) { P.style.display = 'none'; renderSoon(); return; }
  const N = D.nodes, nbs = [];
  for (let p = G.off[i]; p < G.off[i + 1]; p++) nbs.push([G.nb[p], G.eid[p]]);
  const sortBy = P.dataset.sort || 'w';
  nbs.sort((a, b) => sortBy === 'w' ? G.w[b[1]] - G.w[a[1]] : G.lift[b[1]] - G.lift[a[1]]);
  const comp = N.comp[i] === 0 ? 'Dev bileşen' : `Küçük bileşen ${N.comp[i]}`;
  P.innerHTML = `
    <button class="close" title="Kapat">×</button>
    <div class="kicker">Ürün</div>
    <h2 style="margin-right:20px">${esc(N.name[i])}</h2>
    <span class="chip"><span class="dot" style="background:${rgbCss(G.deptRGB[G.dept[i]])}"></span>${esc(deptName(G.dept[i]))}</span>
    <span class="chip">${esc(aisleName(N.aisle[i]))}</span>
    <span class="chip"><span class="dot" style="background:${rgbCss(G.commRGB[G.comm[i]])}"></span>Topluluk ${G.comm[i] + 1}</span>
    <table class="kv">
      <tr><td>Satış (geçtiği sipariş sayısı)</td><td>${nf(N.sales[i])} <span class="mini">#${nf(G.rSales[i])}</span></td></tr>
      <tr><td>Yeniden sipariş oranı</td><td>${pc(N.reorder[i])}</td></tr>
      <tr><td>Ortalama sepete eklenme sırası</td><td>${nf(N.cart[i], 1)}</td></tr>
      <tr><td>Derece (güçlü bağ sayısı)</td><td>${nf(N.deg[i])}</td></tr>
      <tr><td>Ağırlıklı derece (Σ w)</td><td>${nf(N.str[i])}</td></tr>
      <tr><td>PageRank sırası</td><td>#${nf(G.rPr[i])}</td></tr>
      <tr><td>Arasındalık sırası</td><td>#${nf(G.rBtw[i])}</td></tr>
      <tr><td>Departman dışı bağ oranı</td><td>${pc(N.ext[i])}</td></tr>
      <tr><td>Bileşen</td><td>${comp}</td></tr>
    </table>
    <h3>En güçlü bağları <span class="mini">(${nf(nbs.length)} komşu)</span></h3>
    <div class="seg"><button data-s="w" class="${sortBy === 'w' ? 'on' : ''}">Birlikte satış (w)</button><button data-s="lift" class="${sortBy === 'lift' ? 'on' : ''}">lift</button></div>
    <div class="list">${nbs.slice(0, 15).map(([j, k]) => `<div class="row" data-n="${j}"><span class="n">${esc(N.name[j])}</span><span class="v">w ${nf(G.w[k])} · ${nf(G.lift[k], 2)}</span></div>`).join('')}</div>
    <p class="mini">w = iki ürünün birlikte satıldığı sipariş sayısı · lift &gt; 1: tesadüften sık birlikte alınıyor.</p>`;
  P.style.display = 'block';
  $('.close', P).onclick = () => select(-1);
  $$('.seg button', P).forEach(b => b.onclick = () => { P.dataset.sort = b.dataset.s; select(i); });
  $$('.row', P).forEach(r => r.onclick = () => select(+r.dataset.n, true));
  if (fly) V.focus(i);
  renderSoon();
}

/* ------------------------------------------------------------------ */
/* Yol bulucu (Dijkstra, mesafe = 1/w)                                 */
/* ------------------------------------------------------------------ */
function shortestPath(src, dst, T) {
  const dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  const heap = [[0, src]]; dist[src] = 0;
  const push = x => { heap.push(x); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let s = i; if (l < heap.length && heap[l][0] < heap[s][0]) s = l; if (r < heap.length && heap[r][0] < heap[s][0]) s = r; if (s === i) break; [heap[s], heap[i]] = [heap[i], heap[s]]; i = s; } } return top; };
  while (heap.length) {
    const [d, u] = pop(); if (done[u]) continue; done[u] = 1; if (u === dst) break;
    for (let p = G.off[u]; p < G.off[u + 1]; p++) {
      const k = G.eid[p]; if (G.w[k] < T) continue;
      const v = G.nb[p], nd = d + 1 / G.w[k];
      if (nd < dist[v]) { dist[v] = nd; prev[v] = u; push([nd, v]); }
    }
  }
  if (!isFinite(dist[dst])) return null;
  const nodes = []; for (let u = dst; u >= 0; u = prev[u]) nodes.unshift(u);
  return { nodes, d: dist[dst] };
}
function edgeBetween(a, b) { for (let p = G.off[a]; p < G.off[a + 1]; p++) if (G.nb[p] === b) return G.eid[p]; return -1; }

/* ------------------------------------------------------------------ */
/* Ürün arama kutusu                                                    */
/* ------------------------------------------------------------------ */
function attachSearch(input, onChoose) {
  const box = document.createElement('div'); box.className = 'sugg'; input.parentNode.appendChild(box);
  let items = [], on = 0;
  const draw = () => { box.innerHTML = items.map((i, k) => `<div class="${k === on ? 'on' : ''}" data-i="${i}">${esc(D.nodes.name[i])}<small>${esc(deptName(G.dept[i]))}</small></div>`).join(''); box.style.display = items.length ? 'block' : 'none'; };
  input.addEventListener('input', () => {
    const q = trLower(input.value.trim()); on = 0;
    if (q.length < 2) { items = []; draw(); return; }
    items = []; for (const i of G.bySales) { if (G.lname[i].includes(q)) { items.push(i); if (items.length >= 8) break; } }
    draw();
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { on = Math.min(items.length - 1, on + 1); draw(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { on = Math.max(0, on - 1); draw(); e.preventDefault(); }
    if (e.key === 'Enter' && items.length) { choose(items[on]); }
    if (e.key === 'Escape') { items = []; draw(); }
  });
  const choose = i => { input.value = D.nodes.name[i]; input.dataset.i = i; items = []; draw(); onChoose(i); };
  box.addEventListener('mousedown', e => { const d = e.target.closest('[data-i]'); if (d) { e.preventDefault(); choose(+d.dataset.i); } });
  input.addEventListener('blur', () => setTimeout(() => { items = []; draw(); }, 150));
}

/* ------------------------------------------------------------------ */
/* Evreler                                                              */
/* ------------------------------------------------------------------ */
const PHASES = [
  { k: 1, who: 'Emiralp', t: 'Ağın kurulması', s: 'Veri ve ağ' },
  { k: 2, who: 'Ayşe', t: 'Omurga ve yollar', s: 'Eşik, çap' },
  { k: 3, who: 'Nuray', t: 'Merkezler ve köprüler', s: 'Merkezilik' },
  { k: 4, who: 'Meltem', t: 'Tamamlayıcı ve ikame', s: 'Benzerlik' },
  { k: 5, who: 'Talha', t: 'Sepet aileleri', s: 'Topluluk' }
];
function stat(v, l) { return `<div class="stat"><b>${v}</b><span>${l}</span></div>`; }
function rowList(arr, fmtv) { return `<div class="list">${arr.map(i => `<div class="row" data-n="${i}"><span class="n">${esc(D.nodes.name[i])}</span><span class="v">${fmtv(i)}</span></div>`).join('')}</div>`; }

function setPhase(k) {
  if (V && k === 5 && S.phase !== 5) V.focusPoint([0, 0, 0], 330);
  else if (V && k !== 5 && S.phase === 5) V.reset();
  S.phase = k; S.path = null; S.pathAB = null; S.comm = -1;
  $$('.steps button').forEach(b => b.classList.toggle('active', +b.dataset.k === k));
  const ph = PHASES[k - 1], M = D.meta, box = $('#phaseBody');
  let h = `<div class="who"><span class="av">${ph.who[0]}</span>${ph.who}</div><h2>${ph.t}</h2>`;
  if (k === 1) {
    h += `<p>${nf(M.siparis)} siparişteki her ürün çifti sayıldı. En az ${nf(M.esik)} siparişte birlikte satılan ve lift &gt; 1 olan çiftler ağa bağ olarak eklendi.</p>
      <p class="mini">Başlangıç: en çok satan <b>10.000</b> ürün. Bu eşiği geçen en az bir bağı olan <b>${nf(n)}</b> ürün ağda kaldı; kalan ${nf(10000 - n)} ürünün hiçbir ürünle bu kadar güçlü birlikte satışı yok, yalnız (bağsız) kalacakları için ağa alınmadı.</p>
      <div class="change"><b>Ağda ne görüyorsunuz?</b> Düğüm = ürün, rengi departmanı, büyüklüğü toplam satışı gösterir. Kenar parlaklığı iki ürünün birlikte satıldığı sipariş sayısıdır (w).</div>
      <div class="stats">${stat(nf(M.dugum), 'ürün (düğüm)')}${stat(nf(M.kenar), 'bağ (kenar)')}${stat(nf(M.ort_derece, 1), 'ortalama derece')}${stat(nf(M.yogunluk, 4), 'yoğunluk')}${stat(pc(M.dev_bilesen / M.dugum), 'dev bileşen')}${stat(nf(M.lift_ort, 2), 'ortalama lift')}</div>
      <h3>En çok satan ürünler</h3>${rowList(G.bySales.slice(0, 8), i => nf(G.sales[i]))}
      <p class="mini">Alttaki departman listesinden bir ya da birkaç departman seçin: yalnız seçtikleriniz ve aralarındaki bağlar ağda parlak kalır, diğerleri söner.</p>`;
  } else if (k === 2) {
    const tmax = Math.max(...D.esik_tablosu.map(r => r.t));
    h += `<p>Eşik yükseldikçe zayıf bağlar silinir. Ağın hangi ağırlıkta parçalandığı, alışverişin çekirdeğini (omurgasını) gösterir.</p>
      <div class="change"><b>Fiziksel değişiklik:</b> Eşiğin altındaki kenarlar kaybolur, dev bileşenden kopan ürünler sönükleşir.</div>
      <div class="field"><label>Birlikte satılma eşiği: <b id="tVal">${nf(S.T)}</b> sipariş</label>
      <input type="range" id="tSlider" min="0" max="1000" value="0"></div>
      <div class="stats" id="tStats"></div>
      <div id="tChart"></div>
      <h3>Yol bulucu</h3>
      <p class="mini">İki ürün arasındaki en güçlü birlikte satış yolu (mesafe = 1/w, yalnız eşiği geçen kenarlar).</p>
      <div class="field search" style="width:auto"><input id="pa" placeholder="Başlangıç ürünü..."></div>
      <div class="field search" style="width:auto"><input id="pb" placeholder="Hedef ürün..."></div>
      <button class="btn primary" id="pGo">Yolu bul</button> <button class="btn" id="pClr">Temizle</button>
      <div id="pOut" style="margin-top:8px"></div>`;
    S._tmax = tmax;
  } else if (k === 3) {
    const kop = D.kopru.slice(0, 8);
    const med = [...G.sales].sort((a, b) => a - b)[n >> 1];
    const gizli = G.byBtw.slice(0, 200).filter(i => G.sales[i] < med).slice(0, 6);
    h += `<p>Hangi ürünler satışı sürüklüyor, hangileri departmanlar arasında köprü kuruyor?</p>
      <div class="change"><b>Fiziksel değişiklik:</b> Düğüm büyüklüğü seçilen merkezilik ölçüsüne göre yeniden hesaplanır. Departmanlar arası bağlar turuncu, departman içi bağlar mavi.</div>
      <div class="seg" id="mSeg"><button data-m="pr">PageRank</button><button data-m="btw">Arasındalık</button><button data-m="sales">Satış</button></div>
      <h3 id="mTitle"></h3><div id="mList"></div>
      <h3>Köprü ürünler <span class="mini">(arasındalık yüksek, bağlarının yarısından fazlası başka departmana)</span></h3>
      ${rowList(kop, i => pc(D.nodes.ext[i], 0) + ' dış')}
      <h3>Gizli fırsatlar <span class="mini">(az satan ama köprü olan)</span></h3>
      ${gizli.length ? rowList(gizli, i => '#' + nf(G.rBtw[i]) + ' köprü') : '<p class="mini">Bu ölçüte uyan ürün yok.</p>'}`;
  } else if (k === 4) {
    const same = D.ikame.length ? D.ikame.reduce((s, r) => s + r[3], 0) / D.ikame.length : 0;
    h += `<p>Tamamlayıcı ürünler birlikte alınır (makarna ve sos). İkame ürünler birbirinin yerine geçer (iki marka süt): ortak komşuları çoktur ama aralarında doğrudan güçlü bağ yoktur.</p>
      <div class="change"><b>Fiziksel değişiklik:</b> Ağ söner, yalnızca tamamlayıcı (yeşil) ve ikame (pembe, kesikli) ilişkiler öne çıkar. İkame çizgileri ağda olmayan, benzerlikten türetilen yeni bağlardır.</div>
      <label class="chk"><input type="checkbox" id="c4t" ${S.p4.tam ? 'checked' : ''}><span class="swatch" style="background:#4cf299"></span>Tamamlayıcı · en yüksek lift (w ≥ 200), ${D.tamamlayici.length} çift</label>
      <label class="chk"><input type="checkbox" id="c4i" ${S.p4.ikame ? 'checked' : ''}><span class="swatch" style="background:repeating-linear-gradient(90deg,#fa6bdb 0 5px,transparent 5px 8px)"></span>İkame adayı · Jaccard, ${D.ikame.length} çift</label>
      <label class="chk"><input type="checkbox" id="c4h" ${S.p4.hacim ? 'checked' : ''}><span class="swatch" style="background:#6badff"></span>Hacim · en çok birlikte satılan ${D.hacim.length} çift</label>
      <div class="field"><label>Gösterilen çift sayısı (her tür için): <b id="nVal">${S.p4n}</b></label><input type="range" id="nSlider" min="10" max="${Math.max(D.ikame.length, D.tamamlayici.length)}" value="${S.p4n}"></div>
      <div class="stats">${stat(pc(same, 0), 'ikame adaylarının aynı reyonda olma oranı')}${stat(nf(D.tamamlayici.length ? G.lift[D.tamamlayici[0]] : 0, 0), 'en yüksek lift')}</div>
      <h3>En güçlü tamamlayıcılar</h3>
      <div class="list">${D.tamamlayici.slice(0, 8).map(k2 => `<div class="row" data-n="${G.es[k2]}"><span class="n">${esc(D.nodes.name[G.es[k2]])} + ${esc(D.nodes.name[G.et[k2]])}</span><span class="v">lift ${nf(G.lift[k2], 0)}</span></div>`).join('')}</div>
      <h3>En güçlü ikame adayları</h3>
      <div class="list">${D.ikame.slice(0, 8).map(r => `<div class="row" data-n="${r[0]}"><span class="n">${esc(D.nodes.name[r[0]])} / ${esc(D.nodes.name[r[1]])}</span><span class="v">J ${nf(r[2], 2)}${r[3] ? ' · aynı reyon' : ''}</span></div>`).join('')}</div>`;
  } else if (k === 5) {
    h += `<p>Müşteriler mağaza kataloğunu mu takip ediyor, yoksa kendi "sepet ailelerini" mi oluşturuyor?</p>
      <div class="change"><b>Fiziksel değişiklik:</b> Ürünler Louvain topluluklarına göre kümelere taşınır ve topluluk renginde boyanır.</div>
      <div class="stats">${stat(nf(M.topluluk), 'topluluk')}${stat(nf(M.modularite, 3), 'modülerlik')}${stat(nf(M.kumelenme, 3), 'ort. kümelenme katsayısı')}${stat(nf(D.topluluklar[0].boyut), 'en büyük topluluk')}</div>
      <label class="chk"><input type="checkbox" id="c5i" ${S.inter ? 'checked' : ''}> Topluluklar arası bağları göster</label>
      <h3>Topluluklar <span class="mini">(tıkla: ayır ve incele)</span></h3>
      <div class="list" id="cList">${D.topluluklar.slice(0, 18).map((c, k2) => `<div class="row" data-c="${k2}"><span class="n"><span class="dot" style="background:${rgbCss(G.commRGB[k2])}"></span> ${esc(commName(k2))}</span><span class="v">${nf(c.boyut)} ürün</span></div>`).join('')}</div>
      <div id="cDetail"></div>`;
  }
  box.innerHTML = h;
  $$('.row[data-n]', box).forEach(r => r.onclick = () => select(+r.dataset.n, true));
  phaseWire(k);
  buildLegend();
  render();
}

function phaseWire(k) {
  if (k === 2) {
    const sl = $('#tSlider'), tmax = Math.max(20000, S._tmax);
    const toT = v => Math.round(Math.exp(Math.log(100) + (Math.log(tmax) - Math.log(100)) * v / 1000));
    sl.value = Math.round(1000 * (Math.log(S.T) - Math.log(100)) / (Math.log(tmax) - Math.log(100)));
    const upd = () => {
      S.T = toT(+sl.value); $('#tVal').textContent = nf(S.T);
      if (S.pathAB && S._runPath) S._runPath();
      render();
      const g = S.g2;
      $('#tStats').innerHTML = stat(nf(g.edges), 'görünen kenar') + stat(pc(g.giant / n), 'dev bileşen') + stat(nf(g.comps), 'bileşen sayısı') + stat(nf(n - g.giant), 'kopan ürün');
      drawThresholdChart();
    };
    let raf = 0; sl.oninput = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; upd(); }); };
    upd();
    attachSearch($('#pa'), () => {}); attachSearch($('#pb'), () => {});
    const runPath = () => {
      const [a, b] = S.pathAB, out = $('#pOut');
      const r = shortestPath(a, b, S.T);
      if (!r) { S.path = null; out.innerHTML = `<p class="mini">${nf(S.T)} eşiğinde bu iki ürün arasında yol yok: farklı bileşenlerdeler. Eşiği düşürmeyi deneyin.</p>`; return; }
      S.path = r;
      const ws = r.nodes.slice(1).map((v, j) => G.w[edgeBetween(r.nodes[j], v)]);
      out.innerHTML = `<p><b>${r.nodes.length - 1} adım</b> · en zayıf halka: ${nf(Math.min(...ws))} sipariş</p>` +
        `<div class="list">${r.nodes.map((v, j) => `<div class="row" data-n="${v}"><span class="n">${j + 1}. ${esc(D.nodes.name[v])}</span><span class="v">${j ? 'w ' + nf(ws[j - 1]) : ''}</span></div>`).join('')}</div>`;
      $$('.row', out).forEach(x => x.onclick = () => select(+x.dataset.n, true));
    };
    S._runPath = runPath;
    $('#pGo').onclick = () => {
      const a = +$('#pa').dataset.i, b = +$('#pb').dataset.i;
      if (isNaN(a) || isNaN(b)) { $('#pOut').innerHTML = '<p class="mini">Önce iki ürünü listeden seçin.</p>'; return; }
      S.pathAB = [a, b]; runPath(); render();
      if (S.path) V.focus(S.path.nodes[S.path.nodes.length >> 1], 140);
    };
    $('#pClr').onclick = () => { S.path = null; S.pathAB = null; $('#pOut').innerHTML = ''; $('#pa').value = ''; $('#pb').value = ''; delete $('#pa').dataset.i; delete $('#pb').dataset.i; render(); };
  }
  if (k === 3) {
    const seg = $('#mSeg');
    const upd = () => {
      $$('button', seg).forEach(b => b.classList.toggle('on', b.dataset.m === S.metric));
      const by = S.metric === 'pr' ? G.byPr : S.metric === 'btw' ? G.byBtw : G.bySales;
      const arr = S.metric === 'pr' ? D.nodes.pr : S.metric === 'btw' ? D.nodes.btw : D.nodes.sales;
      $('#mTitle').textContent = { pr: 'PageRank ilk 10', btw: 'Arasındalık ilk 10', sales: 'Satış ilk 10' }[S.metric];
      $('#mList').innerHTML = rowList(by.slice(0, 10), i => S.metric === 'sales' ? nf(arr[i]) : Number(arr[i]).toExponential(2));
      $$('#mList .row').forEach(r => r.onclick = () => select(+r.dataset.n, true));
      render();
    };
    $$('button', seg).forEach(b => b.onclick = () => { S.metric = b.dataset.m; upd(); });
    upd();
  }
  if (k === 4) {
    $('#c4t').onchange = e => { S.p4.tam = e.target.checked; render(); };
    $('#c4i').onchange = e => { S.p4.ikame = e.target.checked; render(); };
    $('#c4h').onchange = e => { S.p4.hacim = e.target.checked; render(); };
    $('#nSlider').oninput = e => { S.p4n = +e.target.value; $('#nVal').textContent = S.p4n; renderSoon(); };
  }
  if (k === 5) {
    $('#c5i').onchange = e => { S.inter = e.target.checked; render(); };
    $$('#cList .row').forEach(r => r.onclick = () => {
      const c = +r.dataset.c; S.comm = S.comm === c ? -1 : c;
      $$('#cList .row').forEach(x => x.style.background = +x.dataset.c === S.comm ? 'rgba(94,234,212,0.12)' : '');
      showComm(S.comm); render();
      if (S.comm >= 0) { const c = G.commC[S.comm]; V.focusPoint([c[0], c[1], c[2]], 30 + 6 * Math.sqrt(D.topluluklar[S.comm].boyut)); } else V.reset();
    });
  }
}

function drawThresholdChart() {
  const T = D.esik_tablosu, W = 320, H = 120, l = 34, r = 8, t = 8, b = 22;
  const lx = v => l + (Math.log(v) - Math.log(T[0].t)) / (Math.log(T[T.length - 1].t) - Math.log(T[0].t)) * (W - l - r);
  const ly = v => t + (1 - v) * (H - t - b);
  const pts = T.map(x => `${lx(x.t).toFixed(1)},${ly(x.dev).toFixed(1)}`).join(' ');
  const cx = lx(Math.min(Math.max(S.T, T[0].t), T[T.length - 1].t));
  $('#tChart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%">
    ${[0, 0.5, 1].map(v => `<line x1="${l}" x2="${W - r}" y1="${ly(v)}" y2="${ly(v)}" stroke="rgba(148,163,184,.15)"/><text x="${l - 4}" y="${ly(v) + 3}" fill="#64748b" font-size="9" text-anchor="end">${v * 100}%</text>`).join('')}
    <polyline points="${pts}" fill="none" stroke="#5eead4" stroke-width="2"/>
    ${T.map(x => `<circle cx="${lx(x.t)}" cy="${ly(x.dev)}" r="2.5" fill="#5eead4"/>`).join('')}
    <line x1="${cx}" x2="${cx}" y1="${t}" y2="${H - b}" stroke="#fbbf24" stroke-dasharray="3 3"/>
    ${[T[0].t, 1000, T[T.length - 1].t].map(v => `<text x="${lx(v)}" y="${H - 6}" fill="#64748b" font-size="9" text-anchor="middle">${nf(v)}</text>`).join('')}
    <text x="${W - r}" y="${t + 9}" fill="#94a3b8" font-size="9" text-anchor="end">dev bileşen oranı · eşik (log)</text></svg>`;
}

function hourChart(c, W = 320, H = 110) {
  const all = D.saat_all, tot = all.reduce((a, b) => a + b, 0) || 1;
  const hv = c.saat, ct = hv.reduce((a, b) => a + b, 0) || 1;
  const sh = hv.map(v => v / ct), sa = all.map(v => v / tot), mx = Math.max(...sh, ...sa) || 1;
  const l = 6, r = 6, t = 8, b = 18, bw = (W - l - r) / 24;
  const y = v => t + (1 - v / mx) * (H - t - b);
  return `<svg viewBox="0 0 ${W} ${H}" width="100%">
    ${sh.map((v, h) => `<rect x="${l + h * bw + 1}" y="${y(v)}" width="${bw - 2}" height="${H - b - y(v)}" rx="1.5" fill="#5eead4" opacity=".75"/>`).join('')}
    <polyline points="${sa.map((v, h) => `${l + h * bw + bw / 2},${y(v)}`).join(' ')}" fill="none" stroke="#fbbf24" stroke-width="1.6"/>
    ${[0, 6, 12, 18, 23].map(h => `<text x="${l + h * bw + bw / 2}" y="${H - 5}" fill="#64748b" font-size="9" text-anchor="middle">${h}:00</text>`).join('')}</svg>
    <p class="mini"><span class="swatch" style="background:#5eead4"></span> topluluğun sipariş saatleri · <span class="swatch" style="background:#fbbf24"></span> tüm siparişler</p>`;
}
function showComm(k) {
  const box = $('#cDetail'); if (!box) return;
  if (k < 0) { box.innerHTML = ''; V.mixTarget = 1; return; }
  const c = D.topluluklar[k], all = D.saat_all, tot = all.reduce((a, b) => a + b, 0) || 1, ct = c.saat.reduce((a, b) => a + b, 0);
  let peak = 0, lift = 0, lh = 0;
  c.saat.forEach((v, h) => { if (v > c.saat[peak]) peak = h; const L = ct ? (v / ct) / (all[h] / tot || 1) : 0; if (all[h] / tot > 0.01 && L > lift) { lift = L; lh = h; } });
  box.innerHTML = `<h3>${esc(commName(k))}</h3>
    <table class="kv"><tr><td>Ürün sayısı</td><td>${nf(c.boyut)}</td></tr>
    <tr><td>Baskın departman</td><td>${esc(deptName(c.dept))} (${pc(c.dept_pay, 0)})</td></tr>
    <tr><td>Satış payı</td><td>${pc(c.satis_pay)}</td></tr>
    <tr><td>Organik ürün oranı</td><td>${pc(G.commOrg[k])} <span class="mini">(tüm ağ: ${pc(G.orgAll)})</span></td></tr>
    <tr><td>Ort. yeniden sipariş oranı</td><td>${pc(c.tekrar)}</td></tr>
    ${ct ? `<tr><td>En yoğun saat</td><td>${peak}:00</td></tr><tr><td>Ortalamadan en çok sapan saat</td><td>${lh}:00 (×${nf(lift, 2)})</td></tr>` : ''}</table>
    <p class="mini">En çok satanlar: ${c.top.map(i => esc(D.nodes.name[i])).join(' · ')}</p>
    ${ct ? hourChart(c) : '<p class="mini">Zaman profili dışa aktarılmadı (ZAMAN=False).</p>'}`;
}

/* ------------------------------------------------------------------ */
/* Lejant                                                               */
/* ------------------------------------------------------------------ */
function buildLegend() {
  const L = $('#legend');
  if (S.phase === 5) { L.innerHTML = '<span>Renk = topluluk · kümelere ayrılmış konumlar (Louvain)</span>'; return; }
  const counts = new Array(D.depts.length).fill(0); for (let i = 0; i < n; i++) counts[G.dept[i]]++;
  const order = D.depts.map((_, i) => i).sort((a, b) => counts[b] - counts[a]);
  // Tıklanan departmanlar SEÇİLİR: yalnız seçilenler parlak kalır, diğerleri söner. Hiçbiri seçili değilse hepsi görünür.
  const any = S.deptOn.size > 0;
  L.innerHTML = (any ? `<span class="it all" data-d="-1">✕ Tümünü göster</span>` : `<span class="lh">Departman seç:</span>`) +
    order.map(d => `<span class="it ${any ? (S.deptOn.has(d) ? 'sel' : 'off') : ''}" data-d="${d}"><span class="dot" style="background:${rgbCss(G.deptRGB[d])}"></span>${esc(deptName(d))}</span>`).join('');
  $$('.it', L).forEach(it => it.onclick = () => {
    if (S.phase !== 1) setPhase(1);
    const d = +it.dataset.d;
    if (d < 0) S.deptOn.clear(); else S.deptOn.has(d) ? S.deptOn.delete(d) : S.deptOn.add(d);
    buildLegend(); render();
  });
}

/* ------------------------------------------------------------------ */
/* İçerik sekmelerini veriyle doldurma                                  */
/* ------------------------------------------------------------------ */
function fillPages() {
  if (typeof initShop === 'function') try { initShop(); } catch (e) { console.error(e); }
  const M = D.meta;
  const vals = {
    siparis: nf(M.siparis), dugum: nf(M.dugum), kenar: nf(M.kenar), yogunluk: nf(M.yogunluk, 4), ort_derece: nf(M.ort_derece, 1),
    bilesen: nf(M.bilesen), dev_bilesen: nf(M.dev_bilesen), dev_oran: pc(M.dev_bilesen / M.dugum), w_ort: nf(M.w_ort, 0),
    w_medyan: nf(M.w_medyan, 0), w_max: nf(M.w_max), lift_ort: nf(M.lift_ort, 2), esik: nf(M.esik), topluluk: nf(M.topluluk),
    modularite: nf(M.modularite, 3), kumelenme: nf(M.kumelenme, 3), olusturma: M.olusturma
  };
  $$('[data-m]').forEach(e => { if (vals[e.dataset.m] !== undefined) e.textContent = vals[e.dataset.m]; });
  // eşik tablosu (dışa aktarılan)
  const et = $('#esikTab');
  if (et) et.innerHTML = `<tr><th>Eşik (w ≥)</th><th class="num">Kenar</th><th class="num">Dev bileşen</th></tr>` +
    D.esik_tablosu.map(r => `<tr><td>${nf(r.t)}</td><td class="num">${nf(r.kenar)}</td><td class="num">${pc(r.dev)}</td></tr>`).join('');
  // departman tablosu
  const tot = D.dept_tablosu.reduce((s, r) => s + r.satis, 0), totn = D.dept_tablosu.reduce((s, r) => s + r.n, 0);
  const dt = [...D.dept_tablosu].sort((a, b) => b.satis - a.satis);
  const dtb = $('#deptTab');
  if (dtb) dtb.innerHTML = `<tr><th>Departman</th><th class="num">Ürün</th><th class="num">Ürün payı</th><th class="num">Satış payı</th><th class="num">Satış / ürün</th></tr>` +
    dt.map(r => `<tr><td><span class="dot" style="background:${rgbCss(G.deptRGB[r.d])}"></span> ${esc(deptName(r.d))}</td><td class="num">${nf(r.n)}</td><td class="num">${pc(r.n / totn)}</td><td class="num">${pc(r.satis / tot)}</td><td class="num">${nf((r.satis / tot) / (r.n / totn), 2)}</td></tr>`).join('');
  // ağırlık dağılımı
  const wh = $('#wHist'); if (wh) wh.innerHTML = weightHist();
  // tüketici eğilim listeleri
  const big = G.bySales.filter(i => G.sales[i] >= 1000);
  const lst = (arr, f) => `<table class="t"><tr><th>Ürün</th><th>Departman</th><th class="num">Değer</th></tr>${arr.map(i => `<tr><td>${esc(D.nodes.name[i])}</td><td>${esc(deptName(G.dept[i]))}</td><td class="num">${f(i)}</td></tr>`).join('')}</table>`;
  const put = (id, html) => { const e = $(id); if (e) e.innerHTML = html; };
  put('#trSales', lst(G.bySales.slice(0, 10), i => nf(G.sales[i])));
  put('#trReorder', lst([...big].sort((a, b) => D.nodes.reorder[b] - D.nodes.reorder[a]).slice(0, 10), i => pc(D.nodes.reorder[i])));
  put('#trEarly', lst([...big].sort((a, b) => D.nodes.cart[a] - D.nodes.cart[b]).slice(0, 10), i => nf(D.nodes.cart[i], 1)));
  put('#trLate', lst([...big].sort((a, b) => D.nodes.cart[b] - D.nodes.cart[a]).slice(0, 10), i => nf(D.nodes.cart[i], 1)));
  put('#trHacim', `<table class="t"><tr><th>Ürün çifti</th><th class="num">w</th><th class="num">lift</th></tr>${D.hacim.slice(0, 8).map(k => `<tr><td>${esc(D.nodes.name[G.es[k]])} + ${esc(D.nodes.name[G.et[k]])}</td><td class="num">${nf(G.w[k])}</td><td class="num">${nf(G.lift[k], 2)}</td></tr>`).join('')}</table>`);
  put('#trTam', `<table class="t"><tr><th>Ürün çifti</th><th class="num">w</th><th class="num">lift</th></tr>${D.tamamlayici.slice(0, 8).map(k => `<tr><td>${esc(D.nodes.name[G.es[k]])} + ${esc(D.nodes.name[G.et[k]])}</td><td class="num">${nf(G.w[k])}</td><td class="num">${nf(G.lift[k], 0)}</td></tr>`).join('')}</table>`);
  // departman ortalama yeniden sipariş
  const dr = D.depts.map((d, j) => { let s = 0, c = 0; for (let i = 0; i < n; i++) if (G.dept[i] === j) { s += D.nodes.reorder[i]; c++; } return [j, c ? s / c : 0, c]; }).filter(x => x[2] >= 10).sort((a, b) => b[1] - a[1]);
  put('#trDeptReo', `<table class="t"><tr><th>Departman</th><th class="num">Ort. yeniden sipariş</th></tr>${dr.map(x => `<tr><td>${esc(deptName(x[0]))}</td><td class="num">${pc(x[1])}</td></tr>`).join('')}</table>`);
}
function weightHist() {
  const bins = 36, lo = Math.log10(Math.max(1, D.meta.esik)), hi = Math.log10(D.meta.w_max) + 1e-9, h = new Array(bins).fill(0);
  for (let k = 0; k < m; k++) h[Math.min(bins - 1, Math.floor((Math.log10(G.w[k]) - lo) / (hi - lo) * bins))]++;
  const W = 640, H = 220, l = 46, r = 10, t = 12, b = 34, mx = Math.log10(Math.max(...h) + 1);
  const y = v => t + (1 - Math.log10(v + 1) / mx) * (H - t - b), bw = (W - l - r) / bins;
  const ticks = []; for (let e = Math.ceil(lo); e <= Math.floor(hi); e++) ticks.push(e);
  return `<svg viewBox="0 0 ${W} ${H}" width="100%">
    ${h.map((v, j) => v ? `<rect x="${l + j * bw + 0.5}" y="${y(v)}" width="${bw - 1}" height="${H - b - y(v)}" fill="#60a5fa" opacity=".85"/>` : '').join('')}
    ${ticks.map(e => `<text x="${l + (e - lo) / (hi - lo) * (W - l - r)}" y="${H - 16}" fill="#94a3b8" font-size="11" text-anchor="middle">${nf(Math.pow(10, e))}</text>`).join('')}
    ${[1, 10, 100, 1000, 10000].filter(v => Math.log10(v + 1) <= mx).map(v => `<text x="${l - 6}" y="${y(v) + 4}" fill="#94a3b8" font-size="11" text-anchor="end">${nf(v)}</text><line x1="${l}" x2="${W - r}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(148,163,184,.12)"/>`).join('')}
    <text x="${(W + l) / 2}" y="${H - 2}" fill="#94a3b8" font-size="11" text-anchor="middle">birlikte satıldığı sipariş sayısı (w, log ölçek)</text></svg>`;
}

/* ------------------------------------------------------------------ */
/* Başlatma                                                             */
/* ------------------------------------------------------------------ */
async function boot() {
  initTabs();
  const ld = $('#loading');
  try {
    const r = await fetch('data/ag.json');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    // indirme ilerlemesini göster
    const total = +r.headers.get('content-length') || 0, rd = r.body && r.body.getReader ? r.body.getReader() : null;
    if (rd) {
      const parts = []; let got = 0; const msg = ld.querySelector('div:last-child');
      for (;;) {
        const { done, value } = await rd.read(); if (done) break;
        parts.push(value); got += value.length;
        if (msg) msg.textContent = `Gerçek ağ yükleniyor… ${(got / 1048576).toFixed(1)} MB` + (total && total >= got ? ` / ${(total / 1048576).toFixed(1)} MB` : '');
      }
      const buf = new Uint8Array(got); let o = 0; parts.forEach(p => { buf.set(p, o); o += p.length; });
      if (msg) msg.textContent = 'Ağ hazırlanıyor…';
      await new Promise(res => setTimeout(res, 20));
      D = JSON.parse(new TextDecoder().decode(buf));
    } else D = await r.json();
    unpackEdges(D);
  } catch (e) {
    ld.innerHTML = `<b>Veri dosyası yüklenemedi</b><p class="mini" style="max-width:460px">data/ag.json bulunamadı ya da sayfa doğrudan dosyadan açıldı (${esc(e.message)}). Colab'daki dışa aktarma hücresinin ürettiği ag.json dosyasını sitenin data/ klasörüne koyun ve siteyi GitHub Pages üzerinden (ya da yerelde "python -m http.server" ile) açın.</p>`;
    return;
  }
  prepare();
  try {
    V = new NetViewer($('#gl'), i => select(i, false), onHover);
    V.leftPanel = $('#phasePanel');
  } catch (e) {
    ld.innerHTML = '<b>Tarayıcınız WebGL2 desteklemiyor</b><p class="mini">Güncel bir Chrome, Edge ya da Firefox ile açın. Diğer sekmeler çalışmaya devam eder.</p>';
    fillPages(); return;
  }
  V.setGraph(G.P1, G.P5, G.es, G.et);
  // kenarları ağırlığa göre (güçlüden zayıfa) sırala: hareket halinde/hızlı modda yalnız baştaki güçlü bağlar çizilir
  V.setEdgeOrder(Uint32Array.from({ length: m }, (_, k) => k).sort((a, b) => G.w[b] - G.w[a]));
  V.afterFrame = placeLabels;
  ld.style.display = 'none';
  $('#phasePanel').innerHTML = `<button class="sheetHandle" id="sheetHandle" aria-label="Paneli aç/kapat"><span></span></button><div class="steps">${PHASES.map(p => `<button data-k="${p.k}" title="${p.who} · ${p.t}"><b>${p.k}</b><small>${p.who}</small></button>`).join('')}</div><div id="phaseBody"></div>`;
  $$('.steps button').forEach(b => b.onclick = () => setPhase(+b.dataset.k));
  $('#sheetHandle').onclick = () => $('#phasePanel').classList.toggle('min');
  // mobilde ürün seçilince alt paneli küçült, ağ görünsün
  if (V.mobile) V.cv.addEventListener('pointerup', () => { if (S.sel >= 0) $('#phasePanel').classList.add('min'); });
  attachSearch($('#q'), i => select(i, true));
  // ---- araç çubuğu
  const syncRot = () => { const b = $('#rot'); b.classList.toggle('on', V.autoRotate); b.setAttribute('aria-pressed', V.autoRotate); };
  const toggleRot = () => { V.autoRotate = !V.autoRotate; V._lastInput = performance.now(); syncRot(); };
  $('#rot').onclick = toggleRot;
  $('#zoomIn').onclick = () => V.zoomBy(0.7);
  $('#zoomOut').onclick = () => V.zoomBy(1 / 0.7);
  V.gain = G.gain0; $('#gain').value = G.gain0;
  const paintGain = () => { const g = $('#gain'); g.style.setProperty('--p', ((g.value - g.min) / (g.max - g.min) * 100).toFixed(1) + '%'); };
  $('#gain').oninput = e => { V.gain = +e.target.value; paintGain(); }; paintGain();
  $('#resetV').onclick = () => { select(-1); V.reset(); };
  const setQ = (q, save) => {
    V.quality = q; V.resScale = 1; V.edgeBudget = V.mobile ? 40000 : 120000; V._resize();
    $$('#quality button').forEach(b => { b.classList.toggle('on', b.dataset.q === q); b.setAttribute('aria-checked', b.dataset.q === q); });
    if (save) try { localStorage.setItem('kalite', q); } catch (er) { }
  };
  $$('#quality button').forEach(b => b.onclick = () => setQ(b.dataset.q, true));
  try { const q = localStorage.getItem('kalite'); if (q) setQ(q, false); } catch (e) { }
  const fpsEl = $('#fpsTxt');
  setInterval(() => {
    syncRot();
    if (V.paused || V.hold) return;
    const live = V._drewLast || V.autoRotate, f = Math.round(V.fps);
    fpsEl.querySelector('b').textContent = live ? `${f} fps` : 'boşta';
    fpsEl.className = 'fps ' + (!live ? 'idle' : f >= 50 ? 'good' : f >= 30 ? 'mid' : 'bad');
  }, 600);
  document.addEventListener('keydown', e => {
    if (e.target.closest('input, textarea') || $('#p3d').style.display === 'none' || V.hold) return;
    if (e.key === '+' || e.key === '=') V.zoomBy(0.7);
    else if (e.key === '-' || e.key === '_') V.zoomBy(1 / 0.7);
    else if (e.key === 'r' || e.key === 'R') toggleRot();
  });
  fillPages();
  setPhase(1);
  if ($('#p3d').style.display === 'none') V.paused = true;
}
document.addEventListener('DOMContentLoaded', boot);
