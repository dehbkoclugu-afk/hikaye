# Prompt Mimarisi

Tek dev system prompt kullanılmaz. Üç katman vardır ve her katmanın değişim
sıklığı farklıdır — bu, prompt cache'i için de önemlidir.

| Katman | İçerik | Değişim sıklığı |
|---|---|---|
| `system` | rol, anlatım stili, güvenlik, çıktı sözleşmesi, kullanıcı sınırları | oturum boyunca sabit |
| `developer` | sahne, duygu eğrisi, hedef beat, karakterler + **bildikleri**, canon sınırları | sahne başına |
| `user` | sabitlenmiş anılar, ilgili anılar, son 12 mesaj, oyuncunun girdisi, yönetmen komutu | her turn |

## Sürümleme

`PROMPT_VERSION` (`prompt-builder.ts`) her değişiklikte artar ve **her turn ile
birlikte** `story_turns.prompt_version` + `ai_usage_logs.prompt_version`
alanlarına yazılır. Bir prompt değişikliğinden sonra canon onarım oranı veya
regenerate oranı yükselirse hangi sürümden itibaren olduğu görülebilir.

Prompt değişikliği eval setinden geçmeden production'a çıkmaz.

## Karakter bloğu

Her karakter için prompt'a giren en kritik satır şudur:

```
KEREM ŞUNLARI BİLİR (fazlasını DEĞİL):
- Oyuncunun babası holdinge borçludur.
- Oyuncu korkutulmayı reddetti.
```

Bu liste `resolveCharacterKnowledge()` çıktısıdır. Buraya giren her satır
karakterin bilebileceği şeydir; **girmeyen hiçbir şeyi bilmez.** Oyuncunun iç
düşünceleri (`visibility_scope: ["player"]`) bu listeye asla girmez.

## Çıktı sözleşmesi

Modelden düz yazı istenmez. `STORY_TURN_JSON_SCHEMA` ile strict JSON Schema
gönderilir ve gelen cevap ayrıca runtime'da `parseStoryTurnOutput()` ile
doğrulanır — sağlayıcının şemaya uyduğuna güvenmeyiz.

Strict mod `Record<string, number>` desteklemediği için `metricChanges` ve
`flagsToSet` modelden `[{key, delta}]` dizisi olarak gelir ve parse sırasında
Record'a çevrilir.

## Onarım turu

Canon ihlalinde tek bir onarım çağrısı yapılır (ve **premium modelle** — ucuz
modelle onarım genelde ikinci kez bozulur):

```
Önceki cevabın hikâye kurallarını bozdu:
- ILLEGAL_SECRET_REVEAL: Sır "kerem_childhood_connection" şu anda açılamaz.
Sahneyi bu ihlalleri yapmadan yeniden yaz. Aynı duyguyu koru.
```

İkinci deneme de bozuksa `safeFallbackOutput()` gösterilir: kısa, nötr, canon'a
dokunmayan bir sahne. Kullanıcı hata ekranı görmez.

## Streaming kararı

MVP'de streaming **yok**: tek structured output çağrısı yapılır, "yazıyor…"
göstergesiyle beklenir, cevap yazı animasyonuyla açılır. Gerekçe: JSON yarım
stream edilirse state ile metin uyumsuz kalır.

Sonraki aşama iki çağrıya bölünebilir (metin stream + state ayrı) ama bu hem
maliyeti hem uyumsuzluk riskini artırır; ürün oturmadan yapılmaz.
