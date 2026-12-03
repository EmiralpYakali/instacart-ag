# Instacart Ürün Ağı · 3D Ağ Analizi

3,2 milyon gerçek Instacart siparişinden kurulan ürün ağının etkileşimli 3D görselleştirmesi ve proje sitesi.
Ağ Analizi dersi grup projesi.

## Klasör yapısı

```
index.html        Sayfa ve sekme içerikleri
css/style.css     Koyu tema
js/viewer.js      WebGL2 3D ağ görüntüleyici (dış kütüphane yok)
js/app.js         Evreler, paneller, arama, yol bulucu, sekme verileri
data/ag.json      Gerçek ağ verisi (Colab'daki dışa aktarma hücresi üretir)
```

## Veriyi güncelleme

1. Colab'da `colab_disa_aktar.py` içeriğini yeni bir hücreye yapıştırıp çalıştırın (10–20 dk).
2. Hücre `ag.json` dosyasını Drive'a (`instacart_proje/site/`) kaydeder ve tarayıcıya indirir.
3. Bu dosyayı depodaki `data/` klasörüne yükleyin (aynı adla, eskisinin üzerine).

## Yerelde açma

Sayfa veriyi `fetch` ile okuduğu için doğrudan çift tıklayarak açılmaz. Klasörde:

```
python -m http.server 8000
```

ve tarayıcıda `http://localhost:8000` adresini açın.

## Veri kaynağı

The Instacart Online Grocery Shopping Dataset 2017 (Kaggle: psparks/instacart-market-basket-analysis).
