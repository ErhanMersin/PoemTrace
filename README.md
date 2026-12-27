# PoemTrace

Şiirlerinin farklı hallerini ağaç yapısında tutan, telefona kurulabilen küçük bir uygulama.

**Uygulama:** https://erhanmersin.github.io/PoemTrace/

<img src="docs/ekran.png" alt="Şiir ekranı: üstte versiyon ağacı, altında şiirin metni" width="280">

## Neden var?

Bir şiiri değiştirirken eski hali çoğu zaman kaybolur ya da notların arasında "son hali", "son hali 2" diye çoğalır. PoemTrace her hali bir versiyon olarak saklar ve hangisinin hangisinden çıktığını ağaçta gösterir. Bir kıtanın başka bir halini rahatça denersin, beğenmezsen eskisi yerinde durur.

## Neler yapar?

- **Versiyon alma:** Şiirin o anki halini bir isimle saklar. Saklanan metin bir daha değişmez.
- **Dallanma:** Eski bir versiyona geçip yeni versiyon alırsan ağaçta yeni bir dal açılır.
- **Şiirin üstünde ağaç:** Bir noktaya dokununca o versiyona geçersin, yarım kalan yazın eskisinde bekler. İki parmakla büyütünce versiyon adları görünür.
- **Dalları sıralama:** **Ağaç** ekranında **Düzenle**'ye basıp dalları sürüklersin.
- **Kıyaslama:** **Ağaç** ekranında **Kıyasla**'ya basıp iki versiyon seçersin. İlk seçtiğin önceki, ikincisi sonraki sayılır ve aralarındaki fark satır satır görünür.
- **Değişikliği taşıma:** Bir versiyondaki değişikliği **Başka versiyonlara da uygula** ile öbür dallara taşırsın. Seçtiklerinin yeni versiyonları birlikte alınır, eskileri değişmez.
- **Yedek:** Seçtiğin şiirleri bir dosyaya yazar, o dosyadan geri yükler.
- **İnternetsiz çalışma:** İlk açılıştan sonra internet gerekmez.

Hesap yoktur. Şiirler hiçbir yere gönderilmez, yalnızca kullandığın cihazda durur. Bu yüzden her cihazın kendi ayrı kopyası vardır: telefondaki şiirleri bilgisayarda görmek için yedek dosyasını orada yüklemen gerekir.

## Kurulum

Android'de:

1. [Uygulamanın adresini](https://erhanmersin.github.io/PoemTrace/) **Chrome** ile aç.
2. Sağ üstteki menüye (üç nokta) dokun.
3. **Ana ekrana ekle** ya da **Uygulamayı yükle** seçeneğine dokun.

Bundan sonra ana ekrandaki simgeden açılır. Bilgisayarda kurmadan, aynı adresten kullanabilirsin.

Yeni bir sürüm çıktığında alt kenarda **Yeni sürüm hazır** yazar. **Yenile**'ye dokununca ya da uygulamayı tümüyle kapatıp yeniden açınca yeni sürüme geçilir. Uygulama sen yazarken kendiliğinden yenilenmez.

## Yedek alma ve geri yükleme

**Yedek almak için**

1. Şiir listesinde **Yedek al**'a dokun.
2. Dosyaya girecek şiirleri **Ekle** ile seç ya da **Hepsini ekle**'ye dokun, sonra yedekleme düğmesine bas.
3. İndirilenler klasöründe `poemtrace-3-yedek-….json` gibi bir dosya gör. Sayı, içindeki şiir sayısıdır.
4. Uygulamaya dönüp **Dosya indi**'ye dokun.
5. Dosyayı telefonun dışında da bir yerde sakla.

Yedeğe versiyonlar girer, **versiyon alınmamış taslaklar girmez**.

**Geri yüklemek ya da başka cihaza taşımak için** dosyayı o cihaza aktar, **Yedekten yükle**'ye dokun ve dosyayı seç. Her şiir yeni bir şiir olarak eklenir, cihazdakilere dokunulmaz. Aynı isimli bir şiir varsa gelenin adının sonuna (1) eklenir.

## Şiirler ne zaman silinir?

Şiirler tarayıcının bu adres için tuttuğu kayıtlarda durur. Şunlar onları da siler:

- Chrome'un site verilerini ya da depolamasını temizlemek,
- Chrome'u kaldırmak,
- uygulamayı kaldırırken verileri de silmeyi seçmek.

Gizli sekmede yazılanlar sekme kapanınca yok olur. Uygulamanın adresi değişirse yeni adres boş bir listeyle açılır. Silinen şiirler yalnızca yedek dosyasından geri gelir, bu yüzden düzenli yedek al.

## Kullanılan teknolojiler

PoemTrace bir PWA'dır (Progressive Web App): tarayıcıda çalışan ama telefona uygulama gibi kurulabilen bir site. Sunucusu yoktur, yalnızca durağan dosyalardan oluşur.

| Teknoloji | Ne için |
|---|---|
| [TypeScript](https://www.typescriptlang.org/) | Bütün kod |
| [Preact](https://preactjs.com/) | Ekranlar |
| [Vite](https://vite.dev/) | Geliştirme sunucusu ve derleme |
| IndexedDB, [idb](https://github.com/jakearchibald/idb) ile | Şiirleri cihazda saklama |
| [jsdiff](https://github.com/kpdecker/jsdiff) | Versiyonlar arasındaki farkı bulma |
| [vite-plugin-pwa](https://vite-pwa-org.netlify.app/) | Kurulabilme, internetsiz çalışma, güncelleme |
| [Vitest](https://vitest.dev/) ve [Playwright](https://playwright.dev/) | Birim ve tarayıcı testleri |
| GitHub Actions ve GitHub Pages | Test edip yayınlama |

Yazı tipleri Alegreya ve Alegreya Sans (SIL Open Font License 1.1), [Fontsource](https://fontsource.org/) üzerinden projeye dahildir.

## Geliştirme

Node 24 ile:

```sh
git clone https://github.com/ErhanMersin/PoemTrace.git
cd PoemTrace
npm install
npm run dev
```

| Komut | Ne yapar |
|---|---|
| `npm run dev` | Geliştirme sunucusunu açar (service worker yalnızca derlemede vardır) |
| `npm run build` | `dist/` klasörüne derler |
| `npm run preview` | Derlenmiş halini sunar |
| `npm run typecheck` | Tipleri denetler |
| `npm test` | Birim testlerini çalıştırır |
| `npm run e2e` | Derleyip tarayıcı testlerini çalıştırır, önce bir kez `npx playwright install chromium` gerekir |
| `npm run icons` | `public/icon.svg` değişince PNG simgeleri yeniden üretir |

| Klasör | İçinde |
|---|---|
| `src/domain` | Türler, versiyon ağacı, satır farkı, değişikliği dallara taşıma |
| `src/storage` | IndexedDB deposu |
| `src/backup` | Yedek biçimi, doğrulama, yeni şiir olarak yükleme |
| `src/ui` | Ekranlar, otomatik kayıt, tek pencere kilidi, güncelleme |
| `tests/unit`, `tests/e2e` | Testler |

`main` dalına gönderilen her değişiklik denetlenip GitHub Pages'te yayınlanır. `dist/` HTTPS'li başka bir durağan adrese, alt klasöre de konabilir.

### Yedek biçimi

UTF-8 bir JSON dosyası. Zamanlar milisaniyedir (`Date.now()`), kimlikler `crypto.randomUUID()` ile üretilir.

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

Her şiirin versiyonları tek bir ağaçtır: `parentId` değeri `null` olan bir kök vardır, döngü ve eksik üst versiyon yoktur. Dalları sıralanmış versiyonlarda ayrıca `"rank": { "position": 0, "updatedAt": 0 }` bulunur. Bozuk bir dosyanın hiçbir kısmı yüklenmez.

## Lisans

[MIT](LICENSE). Yazı tipleri kendi lisanslarıyla gelir (SIL Open Font License 1.1).
