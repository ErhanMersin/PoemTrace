# PoemTrace tasarımı

Tarih: 2026-12-26
Durum: Yaklaşım ve tasarım sohbette onaylandı. "Benim kararım" diye işaretlenenler sohbette konuşulmadı, itiraza açıktır.

## Amaç

Şiir yazan bir kişinin, Samsung Android telefonunda şiirlerinin farklı hallerini ağaç yapısında tutması. Bir kıtanın başka bir halini denerken eski hal kaybolmaz. Her versiyondan, dalların içindekiler dahil, yeni dal açılabilir.

Asıl iş versiyon kontrolüdür. Özellik sayısı bilerek az tutulur.

## Yaklaşımlar

| Yaklaşım | Artısı | Eksisi |
|---|---|---|
| **PWA (seçildi)** | Ana ekrana eklenir, internetsiz çalışır, kolay güncellenir, bilgisayarda da açılır | Chrome'un site verileri silinirse şiirler de gider, yedek şart |
| Kotlin Android uygulaması | Android'in otomatik yedeği, daha güvenli saklama | Bilgisayarda açılmaz, APK kurulumu ve güncellemesi zahmetli |
| Flutter / React Native | iPhone'da da çalışır | Gerekmeyen ek yük |

Cihazlar arası geçiş için iki yol konuşuldu: dosyayla taşıma ve Firebase ile otomatik senkronizasyon. **Dosyayla taşıma seçildi.** Asıl kullanım telefonda ve bu yol hesap ya da sunucu gerektirmiyor.

## Kavramlar

- **Şiir:** Başlığı ve bir versiyon ağacı vardır.
- **Versiyon:** Şiirin tamamının isimli bir kaydıdır. Metni hiç değişmez, ismi değiştirilebilir. Kök dışında her versiyonun bir üst versiyonu vardır.
- **Dal:** Ayrı bir kayıt türü değildir. Bir versiyondan ikinci bir versiyon alınınca dal oluşur, versiyonun adı dalın da adıdır.
- **Taslak:** Bir versiyonun üzerine yazılan, henüz versiyon alınmamış metindir.

```
Ana hal
├── 1. kıta, yeni giriş
│   ├── 2. kıta, kısa
│   └── 3. kıta, yağmurlu
└── 2 ve 3. kıta, farklı son
```

## Ekranlar ve davranış

### Şiir listesi
- Şiirler ve "Yeni şiir" düğmesi.
- "Yedek al" ve "Yedekten yükle".
- Şiir silme, onay sorarak. (Benim kararım)

### Yazma
- Şiirin tamamı tek bir metin alanındadır, başlık ayrıdır. Üstte hangi versiyonun üzerinde çalışıldığı yazar.
- Yazılanlar taslak olarak kendiliğinden saklanır.
- **Versiyon al:** İsim sorar, metnin tamamını bulunulan versiyonun altına kaydeder ve yeni versiyona geçer.
- İlk versiyon ağacın köküdür, önerilen adı "Ana hal". (Benim kararım)
- Metin üst versiyonla aynıysa "Versiyon al" pasiftir. (Benim kararım)
- Her versiyonun taslağı ayrıdır. Taslak varken başka versiyona geçilirse taslak kaybolmaz, geri dönünce yerindedir. (Benim kararım)

### Ağaç
- Bütün versiyonlar üst-alt ilişkisiyle görünür. Bulunulan versiyon ve taslağı olanlar işaretlidir.
- Bir düğüme dokununca o halin önizlemesi açılır, üst versiyona göre değişen satırlar renkli görünür.
- "Buradan devam et" o versiyona geçirir. Orada değişiklik yapıp versiyon almak yeni dal açar.
- Versiyonun adı buradan değiştirilir.

## Yedek ve dosyayla taşıma

- "Yedek al" bir seçim ekranı açar. Şiirler tek tek ya da "Hepsini ekle" ile eklenir ve tek dosya olarak iner. Dosyanın adında `poemtrace`ten hemen sonra şiir sayısı yazar. (Kullanıcının sonraki isteği)
- Dosyada her versiyonun kimliği, üst versiyonu, adı, metni ve tarihi bulunur, bu yüzden ağaç aynen geri kurulur.
- "Yedekten yükle" dosyadaki her şiiri yeni şiir olarak ekler. Aynı isimli şiir varsa gelenin sonuna (1) konur. Birleştirme, üstüne yazma, dal ekleme yoktur. (Kullanıcının sonraki isteği, önceki birleştirmenin yerine geçti)
- Bozuk ya da başka türden bir dosya seçilirse açık bir hata gösterilir, mevcut veriye dokunulmaz.
- Taslaklar yedeğe girmez. Yedek alırken versiyon alınmamış taslak varsa uygulama bunu söyler.
- Yedeği alınmamış 5 ya da daha çok versiyon biriktiyse liste ekranında küçük bir hatırlatma çıkar. (Sayı benim kararım)

## Kısıtlar

- Telefon ekranı önceliklidir, bilgisayar tarayıcısında da kullanılabilir olmalıdır.
- İlk açılıştan sonra internetsiz çalışır.
- Şiirler yalnızca cihazda durur, hiçbir sunucuya gönderilmez.
- Arayüz Türkçedir.
- Uygulama, tarayıcıdan verilerin kalıcı saklanmasını ister. Bu, kullanıcının site verilerini elle silmesine karşı korumaz.

## Kapsam dışı

- İki daldaki kıtaları otomatik birleştirme. Kopyala-yapıştır yeterlidir.
- Hesap, bulut, senkronizasyon. Kimlikler cihazlar arasında çakışmayacak şekilde üretildiği için sonradan eklenebilir.
- Tek bir versiyonu silme. (Benim kararım)
- Biçimlendirme, etiket, arama, paylaşım.

## Başarısızlık sayılacak durumlar

- Yazılan bir metnin ya da versiyonun kaybolması.
- Yedekten yüklemenin ağacı bozması ya da mevcut şiirlerin üzerine yazması.
- Versiyon almanın yazmayı bölecek kadar uzun sürmesi.

## Teknoloji

- TypeScript, IndexedDB, PWA (service worker ve manifest). Sohbette konuşuldu.
- Uygulama dosyaları ücretsiz ve HTTPS'li bir statik adreste durur. Adres yayınlama aşamasında kullanıcıyla kararlaştırılır, yayın onaysız yapılmaz.
- Derleme aracı, arayüz kütüphanesi, test araçları ve görsel tasarım uygulayana bırakıldı.
