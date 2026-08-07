# Mimari

## Katmanlar

```
Flutter (apps/mobile)
  presentation  → ekran çizer, controller'a olay iletir. Supabase sorgusu YOK.
  controller    → tüm karar mantığı (Riverpod AsyncNotifier)
  domain        → saf iş modeli; Flutter/Supabase/OpenAI bilmez
  data          → DTO ↔ domain dönüşümü, Supabase çağrıları
        │
        │ Supabase JWT
        ▼
Supabase Edge Functions (Deno)
  http.ts            → auth, CORS, rate limit, hata modeli
  context-loader.ts  → oturum + içerik + hafıza tek yükleme
  story-engine/      → SAF TypeScript, deterministik, test edilebilir
  ai/                → OpenAI adaptörü, şema, moderasyon, model routing
  prompts/           → katmanlı prompt üretimi
        ▼
PostgreSQL + RLS + Storage + pgmq
```

`story-engine/` altındaki hiçbir modülün Deno, Supabase veya ağ bağımlılığı
yoktur. Bu yüzden testleri Node ile bağımlılıksız çalışır ve motor mantığı
altyapıdan bağımsız olarak doğrulanabilir.

## Neden ayrı bir Node.js sunucusu yok?

İlk aşamada gerekmiyor. Edge Functions kullanıcı JWT'sini doğrulayabiliyor,
dış servislere güvenli bağlanabiliyor ve webhook karşılayabiliyor. Uzun süren
işler (embedding üretimi, hafıza sıkıştırma, özetleme) fonksiyon içinde değil
`pgmq` kuyruğunda çalışır.

Bu sınır aşıldığında (canlı sesli arama, görsel üretim kuyruğu, yazar paneli)
ayrı bir servis eklenir — motor saf TypeScript olduğu için taşınabilir.

## Güvenlik sınırları

| Kural | Nerede uygulanır |
|---|---|
| OpenAI anahtarı istemcide bulunmaz | yalnızca Edge Function ortamı |
| İstemci oyun state'ini yazamaz | RLS: SELECT policy var, INSERT/UPDATE yok |
| Spoiler içerik istemciye gitmez | `story_beats`, `story_secrets`, `scenes.director_config` policy'siz |
| Erişim istemciye güvenilerek verilmez | `entitlement_snapshots` yalnızca webhook ile değişir |
| Kristal bakiyesi istemciden değişmez | `spend_crystals` / `credit_crystals` SECURITY DEFINER |
| Aynı webhook iki kez işlenmez | `processed_webhooks` primary key |
| Aynı mesaj iki kez üretilmez | `story_turns(session_id, idempotency_key)` unique |

## Gizlilik

Canonical konuşma durumu **bizim** Postgres'imizdedir. OpenAI çağrılarında
`store: false` gönderilir. Kullanıcı; tüm hikâye geçmişini silebilir, tek bir
anıyı düzeltebilir veya unutturabilir (`correct_memory`), hesabını silebilir.

Analitiğe kullanıcının serbest metni **asla** gönderilmez — yalnızca olay adı,
girdi türü ve gecikme kovası gider (`docs/analytics-events.md`).

## Offline davranışı

Tam AI hikâyesi çevrimdışı çalışmaz. Önbelleğe alınan: önceki mesajlar, kapaklar,
karakter portreleri, Hikâye Defteri, mevcut session state, son doğrulanmış
satın alma durumu.

Offline yazılan mesaj `MessageStatus.queued` olarak durur ve **otomatik
gönderilmez** — arada state değişmiş olabilir. Kullanıcıya "Mesajın henüz
gönderilmedi. Şimdi gönder?" sorulur.
