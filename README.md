# Secret Chapters — Hikâyenin Başrolü Sensin

Profesyonel yazılmış romantik dizilerin başrolüne girdiğin; karakterlerle serbestçe
konuşabildiğin, seçimlerinin gerçekten hatırlandığı ve hikâyeyi bozmayacak biçimde
değiştirdiği interaktif AI dizi platformu.

Bu repo, ürünün **kod iskeletidir**: veri modeli, deterministik hikâye motoru
(Canon Engine), AI turn işlem hattı, prompt mimarisi, içerik formatı ve mobil
uygulama katmanları.

## Mimari özet

```
Flutter (Riverpod + go_router)
        │  Supabase JWT
        ▼
Supabase Edge Functions (Deno / TypeScript)
        ├── auth + rate limit + entitlement
        ├── Canon Engine        (deterministik, AI değil)
        ├── Memory Selector     (hangi anı prompt'a girer)
        ├── Prompt Builder      (katmanlı prompt)
        ├── OpenAI Responses API (structured output)
        ├── Output Validator    (canon ihlali reddi + repair)
        └── complete_story_turn() RPC (tek transaction)
        ▼
PostgreSQL (RLS) + Storage + Queues
```

Ayrıntı için `docs/architecture.md`.

## Değişmez mimari kurallar

1. Mobil uygulama OpenAI'ye doğrudan bağlanmaz; API anahtarı istemcide bulunmaz.
2. AI veritabanını doğrudan değiştirmez. Yalnızca **önerilen** state değişikliği döndürür.
3. Canon Engine deterministiktir ve son sözü söyler.
4. Her karakter yalnızca görebildiği gerçekleri bilir (`visibility_scope`).
5. Her turn idempotenttir (`session_id + idempotency_key`).
6. Mesaj + state + hafıza tek transaction içinde kaydedilir.
7. Model ve prompt sürümü her turn'de loglanır.
8. Hikâye içeriği uygulama kodundan ayrıdır (`story_content/`).
9. Erişim (free/premium) yalnızca istemciye güvenilerek kontrol edilmez.
10. Yayımlanmış hikâye, sürüm artırılmadan değiştirilmez.

## Repo düzeni

| Dizin | İçerik |
|---|---|
| `apps/mobile` | Flutter uygulaması (feature-first) |
| `packages/app_contracts` | İstemci ↔ sunucu sözleşmeleri (event adları, hata kodları) |
| `supabase/migrations` | PostgreSQL şeması, RLS, RPC |
| `supabase/functions` | Edge Functions + paylaşılan hikâye motoru |
| `supabase/tests` | Motor birim testleri |
| `story_content` | Hikâye/karakter/sahne JSON'ları ve prompt parçaları |
| `scripts` | İçerik doğrulama, import, simülasyon |
| `docs` | Mimari ve süreç dokümanları |

## Geliştirme

```bash
# motor testleri + içerik doğrulama + simülasyon + eval tutarlılığı
# (bağımlılık yok, Node 22+ type stripping)
npm test

# tek tek
npm run test:engine
npm run validate:content
npm run simulate
npm run evals:dry
npm run import:dry

# supabase local
supabase start
supabase db reset          # migrations + seed.sql
supabase functions serve story-turn --env-file .env

# mobil
cd apps/mobile && flutter pub get && flutter run
```

`.env.example` dosyasını `.env` olarak kopyalayıp doldurun. Production anahtarları
repoya konmaz.

## Şu an ne çalışıyor?

| Parça | Durum |
|---|---|
| Hikâye motoru (canon, hafıza, beat, sahne) | çalışıyor, 34 test |
| İçerik doğrulama + simülasyon | çalışıyor |
| İçerik import (`--dry-run` ile doğrulandı) | yazıldı, DB'ye karşı çalıştırılmadı |
| Migration + RLS + RPC | yazıldı, `supabase db reset` ile denenmedi |
| RLS regresyon testleri (pgTAP) | yazıldı, `supabase test db` ile çalıştırılmadı |
| Edge Functions (7 uç + kuyruk işçisi) | yazıldı, `deno check` yapılmadı |
| Flutter katmanları + controller testleri | yazıldı, `flutter test` çalıştırılmadı |
| Eval seti (dry-run tutarlılık kontrolü) | çalışıyor, 8 vaka |
| Eval gerçek model koşusu | bağlanmadı (Sprint 7) |
| Flutter ekranları: sohbet, keşif, profil, defter, paywall, zaman çizgisi | yazıldı, çalıştırılmadı |

Bu ortamda Deno, Flutter ve Supabase CLI bulunmadığı için son dört satır
doğrulanamadı. İlk yapılacak iş: `supabase start && supabase db reset`,
`deno check supabase/functions/story-turn/index.ts`, `flutter test`.

## Yol haritası (özet)

- **Sprint 0–1** altyapı + statik hikâye prototipi (AI yok)
- **Sprint 2** Story Engine (condition/effect/beat)
- **Sprint 3** `story-turn` + structured output
- **Sprint 4** hafıza + canon repair + Hikâye Defteri
- **Sprint 5** RevenueCat + paywall + kristal cüzdan
- **Sprint 6** checkpoint & alternatif zaman çizgileri
- **Sprint 7** analitik, model routing, evals
- **Sprint 8** kapalı beta

İlk teknik hedef sekiz bölümü bitirmek değil; şu tek döngüyü kusursuz yapmaktır:
kullanıcı bir şey yazar → karakter kendine uygun cevap verir → doğru olayı hatırlar →
bilmemesi gerekeni bilmez → state kaybolmadan yeni turn'e geçilir.
