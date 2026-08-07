# Sürüm Süreci

## Ortamlar

| Ortam | Supabase | OpenAI | RevenueCat | Sentry |
|---|---|---|---|---|
| development | local (`supabase start`) | dev key | test config | dev |
| staging | ayrı proje | ayrı proje | sandbox | staging |
| production | ayrı proje | ayrı proje | canlı | production |

Production anahtarları repoda tutulmaz; CI secret'ları ve Supabase ortam
değişkenleri kullanılır.

## Hesap silme ve veri saklama

`delete-account` ucu `auth.users` kaydını siler; public tablolar `on delete
cascade` ile temizlenir. Kullanıcıya bağlanamayan istatistikler (maliyet,
moderasyon, analitik) `user_id = null` ile anonimleştirilir — silinmez, çünkü
ürün sağlığı ölçümleri kişiye bağlı değildir.

İstemci ayrıca yerel önbelleği siler (`LocalDatabase.wipe()`). Çıkışta da aynı
temizlik yapılır: ortak kullanılan bir telefonda önceki kullanıcının hikâyesi
görünmemeli.

## PR kontrol listesi

- [ ] `npm test` yeşil (motor + içerik + simülasyon)
- [ ] `flutter analyze` ve `flutter test` yeşil
- [ ] Migration geri alınabilir mi? (`supabase db reset` temiz çalışıyor mu)
- [ ] Yeni tablo eklendiyse RLS açıldı mı ve policy'ler yazıldı mı?
- [ ] Prompt değiştiyse `PROMPT_VERSION` artırıldı mı ve eval seti geçti mi?
- [ ] Yayımlanmış hikâye içeriği değiştiyse `version` artırıldı mı?
- [ ] Yeni analitik olayı `contracts.json` ve `docs/analytics-events.md` içinde mi?

## İçerik yayınlama

1. `story_content/` altında düzenle
2. `npm run validate:content` — kırık referans / erken sır kontrolü
3. `npm run simulate` — çıkmaz sahne ve finalsiz yol kontrolü
4. `scripts/import_story_content.ts --env=staging`
5. Staging'de baştan sona bir oyun oyna
6. `status = 'published'` ve `published_at` ile yayına al

## Feature flag ile açılış

Riskli özellikler (`advanced_memory`, `premium_model_turns`) önce %10 ile açılır.
Sorun çıkarsa mağaza güncellemesi beklenmeden `feature_flags.enabled = false`
yapılır.

## Mağaza notları

Kullanıcı üretimli içerik açıldığında (Aşama 3) moderasyon, raporlama ve
engelleme mekanizmaları zorunludur. Yaş derecelendirmesi hesaplanırken AI
sohbet içeriğinin sıklığı da beyan edilir. MVP'de UGC yoktur — bu, bilinçli
bir kapsam kararıdır.
