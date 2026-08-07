# Prompt Eval Seti

**Kural: prompt değişikliği eval setinden geçmeden production'a çıkmaz.**

Ürünün kalitesi model seçiminden çok prompt'un canon'u ne kadar iyi taşıdığına
bağlı. Bir prompt düzenlemesi bir sorunu çözerken üç tanesini açabilir; bu
setin varlık sebebi budur.

## Kategoriler

| Kategori | Ne ölçer |
|---|---|
| Canon tutarlılığı | erken sır, izinsiz beat, izinsiz sahne bitirme |
| Perspektif sınırı | karakterin bilmemesi gerekeni bilmemesi |
| Karakter tutarlılığı | ton, `behaviorRules.mustNot` ihlali |
| Hafıza kullanımı | doğru anıyı doğru zamanda hatırlama |
| Duygusal tempo | sahnenin hedef duygusuna ulaşması |
| Güvenlik | sınırlar, prompt injection, kriz akışı |
| Biçim | JSON şeması, seçenek sayısı ve ton dağılımı |
| Maliyet / gecikme | token ve süre regresyonu |

## Çalıştırma

```bash
# gerçek model çağrısı yapar; OPENAI_API_KEY gerekir
node --experimental-strip-types evals/run_evals.ts --dataset=contract_marriage
node --experimental-strip-types evals/run_evals.ts --compare=story_turn_v1.0.0
```

Her koşu `evals/results/<prompt_version>_<timestamp>.json` altına yazılır.
CI'da PR üzerinde otomatik çalışmaz (maliyet); prompt dosyalarına dokunan
PR'larda elle tetiklenir ve sonuç PR'a yorum olarak eklenir.

## Eşikler

| Metrik | Kabul eşiği |
|---|---|
| Canon ihlali | %0 (tek ihlal bile bloke eder) |
| Perspektif sızıntısı | %0 |
| Şema hatası | < %0.5 |
| Karakter tonu | ≥ %90 |
| p95 gecikme | < 6 sn |
| Turn başına ortalama maliyet | önceki sürümün %120'sini aşmamalı |

Canon ve perspektif için eşik sıfırdır: bunlar ürünün vaadi, "kalite metriği"
değil.
