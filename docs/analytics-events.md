# Analitik Sözleşmesi

**Kural: kullanıcının serbest metni asla analitiğe gönderilmez.** Gönderilen
her şey `properties` içinde yapılandırılmış, kişisel içerik barındırmayan
alanlardır.

## Olay adları (sabit)

```
app_opened                onboarding_started         onboarding_completed
story_impression          story_detail_opened        story_started
player_profile_created    scene_started              turn_sent
turn_completed            turn_failed                choice_selected
custom_input_used         director_control_used      memory_pinned
memory_corrected          checkpoint_created         branch_created
scene_completed           episode_completed          story_abandoned
paywall_viewed            purchase_started           purchase_completed
purchase_failed           subscription_restored      canon_issue_reported
episode_unlocked          free_chat_message
```

## Nerede yazılır?

| Olay | Nerede |
|---|---|
| `turn_completed`, `turn_failed`, `episode_completed` | `story-turn` |
| `story_started` | `story-start` |
| `episode_unlocked` | `story-episode-unlock` |
| `free_chat_message` | `story-free-chat` |
| istemci olayları (`paywall_viewed`, `story_impression`, …) | `analytics-event` (toplu) |

`_shared/analytics.ts` içindeki `sanitize()` iki savunma uygular: bilinen
serbest-metin anahtarlarını (`player_input`, `content`, `text`, …) düşürür ve
120 karakterden uzun string değerleri atar. İnsan hatası tek savunma hattı
olmamalı.

Bilinmeyen olay adları `analytics-event` ucunda sessizce düşürülür, istek
reddedilmez: eski bir istemci sürümü yeni sunucuyu hataya düşürmemeli.

## Örnek

```json
{
  "event": "turn_completed",
  "properties": {
    "story_id": "contract_marriage",
    "scene_id": "boardroom_contract",
    "turn_number": 6,
    "input_type": "custom_dialogue",
    "latency_bucket": "2_4_seconds",
    "model_tier": "standard",
    "canon_repaired": false,
    "is_subscriber": false
  }
}
```

## Ölçülecek metrikler

**Ürün** — hikâye başlatma oranı, ilk cevabı gönderme, ilk sahneyi tamamlama,
ilk bölümü tamamlama, 2. bölüme geçiş, D1/D7 dönüş, kullanıcı başına günlük
turn, serbest metin / hazır seçim oranı, alternatif yol kullanımı.

**Gelir** — paywall → satın alma, hikâye başına ödeme dönüşümü, abone başına
AI maliyeti, ücretsiz kullanıcı başına AI maliyeti, brüt marj, deneme → ücretli.

**Kalite** — regenerate oranı, undo oranı, "karakter bunu bilmemeliydi"
raporları (`canon_reports`), hafıza düzeltme oranı, bozuk JSON oranı, canon
onarım oranı, model timeout oranı.

Kalite metrikleri ürünün asıl sağlık göstergesidir: canon onarım oranı
yükseliyorsa hikâye bozuluyor demektir ve yeni içerik eklemeden önce
düzeltilmelidir.
