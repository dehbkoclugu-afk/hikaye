# Sürüm Süreci

## Ortamlar

| Ortam | Supabase | OpenAI | RevenueCat | Sentry |
|---|---|---|---|---|
| development | local (`supabase start`) | dev key | test config | dev |
| staging | ayrı proje | ayrı proje | sandbox | staging |
| production | ayrı proje | ayrı proje | canlı | production |

Production anahtarları repoda tutulmaz; CI secret'ları ve Supabase ortam
değişkenleri kullanılır.

`deploy-supabase` workflow'u staging/production GitHub Environment seçilerek
elle başlatılır. Her environment şu secret'ları taşır: `SUPABASE_ACCESS_TOKEN`,
`SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_REF`, `SUPABASE_URL`,
`SUPABASE_SERVICE_ROLE_KEY` ve `OPENAI_API_KEY`. Staging ayrıca canlı E2E smoke
testi için `SUPABASE_ANON_KEY` taşır. `REVENUECAT_WEBHOOK_SECRET`, webhook gerçek
ortamda etkinleştirildiğinde aynı environment'a eklenir. Production environment'ına
GitHub deployment approval kuralı eklenir; kod tarafında ayrı bir bypass yoktur.

OpenAI model seçimi GitHub Environment variable'larıyla override edilebilir:
`OPENAI_MODEL_ECONOMY`, `OPENAI_MODEL_STANDARD`, `OPENAI_MODEL_PREMIUM`. Variable
verilmezse doğrulanmış staging varsayılanları sırasıyla `gpt-5.6-luna`,
`gpt-5.6-terra` ve `gpt-5.6-sol` olur. Standart API token maliyetlerinin telemetry
varsayılanları da bu üçlüyle eşleştirilmiştir; model override ediliyorsa
`OPENAI_COST_<TIER>_IN`, `OPENAI_COST_<TIER>_OUT` ve
`OPENAI_COST_<TIER>_CACHED` değerleri de birlikte güncellenmelidir.

Deploy migration'ları uygular, doğrulanmış hikâye içeriğini idempotent biçimde
import eder, OpenAI runtime config'ini `supabase secrets set` ile hedef projeye
senkronlar ve Edge Function'ları yayınlar. Böylece aynı API key/model config'inin
GitHub ve Supabase panellerine iki kez elle girilmesi gerekmez. `staging-e2e`
workflow'u geçici bir kullanıcıyla gerçek `story-start → story-turn` turu çalıştırır
ve kullanıcıyı koşu sonunda siler.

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
- [ ] Android native build smoke yeşil
- [ ] iOS simulator build smoke yeşil
- [ ] Migration geri alınabilir mi? (`supabase db reset` temiz çalışıyor mu)
- [ ] Yeni tablo eklendiyse RLS açıldı mı ve policy'ler yazıldı mı?
- [ ] Prompt değiştiyse `PROMPT_VERSION` artırıldı mı ve eval seti geçti mi?
- [ ] Yayımlanmış hikâye içeriği değiştiyse `version` artırıldı mı?
- [ ] Yeni analitik olayı `contracts.json` ve `docs/analytics-events.md` içinde mi?

## İçerik yayınlama

1. `story_content/` altında düzenle
2. `npm run validate:content` — kırık referans / erken sır kontrolü
3. `npm run simulate` — çıkmaz sahne ve finalsiz yol kontrolü
4. `deploy-supabase` ile staging'e gönder (import otomatik)
5. `staging-e2e` canlı tur smoke testini geçir
6. Staging'de baştan sona ürün kabul turu yap

## Feature flag ile açılış

Riskli özellikler (`advanced_memory`, `premium_model_turns`) önce %10 ile açılır.
Sorun çıkarsa mağaza güncellemesi beklenmeden `feature_flags.enabled = false`
yapılır.

## Mağaza notları

Kullanıcı üretimli içerik açıldığında (Aşama 3) moderasyon, raporlama ve
engelleme mekanizmaları zorunludur. Yaş derecelendirmesi hesaplanırken AI
sohbet içeriğinin sıklığı da beyan edilir. MVP'de UGC yoktur — bu, bilinçli
bir kapsam kararıdır.
