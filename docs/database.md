# Veri Modeli

Tablolar dört gruba ayrılır.

## 1. Kullanıcı
`profiles`, `player_profiles`

`player_profiles.boundaries` ürünün güvenlik sözleşmesidir ve doğrudan prompt'a
girer: romantizm hızı, kıskançlık yoğunluğu, şiddet düzeyi, fade-to-black,
engellenen konular.

## 2. İçerik (yalnızca import scripti yazar)
`stories`, `story_localizations`, `characters`, `character_localizations`,
`episodes`, `scenes`, `story_beats`, `story_secrets`, `story_endings`

`stories(slug, version)` unique'tir. **Yayımlanmış içerik değiştirilmez**;
yeni sürüm yayımlanır. Oyuncunun oturumu `story_sessions.story_version` ile
kendi sürümüne sabitlenir, böylece devam eden hikâye bozulmaz.

`scenes.director_config`, `story_beats` ve `story_secrets` spoiler içerir ve
istemciye **hiç açılmaz** (RLS policy'si yoktur). İstemci sahne bilgisini
`scene_public` görünümünden okur.

## 3. Oyun
`story_sessions`, `story_turns`, `story_messages`, `relationship_states`,
`story_checkpoints`, `story_branches`, `episode_progress`

- `story_sessions.state_version` — optimistic concurrency (iki cihaz koruması)
- `story_turns(session_id, idempotency_key)` unique — çift üretim koruması
- `story_turns(session_id, turn_number)` unique — sıra bütünlüğü

## 4. Hafıza
`session_memories`, `memory_corrections`, `session_summaries`

`visibility_scope` (text[], GIN index) perspektif sınırının veri karşılığıdır.
Kullanıcı bir anıyı düzelttiğinde orijinal **silinmez**: `is_active = false` +
`superseded_by` ile izlenebilir kalır (`correct_memory` RPC).

## 5. Ticaret ve gözlem
`wallets`, `wallet_transactions`, `entitlement_snapshots`, `processed_webhooks`,
`usage_counters`, `analytics_events`, `ai_usage_logs`, `moderation_events`,
`canon_reports`, `feature_flags`

Kristal bakiyesi yalnızca `spend_crystals` / `credit_crystals` (SECURITY
DEFINER) ile değişir. `wallet_transactions(source, external_transaction_id)`
unique olduğu için aynı satın alma iki kez kredilendirilmez.

## Kritik RPC'ler

| Fonksiyon | Görevi |
|---|---|
| `complete_story_turn(jsonb)` | Bir turn'ün tüm sonucunu tek transaction'da yazar; `FOR UPDATE` ile oturumu kilitler, `state_version` çakışmasını reddeder |
| `correct_memory(uuid, text, text)` | Kullanıcının hafıza düzeltmesi; geçmişi korur |
| `select_relevant_memories(...)` | Skorlu hafıza seçimi (ağırlıklar `memory-selector.ts` ile aynı) |
| `spend_crystals` / `credit_crystals` | Atomik bakiye + log |
| `consume_daily_quota` | Günlük ücretsiz mesaj ve rate limit sayacı |
