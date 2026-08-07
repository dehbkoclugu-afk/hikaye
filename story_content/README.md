# Hikâye İçeriği

Bu klasör **koddan ayrıdır.** Yazar, Flutter veya TypeScript'e dokunmadan
karakter ekleyebilir, sahne düzenleyebilir, bir sırrın açılma koşulunu
değiştirebilir. İçeriği Dart sınıflarının içine gömseydik her metin
değişikliğinde uygulama derlemek gerekirdi.

## Yapı

```
stories/<hikaye-adi>/
├── story.json          meta, bölümler, finaller, lokalizasyon
├── secrets.json        sırlar ve açılma koşulları
├── characters/*.json   karakterler, bildikleri, davranış kuralları
└── scenes/*.json       sahneler ve beat'ler
```

## Yazarken çalıştırın

```bash
npm run validate:content   # kırık referans, ulaşılamayan sahne, erken sır
npm run simulate           # çıkmaz sahne, finalsiz yol, KAPSAM raporu
```

Şema (`schemas/scene.schema.json`) editörde yazım hatalarını anında gösterir,
ama **anlamsal** hataları yakalamaz. Yayına çıkmadan önce ikisini de koşun.

## Yazarken en sık yapılan üç hata

Üçü de bu repoda gerçekten yapıldı ve araçlar tarafından yakalandı:

1. **Sahnede olmayan karaktere anı vermek.** `visibilityScope` yalnızca
   `player` ve o sahnedeki karakterleri içerebilir. Aksi hâlde karakter
   görmediği bir olayı bilir.

2. **Bir sırrı her sahnede yasaklamak.** `forbiddenReveals` listesine her
   sahnede eklenen sır hiç açılamaz; ona bağlı final de ulaşılmaz olur.
   Sırrın açılabileceği en az bir sahne bırakın.

3. **Aynı sahnede eşit öncelikli beat'ler.** Hangisinin seçileceğine dizi
   sırası karar verir. Birbirini dışlayan rota beat'lerinde bu, bir dalın
   hiç oynanmaması demektir — önceliği farklılaştırın ve rota seçimini
   metriğe bağlayın (oyuncunun davranışı karar versin).

## Kapsam

`npm run simulate` yalnızca hata değil, **kapsam** da raporlar: hangi sahneler
hiç oynanmadı, hangi finallere ulaşılmadı. "0 sorun" tek başına yanıltıcıdır —
simülasyon uğramadığı dalda hata bulamaz.
