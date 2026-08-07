# Hikâye Motoru

Ürünün rekabet avantajı görsel veya ses değil; **karakterin doğru şeyi
hatırlaması, bilmemesi gerekeni bilmemesi ve oyuncunun seçiminin beş bölüm
sonra anlamlı biçimde geri gelmesidir.** Bu doküman o mekanizmanın sözleşmesidir.

## 1. Temel ayrım: AI önerir, motor karar verir

```
Model çıktısı (proposedEffects)
        │
        ▼
Canon Engine ── ihlal mi? ──► onarım turu ──► hâlâ ihlal ► güvenli fallback
        │ hayır
        ▼
Effect Applier (deterministik)
        │
        ▼
complete_story_turn() — tek transaction
```

Model **hiçbir koşulda** veritabanına doğrudan yazamaz. `proposedEffects` adı
buradan gelir: bir öneridir. Bunun pratik sonucu şudur — model "Kerem sırrı
açıkladı" derse ve sırrın koşulu sağlanmamışsa, o cümle sahneden çıkarılır ve
sır **açılmamış sayılır**.

## 2. Koşul dili

Tüm içerik koşulları (`entryCondition`, `triggerCondition`, `revealCondition`,
final koşulları) aynı JSON dilini kullanır — `condition-evaluator.ts`:

```json
{
  "all": [
    { "flag": { "key": "contract_signed", "equals": true } },
    { "any": [
        { "metric": { "key": "kerem_trust", "gte": 55 } },
        { "beatCompleted": "beat_family_dinner_defense" }
    ]},
    { "not": { "secretRevealed": "kerem_childhood_connection" } }
  ]
}
```

Bilinmeyen bir koşul tipi **sessizce true dönmez, hata fırlatır**. Sessiz true,
sırların erken açılması demektir.

## 3. Perspektif sınırlı hafıza

Her anının bir `visibility_scope` dizisi vardır:

| Kapsam | Anlamı |
|---|---|
| `["player"]` | Oyuncunun iç düşüncesi. Hiçbir karakter bilemez. |
| `["player","kerem"]` | Oyuncu ile Kerem arasında geçti. |
| `["player","kerem","selin"]` | Masadaki herkes gördü. |

`resolveCharacterKnowledge()` prompt'a giren son filtredir. Bir karakter
yalnızca şunları bilir:

1. Kendi tanımında `knowsSecrets` olarak yazılan sırlar,
2. `revealedSecrets` içine girmiş (herkesçe bilinen) sırlar,
3. `visibility_scope`'unda kendi slug'ı geçen anılar,
4. dünya gerçekleri (`facts`).

Buna ek olarak `detectSecretLeak()` üretilen metni tarar: model sırrı state'e
yazmadan, sadece cümle içinde ima ederek de sızdırabilir. Sırrın anahtar
kelimelerinin %60'ı aynı metinde geçiyorsa sahne onarıma gider.

## 4. Hafıza seçimi

Tüm anılar prompt'a girmez. Skor:

```
0.40 × semantik benzerlik
0.20 × önem
0.15 × duygusal ağırlık
0.15 × tazelik  (40 turn penceresi)
0.10 × sahnedeki karakterle alaka
```

Prompt'a giren: **en iyi 8 anı + kullanıcının sabitlediği 3 anı + son 12 mesaj**.

Semantik bileşen skorun **%40'ıdır** ve oyuncunun o anki mesajının embedding'i
ile hesaplanır (`select_relevant_memories`, pgvector). Bu olmadan hafıza
yalnızca "önemli ve yeni olan" demektir — oyuncu beş bölüm önce verdiği sözü
sorduğunda o anı geri gelmez.

Embedding çağrısı turn'e gecikme eklemesin diye **moderasyonla paralel**
yapılır. Üretilemezse TypeScript skorlayıcıya düşülür (benzerlik bileşeni 0);
bu bir düşüş modudur, varsayılan değil — `turn_completed` olayında
`semantic_memory` alanıyla izlenir.

Ağırlıklar iki yerde tanımlıdır ve **aynı kalmalıdır**:
`memory-selector.ts` (MEMORY_WEIGHTS) ve `select_relevant_memories` SQL
fonksiyonu. Embedding varsa DB tarafı, yoksa TypeScript tarafı çalışır.

Her 12 turn'de bir `memory_compaction` kuyruğuna iş atılır: tekrar eden
gerçekler birleşir, çelişenler işaretlenir, önemsizler pasifleşir.

## 5. Beat sistemi ve tıkanma koruması

Beat, sahnede olması gereken dramatik olaydır. Model beat'i "tetikleyemez";
yalnızca koşulu **zaten sağlanmış** olanları tamamlandı olarak işaretleyebilir
(`allowedBeatCompletions`).

**Zorunlu ilerletme:** sahne `maximumTurns - 1`'e ulaştığında, eksik zorunlu
beat model onaylamasa da uygulanır (`BeatPlan.forcedBeat`). Bu kural simülasyon
sırasında bulundu: hiçbir şey seçmeyen ("avoidant") veya sürekli konu değiştiren
("off_topic") bir oyuncu, bu olmadan sahneyi sonsuza kadar kilitleyebiliyordu.
Hikâye oyuncuyu beklemez.

## 6. Yönetmen kontrolleri

| Kontrol | Motor davranışı | Prompt talimatı |
|---|---|---|
| Bu anda kal | `focusBeat = null` (forcedBeat hariç) | yeni olay başlatma |
| Hikâyeyi ilerlet | minimum turn dolmasa da beat hedeflenir | somut adım at |
| Gerilimi artır | negatif metrikli / sır içeren beat öne alınır | çatışmayı yükselt, sır açma |
| Tonu yumuşat | çatışmasız beat tercih edilir | kırılganlık göster |

Kullanıcı `(OOC: ...)` yazmak zorunda kalmaz; kontroller hem prompt'u hem beat
seçimini etkiler.

## 7. Turn işlem hattı

`supabase/functions/story-turn/index.ts` — 19 adım, sırası bağlayıcıdır.
Kritik noktalar:

- **Idempotency** (`session_id + idempotency_key` unique): kopuk bağlantıda
  aynı mesaj iki kez model çağrısı yapmaz; tamamlanmış turn tekrar döndürülür.
- **Optimistic concurrency** (`state_version`): iki cihazdan oynama veya eski
  ekrandan gönderim `SESSION_STATE_CONFLICT` ile reddedilir.
- **Oturum kilidi**: `complete_story_turn` içinde `SELECT ... FOR UPDATE`.
- **Atomiklik**: mesaj + ilişki + hafıza + state + turn + maliyet logu tek
  transaction. Cevap görünüp ilişki değerinin kaydolmaması mümkün değildir.

## 8. Checkpoint ve alternatif zaman çizgileri

Sahne sonlarında otomatik checkpoint oluşur. Geri dönüşte **eski oturum
değiştirilmez**: yeni bir `story_session` açılır, checkpoint'teki runtime state,
ilişki değerleri, anılar ve mesaj geçmişi kopyalanır (`story-branch`).

```
Ana yol ──┬── Aile yemeğinde Kerem'i savun   (session A)
          └── Aile yemeğinde masadan kalk    (session B, parent = A)
```

Kullanıcı "yanlış seçtim, ilerlemem gitti" durumunu asla yaşamaz.

## 9. Dallanan hikâyeler

Tek doğrusal yolda `nextSceneSlug` yeterlidir. Oyuncu bir rota seçtiğinde
(ör. "Kaan'ın tarafı" / "Mira'nın tarafı") aynı sahneden farklı sahnelere
gidilir; bunun için `nextSceneOptions` vardır.

Sıradaki sahne, öncelik sırasıyla:

1. `nextSceneSlug` — açık ve tek hedef
2. `nextSceneOptions` — adaylar **içerik sırasında** denenir, `entryCondition`'ı
   sağlanan ilki seçilir
3. `order_index` sırasında `entryCondition`'ı sağlanan ilk sahne

### Rota seçimini ne belirlemeli?

**Oyuncunun davranışı, dizi sırası değil.** İkinci hikâye yazılırken iki rota
beat'i aynı önceliğe konmuştu; koşulları da aynı anda doğruydu. Sonuç: seçim
sessizce dizi sırasına kaldı ve bir dal 120 simülasyon oyununda hiç oynanmadı.

Doğru kurulum, rota beat'lerini metriğe bağlamaktır:

```json
{ "slug": "beat_side_mira",
  "triggerCondition": { "all": [
    { "not": { "flag": { "key": "route_kaan", "equals": true } } },
    { "metric": { "key": "mira_trust", "gte": 10 } }
  ]}}
```

Doğrulayıcı artık aynı sahnedeki eşit öncelikli beat'ler için uyarı verir.

## 10. Bölüm sınırı ve paywall

Sahneler bölümlere gruplanır. Bir sahne bitip sıradaki sahne başka bir bölümdeyse
hikâye orada nefes alır: bölüm sonu ekranı, serbest sohbet ve **paywall** burada
devreye girer — sahnenin ortasında değil.

`resolveEpisodeBoundary` deterministiktir ve şunu döndürür: hangi bölüm bitti,
sıradaki nedir, kilitli mi, kaç kristal.

**Kilitliyse sahne geçişi YAPILMAZ.** Kullanıcı bölüm sonunda tutulur; sunucu
`episode` alanını doldurur, istemci bölüm sonu ekranını açar.

Erişim kuralı, öncelik sırasıyla:

1. Ücretsiz bölüm — herkese açık
2. Abone — tüm bölümler açık
3. Kristalle daha önce açılmış

Üçüncü madde önemli: **abonelik kristalle açılmış bölümleri geçersiz kılmaz.**
Kullanıcı ödediği şeyi aboneliği bitince de görebilmeli.

`story-episode-unlock` ucunda fiyat istemciden alınmaz, içerikten okunur.
İlerleme kaydı yazılamazsa kristal iade edilir — kullanıcı ödeyip bölümü
açamamış olmamalı.

## 11. Bölüm dışı serbest sohbet

Bölüm bitince karakter yok olmaz — ama serbest sohbet ana hikâyeyi de bozmaz.
Bu ayrım `story-free-chat` ucunda uygulanır:

| | Sahne turn'ü | Serbest sohbet |
|---|---|---|
| `runtime_state` | değişir | **değişmez** |
| beat / sır / metrik | değişebilir | **değişmez** |
| mesaj tablosu | `story_messages` | `free_chat_messages` |
| çıktı biçimi | structured JSON | düz metin |
| model katmanı | standard/premium | economy |
| perspektif sınırı | uygulanır | **aynen uygulanır** |

Mesajların ayrı tabloda tutulması şart: `story_messages`'a yazsaydık turn
hattının "son 12 mesaj" penceresine sızar ve sahne anlatımını kirletirdi.

Perspektif sınırı burada da geçerlidir; aksi hâlde kullanıcı hikâyede kapalı
olan bilgiyi sohbette sorup öğrenir ve sahnedeki tüm canon koruması
anlamsızlaşır.

### Sızıntı tespitinde Türkçeye özgü iki düzeltme

`detectSecretLeak` başta tam kelime eşleşmesi yapıyordu. Serbest sohbet testi
iki açık ortaya çıkardı:

1. **Sondan eklemeli dil.** Sır metninde "tanır" geçerken karakter
   "tanıyorum" der. Artık kelime kökü (ilk 4 harf) ile eşleştiriliyor.
2. **Birinci tekil konuşma.** Sır metni "Kerem oyuncuyu tanır" derken cevap
   "seni tanıyorum" olur; karakterin kendi adı hiç geçmez ve eşleşme oranı
   haksız yere düşer. `ignoreWords` ile karakter adları anahtar kelime
   kümesinden çıkarılıyor.

Bu sezgisel bir kontroldür, kanıt değil. Yanlış pozitifin bedeli tek bir
yeniden yazma turu, yanlış negatifin bedeli sırrın sızmasıdır — bu yüzden
hassasiyet tarafında hata yapıyoruz.

## 12. Test katmanları

| Katman | Ne yakalar | Komut |
|---|---|---|
| Motor birim testleri | canon ihlali, kapsam sızıntısı, clamp, tıkanma | `npm run test:engine` |
| İçerik doğrulama | kırık referans, ulaşılamayan sahne, erken sır | `npm run validate:content` |
| Simülasyon | çıkmaz sahne, finalsiz yol, sahne döngüsü | `npm run simulate` |
| Prompt evals | karakter tutarlılığı, ton, erken itiraf | (Sprint 7) |

Simülasyon **AI çağrısı yapmaz**: 9 oyuncu kişiliğini taklit eden sahte model
kullanır — saldırgan, romantik, adanmış, yavaş yanan, tek karaktere kilitlenen,
kaçınan, rastgele, konu dışı, hikâyeyi kırmaya çalışan.

### Kapsam raporu

"0 sorun" tek başına yanıltıcıdır: simülasyon hiç uğramadığı bir dalda elbette
hata bulamaz. Bu yüzden her koşu **hangi sahnelerin oynanmadığını ve hangi
finallere ulaşılmadığını** da raporlar.

Bu rapor iki gerçek hata ortaya çıkardı:

1. Bir rota dalı hiç oynanmıyordu (eşit öncelikli beat'ler — yukarıda).
2. `contract_marriage` içinde `kerem_childhood_connection` sırrı **üç sahnenin
   üçünde de yasaklıydı**, dolayısıyla onu gerektiren `ending_stay` finaline
   hiç ulaşılamıyordu. Doğrulayıcıya bu hata sınıfı için kural eklendi:
   her sahnede yasaklanmış sır ve ona bağlı final artık hata verir.

Kapsam uyarıları CI'ı düşürmez (yeni yazılan bir dal henüz oynanmıyor olabilir);
hatalar düşürür.
