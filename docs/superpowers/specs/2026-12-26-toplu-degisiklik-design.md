# Bir değişikliği başka versiyonlara uygulama

Tarih: 2026-12-26
Durum: Yaklaşım, ekran ve eşleştirme kuralları sohbette onaylandı. "Benim kararım" diye işaretlenenler sohbette konuşulmadı.

## Amaç

Birkaç dalda ortak olan bir yeri bir kez değiştirip, seçilen versiyonların hepsinden tek seferde yeni versiyon almak. Dalların kendi farkları kalır.

## Yaklaşımlar

| Yaklaşım | Artısı | Eksisi |
|---|---|---|
| **Yapılmış değişikliği taşıma (seçildi)** | Her zamanki gibi yazılır, dize ekleme ve çıkarma da taşınır | Dize harfi harfine aynı değilse bulunmaz |
| Bul ve değiştir | Dizelerin geri kalanı farklıyken de çalışır | Ekleme ve çıkarmada işe yaramaz, istenmeyen yeri değiştirebilir |

## Akış

1. Bir versiyonda değişiklik yapılır, "Versiyon al" denir.
2. O versiyonun önizlemesinde **Başka versiyonlara da uygula** düğmesi vardır. Üst versiyonu yoksa ya da uygulanacak başka versiyon yoksa düğme çıkmaz.
3. Ekran değişikliği, değişikliğin adını ve versiyonları gösterir. Uyan her versiyonun altında, orada değişecek dizeler komşularıyla birlikte baştan görünür; "Tamamı" şiirin bütününü açar. Yeri bulunamayan değişiklikler "uygulanmayacak" diye ayrıca yazar.
4. Seçilenlerin yeni versiyonları birlikte kaydedilir. Biri kaydedilemezse hiçbiri kaydedilmez.

## Kurallar

- Değişiklik, versiyon ile üst versiyonu arasındaki satır farkıdır.
- Yer satır numarasıyla değil, dizenin metni ve komşu dizelerle bulunur:
  - Değişen ya da silinen dize aynen aranır.
  - Eklenen dize, üstündeki ve altındaki dizenin arasına konur.
  - Dize birden çok yerde geçiyorsa komşularına bakılır. Emin olunamazsa dokunulmaz.
  - Eklenen dizenin komşularından yalnızca biri varsa onun yanına konur, versiyon seçili gelmez.
  - Değişikliklerin bir kısmı uyuyorsa versiyon seçili gelmez, elle seçilebilir.
- Satır sonundaki boşluklar eşleştirmede sayılmaz; telefon klavyesi bunları görünmeden ekler. (Benim kararım)
- Bir dizenin üst versiyondaki bütün tekrarları aynı biçimde değiştiyse, hedefteki tekrarları da değişir. (Benim kararım)
- Eski versiyonlar değişmez. Yeni versiyon hedefin altına, "hedefin adı · değişikliğin adı" ismiyle eklenir. Değişikliğin adı için önerilen, değişikliği taşıyan versiyonun adıdır. (Önerilen ad benim kararım)
- Baştan yalnızca altında versiyon olmayanlar seçilidir.
- Taslaklara dokunulmaz. Yeni versiyon kayıtlı metinden alınır, taslak eski versiyonda kalır.
- Bulunulan versiyon değişmez.
- Listede olmayanlar: değişikliği taşıyan versiyon, onun üst versiyonu (sonuç aynı metin olurdu) ve altındakiler (değişikliği zaten taşırlar). (Benim kararım)
- Aynı sonuç hedefin altında zaten varsa ikinci kez alınmaz. (Benim kararım)

## Kapsam dışı

- Birden çok şiire uygulama.
- Topluca alınan versiyonları topluca silme. Uygulamada versiyon silme yoktur, bu yüzden kaydetmeden önce yeni hali görmek önemlidir.
