# =====================================================================
#  3D WEB SİTESİ İÇİN VERİ DIŞA AKTARMA
#  Gerçek Instacart ağından (graph.pkl) sitenin okuyacağı ag.json dosyasını üretir.
#  Çalışma süresi: yaklaşık 10-15 dakika (3D yerleşim ve arasındalık hesabı).
#  Sonuç: Drive'da instacart_proje/site/ag.json + tarayıcıya otomatik indirme.
# =====================================================================
import os, json, time, pickle
import numpy as np, pandas as pd, networkx as nx, scipy.sparse as sp
from scipy.sparse.csgraph import connected_components
try:
    from google.colab import drive; drive.mount('/content/drive')
except Exception:
    pass

VERI   = "/content/drive/MyDrive/instacart_proje/data/clean"   # graph.pkl'in olduğu klasör
CIKTI  = "/content/drive/MyDrive/instacart_proje/site"          # ag.json buraya kaydedilir
ZAMAN  = True        # topluluklarin saat/gün profilleri (ham veriyi kagglehub ile açar)
N_SIPARIS = 3214874  # Hücre 2'deki sipariş sayısı (ZAMAN=True ise yeniden hesaplanır)
os.makedirs(CIKTI, exist_ok=True)
t0 = time.time()
def adim(msg): print(f"[{time.time()-t0:6.0f} sn] {msg}", flush=True)

# ---------- 1) Graf ve temel diziler ----------
G = pickle.load(open(f"{VERI}/graph.pkl", "rb"))
dugum = list(G.nodes); ix = {u: i for i, u in enumerate(dugum)}; n = len(dugum)
na = lambda k: [G.nodes[u][k] for u in dugum]
depts  = sorted(set(na("department"))); d_ix = {d: i for i, d in enumerate(depts)}
aisles = sorted(set(na("aisle")));      a_ix = {a: i for i, a in enumerate(aisles)}
dep = np.array([d_ix[d] for d in na("department")])
ES, ET, EW, EL = [], [], [], []
for u, v, d in G.edges(data=True):
    ES.append(ix[u]); ET.append(ix[v]); EW.append(int(d["weight"])); EL.append(float(d["lift"]))
ES, ET, EW, EL = map(np.array, (ES, ET, EW, EL)); m = len(ES)
adim(f"Graf yüklendi: {n} düğüm, {m} kenar")

# ---------- 2) Bileşenler ----------
bil = sorted(nx.connected_components(G), key=len, reverse=True)
comp = np.zeros(n, int)
for k, c in enumerate(bil):
    for u in c: comp[ix[u]] = k

# ---------- 3) Merkezilik (Kişi 3 ile aynı parametreler) ----------
derece = np.array([G.degree(u) for u in dugum])
guc    = np.array([G.degree(u, weight="weight") for u in dugum], float)
pr     = nx.pagerank(G, weight="weight"); pr = np.array([pr[u] for u in dugum])
adim("PageRank tamam, arasındalık hesaplanıyor (birkaç dakika)...")
bc = nx.betweenness_centrality(G, k=300, weight="distance", seed=42); bc = np.array([bc[u] for u in dugum])
dis = np.zeros(n)
np.add.at(dis, ES, EW * (dep[ES] != dep[ET])); np.add.at(dis, ET, EW * (dep[ES] != dep[ET]))
dis_oran = dis / guc
adim("Merkezilik tamam")

# ---------- 4) Topluluklar (Kişi 5 ile aynı parametreler) ----------
koms = sorted(nx.community.louvain_communities(G, weight="weight", seed=42), key=len, reverse=True)
modul = nx.community.modularity(G, koms, weight="weight")
kom = np.zeros(n, int)
for k, c in enumerate(koms):
    for u in c: kom[ix[u]] = k
K = len(koms)
adim(f"Louvain: {K} topluluk, modülerlik {modul:.3f}")

# ---------- 5) 3D yerleşimler ----------
def olcekle(P, r=100.0):
    P = P - P.mean(0); return P * (r / np.percentile(np.linalg.norm(P, axis=1), 95))
adim("Evre 1 yerleşimi (kuvvet yönelimli 3D) hesaplanıyor...")
p1 = nx.spring_layout(G, dim=3, seed=42, iterations=50)
P1 = olcekle(np.array([p1[u] for u in dugum]))
adim("Evre 5 yerleşimi (topluluk kümeleri) hesaplanıyor...")
CG = nx.Graph()
CG.add_nodes_from(range(K))
for s, t, w in zip(kom[ES], kom[ET], EW):
    if s != t: CG.add_edge(s, t, weight=CG.get_edge_data(s, t, {"weight": 0})["weight"] + w)
pc = nx.spring_layout(CG, dim=3, seed=42, weight="weight", iterations=200)
PC = olcekle(np.array([pc[k] for k in range(K)]), 110)
R = 4 + 1.1 * np.sqrt(np.array([len(c) for c in koms], float))   # topluluk küresinin yarıçapı
for _ in range(400):                                               # küreler çakışmasın
    hareket = False
    for a in range(K):
        d = PC - PC[a]; uz = np.linalg.norm(d, axis=1); gerek = (R + R[a]) * 1.3 + 4
        ov = uz < gerek; ov[a] = False
        if ov.any():
            it = (gerek[ov] - uz[ov]) / 2; yon = d[ov] / (uz[ov][:, None] + 1e-9)
            PC[ov] += yon * it[:, None] * 0.5; PC[a] -= (yon * it[:, None] * 0.5).sum(0) / ov.sum()
            hareket = True
    if not hareket: break
P5 = np.zeros((n, 3))
for k, c in enumerate(koms):
    idxs = [ix[u] for u in c]
    if len(c) > 2:
        pl = nx.spring_layout(G.subgraph(c), dim=3, seed=42, iterations=40)
        L = np.array([pl[u] for u in c]); L = L - L.mean(0)
        L = L / (np.percentile(np.linalg.norm(L, axis=1), 95) + 1e-9)
    else:
        L = np.random.default_rng(k).normal(0, 0.3, (len(c), 3))
    P5[idxs] = PC[k] + L * R[k] * 0.85
P5 = olcekle(P5, 120)
adim("Yerleşimler tamam")

# ---------- 6) Eşik tablosu (Kişi 2) ----------
esikler = [100, 150, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000, 20000]
esik_tab = []
for T in esikler:
    msk = EW >= T
    M = sp.coo_matrix((np.ones(msk.sum()), (ES[msk], ET[msk])), shape=(n, n))
    _, lab = connected_components(M, directed=False)
    dev = np.bincount(lab).max() if msk.sum() else 1
    esik_tab.append({"t": T, "kenar": int(msk.sum()), "dev": round(float(dev / n), 4)})

# ---------- 7) Tamamlayıcılar ve ikameler (Kişi 4) ----------
aday = np.where(EW >= 200)[0]
tamam = aday[np.argsort(-EL[aday])][:150].tolist()
hacim = np.argsort(-EW)[:60].tolist()
adim("İkame adayları (Jaccard) hesaplanıyor...")
A = sp.coo_matrix((np.ones(2 * m, np.float32), (np.r_[ES, ET], np.r_[ET, ES])), shape=(n, n)).tocsr()
C = (A @ A.T).toarray()
J = C / (derece[:, None] + derece[None, :] - C + 1e-9)
J[A.toarray() > 0] = 0; np.fill_diagonal(J, 0)
J[derece < 10, :] = 0; J[:, derece < 10] = 0
J = np.triu(J, 1)
flat = np.argpartition(J.ravel(), -300)[-300:]
ia, ib = np.unravel_index(flat, J.shape)
o = np.argsort(-J[ia, ib]); ia, ib = ia[o], ib[o]
aisle_arr = np.array([a_ix[a] for a in na("aisle")])
ikame = [[int(a), int(b), round(float(J[a, b]), 3), int(aisle_arr[a] == aisle_arr[b])] for a, b in zip(ia, ib)]
del C, J, A
koprular = [int(i) for i in np.argsort(-bc) if dis_oran[i] > 0.5][:25]
adim("Tamamlayıcı ve ikameler tamam")

# ---------- 8) Topluluk zaman profilleri (Kişi 5) ----------
sat = np.array(na("siparis_sayisi"), float)
saat = np.zeros((K, 24)); gun = np.zeros((K, 7)); saat_all = np.zeros(24); gun_all = np.zeros(7)
if ZAMAN:
    import kagglehub
    path = kagglehub.dataset_download("psparks/instacart-market-basket-analysis")
    od = pd.read_csv(f"{path}/orders.csv", usecols=["order_id", "order_dow", "order_hour_of_day"],
                     dtype={"order_id": "int32", "order_dow": "int8", "order_hour_of_day": "int8"})
    hr = np.zeros(od.order_id.max() + 1, np.int8); hr[od.order_id.values] = od.order_hour_of_day.values
    dw = np.zeros(od.order_id.max() + 1, np.int8); dw[od.order_id.values] = od.order_dow.values
    op = pd.read_csv(f"{path}/order_products__prior.csv", usecols=["order_id", "product_id"], dtype="int32")
    N_SIPARIS = int(op.order_id.nunique())
    pk = -np.ones(max(op.product_id.max(), max(dugum)) + 1, np.int32)
    pk[np.array(dugum)] = kom
    k_ = pk[op.product_id.values]; msk = k_ >= 0
    oid = op.order_id.values[msk]; k_ = k_[msk]
    saat = np.bincount(k_ * 24 + hr[oid], minlength=K * 24).reshape(K, 24)
    gun = np.bincount(k_ * 7 + dw[oid], minlength=K * 7).reshape(K, 7)
    u_oid = np.unique(op.order_id.values)
    saat_all = np.bincount(hr[u_oid], minlength=24); gun_all = np.bincount(dw[u_oid], minlength=7)
    del op, od
    adim("Zaman profilleri tamam")

# ---------- 9) Topluluk özetleri ----------
toplam_satis = sat.sum()
names = np.array(na("product_name"), dtype=object)
reo = np.array(na("tekrar_orani"), float)
topluluklar = []
for k in range(K):
    ii = np.where(kom == k)[0]
    dd = pd.Series(dep[ii]).value_counts(); aa = pd.Series(aisle_arr[ii]).value_counts()
    top = ii[np.argsort(-sat[ii])][:6]
    topluluklar.append({
        "boyut": int(len(ii)), "dept": int(dd.index[0]), "dept_pay": round(float(dd.iloc[0] / len(ii)), 3),
        "aisle": int(aa.index[0]), "top": [int(i) for i in top],
        "tekrar": round(float(reo[ii].mean()), 3), "satis_pay": round(float(sat[ii].sum() / toplam_satis), 4),
        "saat": [int(x) for x in saat[k]], "gun": [int(x) for x in gun[k]]})

# ---------- 10) Departman tablosu ve özet ----------
dt = []
for i, d in enumerate(depts):
    ii = dep == i
    dt.append({"d": i, "n": int(ii.sum()), "satis": int(sat[ii].sum())})
meta = {
    "siparis": N_SIPARIS, "dugum": n, "kenar": m, "yogunluk": round(2 * m / (n * (n - 1)), 5),
    "ort_derece": round(2 * m / n, 2), "bilesen": len(bil), "dev_bilesen": len(bil[0]),
    "w_ort": round(float(EW.mean()), 1), "w_medyan": float(np.median(EW)), "w_max": int(EW.max()),
    "lift_ort": round(float(EL.mean()), 2), "esik": int(EW.min()), "topluluk": K,
    "modularite": round(float(modul), 4), "kumelenme": round(float(nx.average_clustering(G)), 4),
    "olusturma": time.strftime("%Y-%m-%d")}

r = lambda a, k=2: [round(float(x), k) for x in a]
veri = {
    "meta": meta, "depts": depts, "aisles": aisles,
    "nodes": {"id": [int(u) for u in dugum], "name": list(names), "dept": dep.tolist(), "aisle": aisle_arr.tolist(),
              "sales": sat.astype(int).tolist(), "reorder": r(reo, 3), "cart": r(na("sepet_sirasi"), 2),
              "deg": derece.tolist(), "str": guc.astype(int).tolist(),
              "pr": [float(f"{x:.4g}") for x in pr], "btw": [float(f"{x:.4g}") for x in bc],
              "ext": r(dis_oran, 3), "comm": kom.tolist(), "comp": comp.tolist(),
              "p1": r(P1.ravel(), 1), "p5": r(P5.ravel(), 1)},
    "edges": None,
    "esik_tablosu": esik_tab, "tamamlayici": tamam, "hacim": hacim, "ikame": ikame, "kopru": koprular,
    "topluluklar": topluluklar, "saat_all": [int(x) for x in saat_all], "gun_all": [int(x) for x in gun_all],
    "dept_tablosu": dt}
# Kenarlar: kayıpsız sıkıştırılmış biçim (site açılışta s, t ve lift'i birebir geri hesaplar)
_es, _et = np.asarray(ES), np.asarray(ET)
_sirali = bool(np.all((_es[1:] > _es[:-1]) | ((_es[1:] == _es[:-1]) & (_et[1:] > _et[:-1]))))
if _sirali:
    _td = _et - np.where(np.r_[False, _es[1:] == _es[:-1]], np.r_[0, _et[:-1]], _es)
    veri["edges"] = {"sn": np.bincount(_es, minlength=len(dugum)).tolist(), "td": _td.tolist(), "w": EW.tolist()}
    meta["format"] = 2
else:
    veri["edges"] = {"s": ES.tolist(), "t": ET.tolist(), "w": EW.tolist(), "lift": r(EL, 2)}
yol = f"{CIKTI}/ag.json"
json.dump(veri, open(yol, "w"), ensure_ascii=False, separators=(",", ":"))
adim(f"Kaydedildi: {yol} ({os.path.getsize(yol)/1e6:.1f} MB)")
try:
    from google.colab import files; files.download(yol)
except Exception:
    pass
