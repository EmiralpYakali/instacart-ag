/* =========================================================================
   SepetAğı — canlı demo (Girişim sekmesi)
   Öneriler GERÇEK ağdan hesaplanır (data/ag.json):
     - "Bunu alanlar bunları da aldı": güven = w(i,j) / s(i)  (i'yi alanların j'yi de alma oranı)
     - "Sepetinize özel indirim":     yüksek lift'li tamamlayıcılar (lift = w·N / (s_i·s_j))
     - "Stokta yoksa":                 aynı reyonda, komşuları en çok örtüşen (Jaccard) ürün
   Fiyatlar Instacart verisinde yoktur; demoda reyona göre sabit, temsili fiyat kullanılır.
   Performans: yalnız DOM; ağ hesapları sepete ürün eklenince bir kez yapılır (birkaç ms).
   ========================================================================= */
'use strict';

const SHOP = { cart: new Map(), step: 1, dept: -1, q: '', catalog: [], deals: new Map(), oos: -1, added: new Set(), ready: false };
const TL = x => '₺' + nf(x, 2);

/* ---- temsili fiyat (ürün adından sabit, reyon/departmana göre aralık) ---- */
const PRICE_RANGE = {
  'produce': [14, 55], 'dairy eggs': [22, 95], 'snacks': [18, 75], 'beverages': [15, 85], 'frozen': [45, 160], 'pantry': [22, 95],
  'bakery': [20, 70], 'deli': [45, 160], 'canned goods': [22, 70], 'dry goods pasta': [20, 85], 'meat seafood': [140, 420],
  'breakfast': [35, 130], 'household': [45, 220], 'babies': [70, 320], 'international': [30, 120], 'personal care': [55, 260],
  'alcohol': [110, 450], 'pets': [60, 260], 'bulk': [25, 90], 'missing': [20, 90], 'other': [20, 90]
};
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; }
function price(i) {
  const r = PRICE_RANGE[D.depts[D.nodes.dept[i]]] || [20, 90], name = D.nodes.name[i];
  let p = r[0] + (r[1] - r[0]) * hashStr(name);
  if (/organic/i.test(name)) p *= 1.25;          // organik biraz daha pahalı
  return Math.round(p) - 0.1;                    // ₺xx,90
}

/* ---- ürün simgesi (reyon adına göre) ---- */
const ICONS = [
  [/banana/i, '🍌'], [/avocado/i, '🥑'], [/strawberr/i, '🍓'], [/blueberr|raspberr|blackberr/i, '🫐'], [/lemon|lime/i, '🍋'], [/apple/i, '🍎'],
  [/grape/i, '🍇'], [/tomato/i, '🍅'], [/carrot/i, '🥕'], [/onion|garlic/i, '🧅'], [/spinach|kale|lettuce|greens|arugula/i, '🥬'], [/cucumber/i, '🥒'],
  [/pepper/i, '🫑'], [/potato/i, '🥔'], [/broccoli/i, '🥦'], [/egg/i, '🥚'], [/milk|half & half|cream/i, '🥛'], [/yogurt/i, '🥣'],
  [/cheese/i, '🧀'], [/butter/i, '🧈'], [/bread|bagel|tortilla/i, '🍞'], [/coffee/i, '☕'], [/tea\b/i, '🍵'], [/water|seltzer/i, '💧'],
  [/juice|lemonade/i, '🧃'], [/soda|cola/i, '🥤'], [/chip|cracker|pretzel/i, '🥨'], [/cookie|chocolate/i, '🍪'], [/ice cream/i, '🍨'],
  [/chicken|turkey|beef|bacon|sausage/i, '🥩'], [/salmon|fish|shrimp|tuna/i, '🐟'], [/pasta|spaghetti|penne/i, '🍝'], [/rice/i, '🍚'],
  [/cereal|granola|oat/i, '🥣'], [/beer/i, '🍺'], [/wine/i, '🍷'], [/hummus|salsa|dip/i, '🫙'], [/soup|beans/i, '🥫'], [/baby|infant/i, '🍼'],
  [/dog|cat/i, '🐾'], [/soap|shampoo|tooth/i, '🧼'], [/paper|towel|detergent|cleaner/i, '🧻']
];
const DEPT_ICON = { 'produce': '🥬', 'dairy eggs': '🥛', 'snacks': '🍪', 'beverages': '🥤', 'frozen': '🧊', 'pantry': '🫙', 'bakery': '🍞', 'deli': '🥪',
  'canned goods': '🥫', 'dry goods pasta': '🍝', 'meat seafood': '🥩', 'breakfast': '🥣', 'household': '🧴', 'babies': '🍼', 'international': '🌮',
  'personal care': '🧼', 'alcohol': '🍷', 'pets': '🐾' };
function icon(i) {
  const s = D.nodes.name[i] + ' ' + (D.aisles[D.nodes.aisle[i]] || '');
  for (const [re, e] of ICONS) if (re.test(s)) return e;
  return DEPT_ICON[D.depts[D.nodes.dept[i]]] || '🛒';
}

/* ---- katalog: departman başına en çok satan, reyonları farklı ürünler ---- */
const SHOP_DEPTS = ['produce', 'dairy eggs', 'bakery', 'snacks', 'beverages', 'breakfast', 'frozen', 'pantry', 'deli', 'meat seafood', 'household', 'babies'];
function buildCatalog() {
  const di = {}; D.depts.forEach((d, k) => di[d] = k);
  const out = [];
  SHOP_DEPTS.forEach(dn => {
    const d = di[dn]; if (d === undefined) return;
    const perAisle = {}; let c = 0;
    for (const i of G.bySales) {
      if (D.nodes.dept[i] !== d) continue;
      const a = D.nodes.aisle[i]; if ((perAisle[a] || 0) >= 2) continue;
      perAisle[a] = (perAisle[a] || 0) + 1; out.push(i);
      if (++c >= 5) break;
    }
  });
  return out;
}

/* ---- ağ hesapları ---- */
function nbrs(i, f) { for (let p = G.off[i]; p < G.off[i + 1]; p++) f(G.nb[p], G.eid[p]); }
// "bunu alanlar bunu da aldı": sepetteki her ürün için güven = w / s(i); en güçlü kaynakla birlikte
function alsoBought(k) {
  const best = new Map();
  for (const i of SHOP.cart.keys()) nbrs(i, (j, e) => {
    if (SHOP.cart.has(j)) return;
    const conf = G.w[e] / G.sales[i], cur = best.get(j);
    if (!cur) best.set(j, { j, score: conf, conf, from: i, w: G.w[e], lift: G.lift[e] });
    else { cur.score += conf; if (conf > cur.conf) Object.assign(cur, { conf, from: i, w: G.w[e], lift: G.lift[e] }); }
  });
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, k);
}
// sepete özel indirim: yüksek lift + yeterli birlikte satış (w ≥ 150), "da aldı" listesindekiler hariç
function deals(k, exclude) {
  const best = new Map();
  for (const i of SHOP.cart.keys()) nbrs(i, (j, e) => {
    if (SHOP.cart.has(j) || exclude.has(j) || G.w[e] < 150 || G.lift[e] < 2) return;
    const sc = Math.log(G.lift[e]) * Math.log(G.w[e]), cur = best.get(j);
    if (!cur || sc > cur.score) best.set(j, { j, score: sc, from: i, w: G.w[e], lift: G.lift[e] });
  });
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, k)
    .map(r => ({ ...r, disc: Math.min(30, Math.max(8, Math.round(4 + 4.5 * Math.log(r.lift)))) }));
}
// stokta yoksa: aynı reyonda, komşu kümesi en çok örtüşen ürün (Jaccard)
function substitutes(i, k) {
  const A = new Set(); nbrs(i, j => A.add(j));
  const aisle = D.nodes.aisle[i], res = [];
  for (let j = 0; j < n; j++) {
    if (j === i || D.nodes.aisle[j] !== aisle || SHOP.cart.has(j)) continue;
    let inter = 0, deg = G.off[j + 1] - G.off[j];
    for (let p = G.off[j]; p < G.off[j + 1]; p++) if (A.has(G.nb[p])) inter++;
    const J = inter / (A.size + deg - inter || 1);
    if (J > 0) res.push({ j, J });
  }
  return res.sort((a, b) => b.J - a.J).slice(0, k);
}

/* ---- arayüz ---- */
const card = (i, extra = '') => {
  const inCart = SHOP.cart.has(i), dp = SHOP.deals.get(i);
  const p = price(i), pr = dp ? `<s>${TL(p)}</s> <b class="sale">${TL(p * (1 - dp / 100))}</b>` : `<b>${TL(p)}</b>`;
  return `<div class="pcard${inCart ? ' in' : ''}" data-i="${i}">
    <div class="pic" style="--c:${DEPT_HEX[D.depts[D.nodes.dept[i]]] || '#64748b'}">${icon(i)}${dp ? `<span class="badge">-%${dp}</span>` : ''}</div>
    <div class="pname" title="${esc(D.nodes.name[i])}">${esc(D.nodes.name[i])}</div>
    <div class="pmeta">${esc(deptName(D.nodes.dept[i]))}</div>${extra}
    <div class="pfoot"><span class="price">${pr}</span>
      <button class="add" data-add="${i}">${inCart ? '✓ Sepette' : '+ Ekle'}</button></div></div>`;
};

function renderShop() {
  const root = $('#shop'); if (!root) return;
  const cnt = [...SHOP.cart.values()].reduce((a, b) => a + b, 0);
  $$('#shopSteps li').forEach((li, k) => { li.classList.toggle('on', k + 1 === SHOP.step); li.classList.toggle('done', k + 1 < SHOP.step); });
  $('#shopCartN').textContent = cnt; $('#shopCartN').style.display = cnt ? '' : 'none';
  const body = $('#shopBody');
  if (SHOP.step === 1) {
    const list = SHOP.q ? searchAll(SHOP.q) : SHOP.catalog.filter(i => SHOP.dept < 0 || D.nodes.dept[i] === SHOP.dept);
    const dset = [...new Set(SHOP.catalog.map(i => D.nodes.dept[i]))];
    body.innerHTML = `
      <div class="guide"><span class="gi">1</span><div><b>Sepetinize en az 2 ürün ekleyin.</b> Farklı reyonlardan seçmeyi deneyin; sistem sepetinize bakarak öneri üretecek.</div></div>
      <div class="shopFilters">
        <div class="chips"><button class="chipb${SHOP.dept < 0 && !SHOP.q ? ' on' : ''}" data-dept="-1">Tümü</button>${dset.map(d => `<button class="chipb${SHOP.dept === d && !SHOP.q ? ' on' : ''}" data-dept="${d}">${esc(deptName(d))}</button>`).join('')}</div>
        <div class="search sm"><svg class="si" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg><input id="shopQ" placeholder="Tüm 8.364 üründe ara…" value="${esc(SHOP.q)}" autocomplete="off"></div>
      </div>
      <div class="pgrid">${list.map(i => card(i)).join('') || '<p class="mini">Ürün bulunamadı.</p>'}</div>`;
    const q = $('#shopQ'); q.oninput = () => { SHOP.q = q.value.trim(); clearTimeout(SHOP._t); SHOP._t = setTimeout(() => { renderShop(); const nq = $('#shopQ'); nq.focus(); nq.setSelectionRange(nq.value.length, nq.value.length); }, 180); };
  } else if (SHOP.step === 2) {
    const ab = alsoBought(4), ex = new Set(ab.map(r => r.j)), dl = deals(3, ex);
    SHOP.deals = new Map(dl.map(r => [r.j, r.disc]));
    const nm = i => esc(D.nodes.name[i]);
    body.innerHTML = `
      <div class="guide"><span class="gi">2</span><div><b>Sepetiniz hazır, şimdi sistem devreye giriyor.</b> Aşağıdaki öneriler 3,2 milyon gerçek siparişten kurulan ağdan, sepetinizdeki ürünlere göre anında hesaplandı. "Neden?" satırları hesabı gösterir.</div></div>
      <div class="cartGrid">
        <div class="cartBox">
          <h3>Sepetim</h3>
          ${[...SHOP.cart.entries()].map(([i, q]) => `
            <div class="citem"><span class="ci">${icon(i)}</span>
              <div class="cn"><div>${nm(i)}</div><small>${TL(price(i) * (SHOP.deals.get(i) ? 1 - SHOP.deals.get(i) / 100 : 1))} · <a href="#" data-oos="${i}">Stokta yok say</a></small>
                ${SHOP.oos === i ? `<div class="oos">Bu ürün tükendi. Müşteriyi kaybetmemek için yerine: ${substitutes(i, 3).map(s => `<button class="mini-add" data-swap="${s.j}" data-from="${i}">${icon(s.j)} ${nm(s.j)} <em>J=${nf(s.J, 2)}</em></button>`).join('') || '<em>uygun ikame bulunamadı</em>'}<div class="why">Aynı reyonda, birlikte alındığı ürünler en çok örtüşen ürün (Jaccard benzerliği) · <b>Meltem</b></div></div>` : ''}
              </div>
              <div class="qty"><button data-q="-1" data-i="${i}">−</button><b>${q}</b><button data-q="1" data-i="${i}">+</button></div></div>`).join('')}
          <div class="ctot"><span>Ara toplam</span><b>${TL(cartTotal())}</b></div>
          <button class="btn primary wide" id="toStep3">Sonucu gör →</button>
          <button class="btn wide ghost" id="backShop">← Alışverişe dön</button>
        </div>
        <div class="recs">
          <div class="rsec"><h3><span class="rt">👥</span> Bunu alanlar bunları da aldı</h3>
            <div class="pgrid sm">${ab.map(r => card(r.j, `<div class="why"><b>${pc(r.conf, r.conf < 0.1 ? 1 : 0)}</b> — "${nm(r.from)}" alanların bu oranı bunu da aldı (${nf(r.w)} sipariş)</div>`)).join('')}</div>
            <p class="src">Yöntem: ağırlıklı komşuluk, güven = w(i,j) / s(i) · <b>Emiralp</b> (ağırlıklı ağ)</p></div>
          <div class="rsec deal"><h3><span class="rt">🏷️</span> Sepetinize özel indirimli</h3>
            <div class="pgrid sm">${dl.map(r => card(r.j, `<div class="why">"${nm(r.from)}" ile birlikte rastlantıdan <b>${nf(r.lift, 1)} kat</b> sık alınıyor (lift)</div>`)).join('') || '<p class="mini">Bu sepet için güçlü bir paket bulunamadı, başka ürün ekleyin.</p>'}</div>
            <p class="src">Yöntem: lift ≥ 2 ve w ≥ 150 olan tamamlayıcılar; indirim lift ile artar · <b>Meltem</b></p></div>
        </div>
      </div>`;
  } else {
    const base = SHOP.baseTotal || 0, now = cartTotal(), up = now - base, added = SHOP.added.size;
    body.innerHTML = `
      <div class="guide"><span class="gi">3</span><div><b>Sonuç:</b> öneriler sepeti nasıl değiştirdi? İşletme için asıl ölçü bu.</div></div>
      <div class="grid g4 kpis">
        <div class="card kpi"><b>${TL(base)}</b><span>Önerilerden önceki sepet</span></div>
        <div class="card kpi"><b>${TL(now)}</b><span>Şimdiki sepet</span></div>
        <div class="card kpi ${up > 0 ? 'pos' : ''}"><b>${up > 0 ? '+' : ''}${base ? pc(up / base, 0) : '–'}</b><span>Sepet tutarındaki değişim</span></div>
        <div class="card kpi"><b>${added}</b><span>Öneriden eklenen ürün</span></div>
      </div>
      ${added ? '' : '<div class="callout">Henüz öneriden ürün eklemediniz. Bir adım geri dönüp "da aldı" ya da indirimli ürünlerden ekleyin.</div>'}
      <div class="grid g3" style="margin-top:14px">
        <div class="card"><h3>Mağaza ne kazanır?</h3><p>Her siparişte birkaç ek ürün, ortalama sepet tutarını yükseltir. İkame önerisi, stok bittiğinde kaybolacak satışı kurtarır.</p></div>
        <div class="card"><h3>SepetAğı ne kazanır?</h3><p>Sipariş hacmine göre katmanlı aylık abonelik; hazır e-ticaret altyapılarına eklenti olarak satış.</p></div>
        <div class="card"><h3>Neden ağ?</h3><p>Klasik "birliktelik kuralları" yalnız ürün çiftine bakar. Ağ yaklaşımı ikameleri, sepet ailelerini ve reyonlar arası köprüleri de bulur.</p></div>
      </div>
      <div style="display:flex;gap:8px;margin-top:16px"><button class="btn" id="back2">← Önerilere dön</button><button class="btn primary" id="restart">Baştan başla</button></div>`;
  }
  // sağdaki mini sepet çubuğu
  const bar = $('#shopBar');
  if (SHOP.step === 1) {
    bar.style.display = 'flex';
    bar.innerHTML = cnt ? `<span>${cnt} ürün · <b>${TL(cartTotal())}</b></span>${cnt >= 2 ? '<button class="btn primary" id="toStep2">Sepete git →</button>' : `<span class="mini">${2 - cnt} ürün daha ekleyin</span>`}`
      : '<span class="mini">Sepetiniz boş</span>';
  } else bar.style.display = 'none';
}
function cartTotal() { let t = 0; for (const [i, q] of SHOP.cart) t += q * price(i) * (SHOP.deals.has(i) ? 1 - SHOP.deals.get(i) / 100 : 1); return t; }
function searchAll(q) {
  const t = trLower(q), out = [];
  for (const i of G.bySales) { if (G.lname[i].includes(t)) { out.push(i); if (out.length >= 24) break; } }
  return out;
}
function goStep(k) {
  if (k === 2 && SHOP.step === 1) { SHOP.baseTotal = cartTotal(); SHOP.added.clear(); SHOP.oos = -1; }
  SHOP.step = k; renderShop();
  const top = $('#shop'); if (top && top.getBoundingClientRect().top < 60) top.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function initShop() {
  const root = $('#shop'); if (!root || SHOP.ready) return;
  SHOP.ready = true; SHOP.catalog = buildCatalog();
  root.addEventListener('click', e => {
    const t = e.target.closest('button, a'); if (!t) return;
    if (t.dataset.add !== undefined) {
      const i = +t.dataset.add;
      if (SHOP.cart.has(i)) { if (SHOP.step === 1) SHOP.cart.delete(i); }
      else { SHOP.cart.set(i, 1); if (SHOP.step === 2) SHOP.added.add(i); }
      renderShop();
    } else if (t.dataset.dept !== undefined) { SHOP.dept = +t.dataset.dept; SHOP.q = ''; renderShop(); }
    else if (t.dataset.q !== undefined && t.dataset.i !== undefined) {
      const i = +t.dataset.i, q = (SHOP.cart.get(i) || 0) + +t.dataset.q;
      if (q <= 0) { SHOP.cart.delete(i); SHOP.added.delete(i); } else SHOP.cart.set(i, q);
      if (SHOP.cart.size === 0) goStep(1); else renderShop();
    } else if (t.dataset.oos !== undefined) { e.preventDefault(); const i = +t.dataset.oos; SHOP.oos = SHOP.oos === i ? -1 : i; renderShop(); }
    else if (t.dataset.swap !== undefined) {
      const j = +t.dataset.swap, i = +t.dataset.from, q = SHOP.cart.get(i) || 1;
      SHOP.cart.delete(i); SHOP.cart.set(j, q); SHOP.added.add(j); SHOP.oos = -1; renderShop();
    }
    else if (t.id === 'toStep2') goStep(2);
    else if (t.id === 'toStep3') goStep(3);
    else if (t.id === 'backShop') goStep(1);
    else if (t.id === 'back2') goStep(2);
    else if (t.id === 'restart') { SHOP.cart.clear(); SHOP.added.clear(); SHOP.deals.clear(); SHOP.dept = -1; SHOP.q = ''; goStep(1); }
    else if (t.id === 'shopCartBtn') { if (SHOP.cart.size >= 2) goStep(2); }
  });
  renderShop();
}
