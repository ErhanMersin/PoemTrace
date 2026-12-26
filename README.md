# PoemTrace

Şiirlerinin farklı hallerini ağaç yapısında tutan küçük bir telefon uygulaması. Bir kıtanın başka bir halini denerken eski hali kaybolmaz.

- **Versiyon al** dediğinde şiirin o anki hali bir isimle saklanır. Saklanan metin bir daha değişmez.
- Şiirin üstündeki ağaç soldan sağa akar. Bir noktaya dokununca o versiyona geçersin, yarım kalan yazın eskisinde bekler.
- İki parmakla ağacı büyütüp küçültürsün, büyüyünce versiyon adları görünür.
- Dalların sırasını **Ağaç** ekranında **Düzenle**'ye basıp sürükleyerek değiştirirsin.
- Eski bir versiyona geçip yeni versiyon alırsan ağaçta yeni bir dal açılır.
- Bir versiyonda yaptığın değişikliği **Başka versiyonlara da uygula** ile öbür dallara taşıyabilirsin. Seçtiklerinin yeni versiyonları birlikte alınır, eskileri değişmez.
- İnternetsiz çalışır. Hesap açmak gerekmez, şiirlerin hiçbir yere gönderilmez, yalnızca kullandığın cihazda durur.
- Her cihazın kendi ayrı kopyası vardır. Bilgisayarda açtığında telefondaki şiirler görünmez; görmek için telefonda aldığın yedeği orada yüklemen gerekir.

## Telefona kurulum

Uygulamanın adresi: https://erhanmersin.github.io/PoemTrace/

1. Adresi telefonda **Chrome** ile aç (internet yalnızca bu ilk açılışta gerekir).
2. Sağ üstteki menüye (üç nokta) dokun.
3. **Ana ekrana ekle** ya da **Uygulamayı yükle** seçeneğine dokun.

Bundan sonra ana ekrandaki simgeden açılır. Yeni bir sürüm çıktığında alt kenarda **Yeni sürüm hazır** yazar. **Yenile**'ye dokunduğunda ya da uygulamayı tümüyle kapatıp yeniden açtığında yeni sürüme geçilir. Uygulama sen kullanırken kendiliğinden yenilenmez.

## Yedek alma ve şiirleri taşıma

**Yedek al**

1. Şiir listesinde **Yedek al**'a dokun.
2. Dosyaya girecek şiirleri **Ekle** ile seç ya da **Hepsini ekle**'ye dokun, sonra alttaki düğmeyle yedekle.
3. Telefonun İndirilenler klasöründe `poemtrace-3-yedek-…json` gibi bir dosya gör. Sayı, içindeki şiir sayısıdır.
4. Uygulamaya dönüp **Dosya indi**'ye dokun.
5. Dosyayı telefonun dışında da bir yerde sakla, örneğin Google Drive'da.

Yedeğe versiyonlar girer, **versiyon alınmamış taslaklar girmez**. Önemli bir şey yazdıysan yedek almadan önce versiyon al.

**Geri yükle ya da başka cihaza taşı**

Dosyayı o cihaza aktar, uygulamayı aç, **Yedekten yükle**'ye dokun ve dosyayı seç. Dosyadaki her şiir yeni bir şiir olarak eklenir, cihazdaki şiirlere dokunulmaz. Aynı isimli bir şiir varsa gelenin adının sonuna (1) eklenir.

## Şiirler ne zaman silinir?

Şiirler Chrome'un bu uygulama için tuttuğu kayıtlarda durur.

- **Chrome'un site verilerini silmek** (ya da tarama verilerini temizlerken "Çerezler ve site verileri"ni seçmek) şiirleri de siler.
- **Chrome'un depolamasını temizlemek** ya da Chrome'u kaldırmak da siler.
- **Uygulamayı ana ekrandan kaldırmak** çoğu zaman kayıtları silmez. Ama kaldırırken "verileri de sil" gibi bir seçenek çıkar da işaretlersen şiirler gider. Buna güvenme, kaldırmadan önce yedek al.
- Gizli sekmede yazılanlar sekme kapanınca yok olur.

Silinen şiirler yalnızca yedek dosyasından geri gelir.

Şiirler ayrıca uygulamanın **site adresine** bağlıdır. Adres bir gün değişirse yeni adreste boş bir liste görürsün; şiirleri yedekle taşıman gerekir: eski adreste **Yedek al**, yeni adreste **Yedekten yükle**.

## Geliştirici notları

Node 24 ile:

```sh
npm install
npm run dev          # geliştirme sunucusu (service worker yalnızca derlemede vardır)
npm run build        # dist/ klasörüne derler
npm run preview      # derlenmiş halini sunar
npm run typecheck
npm test             # birim testleri (Vitest)
npx playwright install chromium   # bir kez
npm run e2e          # tarayıcı testleri (Playwright), önce kendisi derler
```

`dist/` HTTPS'li herhangi bir statik adrese, alt klasöre de konabilir. Simgelerin kaynağı `public/icon.svg`. Onu değiştirince `npm run icons` PNG'leri (kenara kadar dolu "maskable" ve Apple simgeleriyle) yeniden üretir; üretilenler depoya konur.

| Klasör | İçinde |
|---|---|
| `src/domain` | Türler, versiyon ağacı, satır farkı |
| `src/storage` | IndexedDB deposu |
| `src/backup` | Yedek biçimi, doğrulama, yeni şiir olarak yükleme |
| `src/ui` | Ekranlar, otomatik kayıt, tek pencere kilidi, güncelleme |
| `tests/unit`, `tests/e2e` | Testler |

### Yedek biçimi

UTF-8 bir JSON dosyası. Zamanlar milisaniye (`Date.now()`), kimlikler `crypto.randomUUID()`.

```json
{
  "app": "poemtrace",
  "schema": 1,
  "exportedAt": 1798275600000,
  "poems": [{ "id": "…", "title": "…", "titleUpdatedAt": 0, "createdAt": 0 }],
  "versions": [
    { "id": "…", "poemId": "…", "parentId": null, "name": "Ana hal", "nameUpdatedAt": 0, "text": "…", "createdAt": 0 }
  ]
}
```

Her şiirin versiyonları tek bir ağaçtır: `parentId` değeri `null` olan bir kök vardır, döngü ve eksik üst versiyon yoktur. Bozuk bir dosyanın hiçbir kısmı yüklenmez. Aynı kimlikli kayıtta başlık ya da ad farklıysa sonra değiştirilen kalır.
