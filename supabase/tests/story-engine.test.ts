/**
 * Hikâye motoru testleri.
 *
 * Bunlar "kod çalışıyor mu" testleri değil; ürünün TEMEL VAADİNİN testleridir:
 *   - karakter bilmemesi gerekeni bilmez
 *   - sır erken açılmaz
 *   - sahne zorunlu olaylar olmadan bitmez
 *   - model uydurduğu state değişikliğini veritabanına yazdıramaz
 *
 * Çalıştırma: node --experimental-strip-types --test supabase/tests/
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { evaluateCondition } from "../functions/_shared/story-engine/condition-evaluator.ts";
import { applyEffects, deriveIntimacyStage } from "../functions/_shared/story-engine/effect-applier.ts";
import { resolveBeats } from "../functions/_shared/story-engine/beat-resolver.ts";
import {
  pickNextScene,
  resolveSceneTransition,
} from "../functions/_shared/story-engine/scene-resolver.ts";
import {
  detectSecretLeak,
  resolveCharacterKnowledge,
} from "../functions/_shared/story-engine/knowledge-resolver.ts";
import { selectRelevantMemories } from "../functions/_shared/story-engine/memory-selector.ts";
import { buildCanonContext } from "../functions/_shared/story-engine/canon-engine.ts";
import {
  safeFallbackOutput,
  validateAgainstCanon,
} from "../functions/_shared/story-engine/output-validator.ts";
import {
  InvalidStoryOutputError,
  type SceneDefinition,
  type StoryDefinition,
  type StoryTurnOutput,
} from "../functions/_shared/story-engine/types.ts";
import { parseStoryTurnOutput, SchemaValidationError } from "../functions/_shared/ai/schema.ts";
import {
  buildFreeChatPrompt,
  validateFreeChatReply,
} from "../functions/_shared/prompts/free-chat-prompt.ts";
import { selectModelTier, estimateCostUsd } from "../functions/_shared/ai/model-router.ts";
import {
  isLastSceneOfEpisode,
  resolveEpisodeBoundary,
} from "../functions/_shared/story-engine/episode-resolver.ts";

import {
  beats,
  boardroomScene,
  contextWith,
  elevatorScene,
  kerem,
  memory,
  secrets,
  selin,
  stateWith,
  story,
} from "./fixtures.ts";

// ── Koşullar ────────────────────────────────────────────────────────────────

test("boş koşul her zaman doğrudur", () => {
  assert.equal(evaluateCondition({}, stateWith(), 0), true);
  assert.equal(evaluateCondition(undefined, stateWith(), 0), true);
});

test("iç içe all/any/not doğru değerlendirilir", () => {
  const state = stateWith({
    flags: { contract_signed: true },
    relationshipMetrics: { kerem_trust: 40 },
    completedBeats: ["beat_contract_presented"],
  });

  const condition = {
    all: [
      { flag: { key: "contract_signed", equals: true } },
      { any: [{ metric: { key: "kerem_trust", gte: 60 } }, { beatCompleted: "beat_contract_presented" }] },
      { not: { secretRevealed: "kerem_childhood_connection" } },
    ],
  };

  assert.equal(evaluateCondition(condition as never, state, 5), true);
});

test("bilinmeyen koşul tipi sessizce geçmez", () => {
  assert.throws(
    () => evaluateCondition({ mysteryKey: true } as never, stateWith(), 0),
    /UNKNOWN_CONDITION/,
  );
});

// ── Etkiler ─────────────────────────────────────────────────────────────────

test("etkiler girdi state'ini mutasyona uğratmaz", () => {
  const state = stateWith({ flags: { a: true } });
  const result = applyEffects(state, { setFlags: { b: true } });

  assert.equal(state.flags.b, undefined);
  assert.equal(result.runtimeState.flags.b, true);
});

test("metrikler -100/100 aralığına sıkıştırılır ve delta gerçek değişimi yansıtır", () => {
  const state = stateWith({ relationshipMetrics: { kerem_trust: 98 } });
  const result = applyEffects(state, { metricChanges: { kerem_trust: 10 } });

  assert.equal(result.runtimeState.relationshipMetrics.kerem_trust, 100);
  assert.equal(result.relationshipChanges[0].trust, 2, "clamp sonrası gerçek fark 2 olmalı");
});

test("ilişki aşaması metriklerden deterministik türetilir", () => {
  const state = stateWith({
    relationshipMetrics: { kerem_trust: 75, kerem_attraction: 72, kerem_resentment: 0 },
  });
  assert.equal(deriveIntimacyStage("kerem", state), "devoted");

  const hostile = stateWith({ relationshipMetrics: { kerem_resentment: 70 } });
  assert.equal(deriveIntimacyStage("kerem", hostile), "hostile");
});

test("aynı beat iki kez tamamlanmış sayılmaz", () => {
  const state = stateWith({ completedBeats: ["beat_a"] });
  const result = applyEffects(state, { completeBeats: ["beat_a", "beat_b"] });
  assert.deepEqual(result.runtimeState.completedBeats, ["beat_a", "beat_b"]);
});

// ── Perspektif sınırlı hafıza ───────────────────────────────────────────────

test("Kerem oyuncunun özel iç düşüncesini bilemez", () => {
  const knowledge = resolveCharacterKnowledge({
    character: kerem,
    memories: [
      memory({ content: "Oyuncu yarın gitmeyi planlıyor.", visibilityScope: ["player"] }),
      memory({ content: "Oyuncu kahve içmiyor.", visibilityScope: ["player", "kerem"] }),
    ],
    secrets: [],
    state: stateWith(),
  });

  const texts = knowledge.map((k) => k.content);
  assert.equal(texts.some((t) => t.includes("yarın gitmeyi")), false);
  assert.equal(texts.some((t) => t.includes("kahve")), true);
});

test("Selin yalnızca kendi bildiği sırrı bilir", () => {
  const knowledge = resolveCharacterKnowledge({
    character: selin,
    memories: [],
    secrets,
    state: stateWith(),
  });

  const sources = knowledge.map((k) => k.source);
  assert.deepEqual(sources, ["father_debt"]);
});

test("açığa çıkmış sır herkes tarafından bilinir", () => {
  const knowledge = resolveCharacterKnowledge({
    character: selin,
    memories: [],
    secrets,
    state: stateWith({ revealedSecrets: ["kerem_childhood_connection"] }),
  });

  assert.equal(knowledge.some((k) => k.source === "kerem_childhood_connection"), true);
});

test("metin içindeki örtük sır sızıntısı yakalanır", () => {
  const leaked = detectSecretLeak(
    "Kerem sessizce ekledi: seni çocukluğundan tanıyorum, cenazede görmüştüm ve hiç unutmadım.",
    secrets,
    ["kerem_childhood_connection"],
  );
  assert.deepEqual(leaked, ["kerem_childhood_connection"]);
});

test("ilgisiz metin sızıntı sayılmaz", () => {
  const leaked = detectSecretLeak("Yarın dokuzda araba önünde olacak.", secrets, [
    "kerem_childhood_connection",
  ]);
  assert.deepEqual(leaked, []);
});

// ── Beat ve sahne ───────────────────────────────────────────────────────────

test("stay_in_moment yeni olay tetiklemez", () => {
  const plan = resolveBeats({
    scene: boardroomScene,
    beats,
    state: stateWith({ sceneTurnNumber: 6, completedBeats: ["beat_contract_presented"] }),
    turnNumber: 6,
    directorMode: "stay_in_moment",
  });

  assert.equal(plan.focusBeat, null);
  assert.ok(plan.readyBeats.length > 0, "hazır beat'ler yine de listelenir");
});

test("progress_story minimum turn dolmadan da ilerletir", () => {
  const plan = resolveBeats({
    scene: boardroomScene,
    beats,
    state: stateWith({ sceneTurnNumber: 1 }),
    turnNumber: 1,
    directorMode: "progress_story",
  });

  assert.equal(plan.focusBeat?.slug, "beat_contract_presented");
});

test("sahne maksimum turn'e yaklaşınca zorunlu beat model onaylamasa da tetiklenir", () => {
  // Hiçbir şey seçmeyen oyuncu sahneyi kilitleyememeli.
  const plan = resolveBeats({
    scene: boardroomScene, // maximumTurns: 12
    beats,
    state: stateWith({ sceneTurnNumber: 11 }),
    turnNumber: 11,
    directorMode: "stay_in_moment",
  });

  assert.equal(plan.forcedBeat?.slug, "beat_contract_signed");
  assert.equal(plan.focusBeat?.slug, "beat_contract_signed", "stay_in_moment bunu ezemez");
  assert.ok(plan.allowedBeatCompletions.includes("beat_contract_signed"));
});

test("sahne normal temposundayken hiçbir beat zorlanmaz", () => {
  const plan = resolveBeats({
    scene: boardroomScene,
    beats,
    state: stateWith({ sceneTurnNumber: 3 }),
    turnNumber: 3,
    directorMode: "automatic",
  });

  assert.equal(plan.forcedBeat, null);
});

test("sahne zorunlu beat tamamlanmadan bitemez", () => {
  const decision = resolveSceneTransition({
    story,
    scene: boardroomScene,
    state: stateWith({ sceneTurnNumber: 9 }),
    turnNumber: 9,
    pendingRequiredBeats: ["beat_contract_signed"],
  });

  assert.equal(decision.canComplete, false);
  assert.match(decision.reason, /PENDING_BEATS/);
});

test("zorunlu beat'ler bitince sahne geçişi açılır", () => {
  const decision = resolveSceneTransition({
    story,
    scene: boardroomScene,
    state: stateWith({
      sceneTurnNumber: 6,
      completedBeats: ["beat_contract_signed"],
      flags: { contract_signed: true },
    }),
    turnNumber: 6,
    pendingRequiredBeats: [],
  });

  assert.equal(decision.canComplete, true);
  assert.equal(decision.nextSceneSlug, "elevator_aftermath");
});

test("sonraki sahnenin giriş koşulu sağlanmıyorsa o sahneye geçilmez", () => {
  const decision = resolveSceneTransition({
    story,
    scene: boardroomScene,
    state: stateWith({ sceneTurnNumber: 6, completedBeats: ["beat_contract_signed"] }),
    turnNumber: 6,
    pendingRequiredBeats: [],
  });

  // contract_signed flag'i yok → elevator_aftermath açılamaz, başka sahne de yok.
  assert.equal(decision.nextSceneSlug, null);
});

// ── Hafıza seçimi ───────────────────────────────────────────────────────────

test("sabitlenmiş anılar skor ne olursa olsun listede kalır", () => {
  const pinned = memory({ content: "sabit", importance: 0.01, turnNumber: 0, isUserPinned: true });
  const noise = Array.from({ length: 30 }, (_, i) =>
    memory({ content: `gürültü ${i}`, importance: 0.9, turnNumber: 20 }));

  const result = selectRelevantMemories({
    memories: [pinned, ...noise],
    activeCharacterSlugs: ["kerem"],
    currentTurn: 20,
  });

  assert.equal(result.pinned.length, 1);
  assert.equal(result.pinned[0].content, "sabit");
  assert.equal(result.selected.length, 8);
  assert.equal(result.selected.some((m) => m.id === pinned.id), false, "pinned tekrar edilmez");
});

test("sahnedeki karaktere ait anı daha yüksek skorlanır", () => {
  const relevant = memory({ content: "kerem ile", visibilityScope: ["player", "kerem"], turnNumber: 10 });
  const irrelevant = memory({ content: "başkası", visibilityScope: ["player"], turnNumber: 10 });

  const result = selectRelevantMemories({
    memories: [irrelevant, relevant],
    activeCharacterSlugs: ["kerem"],
    currentTurn: 10,
  });

  assert.equal(result.selected[0].id, relevant.id);
});

// ── Canon context ───────────────────────────────────────────────────────────

test("sahnede yasaklı sır allowedSecretReveals'a girmez", () => {
  const context = contextWith({
    runtimeState: stateWith({ sceneTurnNumber: 4, relationshipMetrics: { kerem_trust: 80 } }),
  });
  const canon = buildCanonContext(context, "automatic");

  assert.equal(canon.allowedSecretReveals.includes("kerem_childhood_connection"), false);
  assert.equal(canon.forbiddenSecretReveals.includes("kerem_childhood_connection"), true);
  assert.equal(canon.allowedSecretReveals.includes("father_debt"), true);
});

test("canon yalnızca sahnedeki karakterleri aktif sayar", () => {
  const canon = buildCanonContext(contextWith(), "automatic");
  assert.deepEqual(canon.activeCharacterSlugs, ["kerem"]);
  assert.equal(canon.characterKnowledge.selin, undefined);
});

// ── Çıktı doğrulama ─────────────────────────────────────────────────────────

function outputWith(overrides: Partial<StoryTurnOutput> = {}): StoryTurnOutput {
  return {
    narration: "Sessizlik uzadı.",
    messages: [{ characterSlug: "kerem", text: "Otur.", emotion: "neutral", gesture: null }],
    suggestedChoices: [
      { id: "a", label: "Otur", tone: "safe", inputType: "action" },
      { id: "b", label: "Karşı çık", tone: "bold", inputType: "dialogue" },
    ],
    proposedEffects: {
      metricChanges: {},
      flagsToSet: {},
      completedBeats: [],
      revealedSecrets: [],
      memories: [],
    },
    sceneControl: { shouldCompleteScene: false, nextSceneSuggestion: null, emotionalPhase: "tense" },
    ...overrides,
  };
}

test("izinsiz sır açıklaması strict modda hata fırlatır", () => {
  const canon = buildCanonContext(contextWith(), "automatic");
  const output = outputWith({
    proposedEffects: {
      ...outputWith().proposedEffects,
      revealedSecrets: ["kerem_childhood_connection"],
    },
  });

  assert.throws(
    () => validateAgainstCanon(output, canon, secrets, { strict: true }),
    (error: unknown) =>
      error instanceof InvalidStoryOutputError &&
      error.violations.some((v) => v.code === "ILLEGAL_SECRET_REVEAL"),
  );
});

test("sahnede olmayan karakterin repliği elenir", () => {
  const canon = buildCanonContext(contextWith(), "automatic");
  const output = outputWith({
    messages: [
      { characterSlug: "kerem", text: "…", emotion: "neutral", gesture: null },
      { characterSlug: "selin", text: "Ben de buradayım.", emotion: "amused", gesture: null },
    ],
  });

  const result = validateAgainstCanon(output, canon, secrets, { strict: false });
  assert.equal(result.output.messages.length, 1);
  assert.equal(result.violations.some((v) => v.code === "CHARACTER_NOT_IN_SCENE"), true);
});

test("model uydurduğu metriği veritabanına yazdıramaz", () => {
  const canon = buildCanonContext(contextWith(), "automatic");
  const output = outputWith({
    proposedEffects: {
      ...outputWith().proposedEffects,
      metricChanges: { kerem_trust: 3, uydurma_metrik: 50, kerem_attraction: 999 },
    },
  });

  const result = validateAgainstCanon(output, canon, secrets, { strict: false });
  assert.equal(result.output.proposedEffects.metricChanges.uydurma_metrik, undefined);
  assert.equal(result.output.proposedEffects.metricChanges.kerem_attraction, 10, "delta 10 ile sınırlı");
  assert.equal(result.output.proposedEffects.metricChanges.kerem_trust, 3);
});

test("izinsiz sahne bitirme engellenir", () => {
  const canon = buildCanonContext(contextWith(), "automatic");
  const output = outputWith({
    sceneControl: { shouldCompleteScene: true, nextSceneSuggestion: "elevator_aftermath", emotionalPhase: "x" },
  });

  const result = validateAgainstCanon(output, canon, secrets, { strict: false });
  assert.equal(result.output.sceneControl.shouldCompleteScene, false);
  assert.equal(result.output.sceneControl.nextSceneSuggestion, null);
});

test("anı görünürlüğü sahnedeki karakterlerle sınırlanır", () => {
  const canon = buildCanonContext(contextWith(), "automatic");
  const output = outputWith({
    proposedEffects: {
      ...outputWith().proposedEffects,
      memories: [
        {
          memoryType: "fact",
          content: "bir şey",
          visibilityScope: ["player", "kerem", "selin"],
        },
      ],
    },
  });

  const result = validateAgainstCanon(output, canon, secrets, { strict: false });
  assert.deepEqual(result.output.proposedEffects.memories[0].visibilityScope, ["player", "kerem"]);
});

test("güvenli fallback sahnesi geçerli bir çıktıdır", () => {
  const canon = buildCanonContext(contextWith(), "automatic");
  const fallback = safeFallbackOutput(canon);
  const result = validateAgainstCanon(fallback, canon, secrets, { strict: true });

  assert.equal(result.violations.length, 0);
  assert.ok(result.output.suggestedChoices.length >= 2);
});

// ── Model çıktısı şeması ────────────────────────────────────────────────────

test("bozuk model çıktısı reddedilir", () => {
  assert.throws(() => parseStoryTurnOutput({ narration: 5 }), SchemaValidationError);
  assert.throws(
    () => parseStoryTurnOutput({ narration: "x", messages: [], suggestedChoices: [] }),
    SchemaValidationError,
  );
});

test("metrik/flag dizileri Record'a çevrilir", () => {
  const parsed = parseStoryTurnOutput({
    narration: "x",
    messages: [{ characterSlug: "kerem", text: "y", emotion: "hurt", gesture: null }],
    suggestedChoices: [
      { id: "a", label: "A", tone: "safe", inputType: "dialogue" },
      { id: "b", label: "B", tone: "bold", inputType: "dialogue" },
    ],
    proposedEffects: {
      metricChanges: [{ key: "kerem_trust", delta: 3 }],
      flagsToSet: [{ key: "met_mother", value: true }],
      completedBeats: [],
      revealedSecrets: [],
      memories: [
        {
          memoryType: "promise",
          content: "söz",
          importance: 5,
          emotionalWeight: -3,
          visibleTo: ["player", "kerem"],
        },
      ],
    },
    sceneControl: { shouldCompleteScene: false, nextSceneSuggestion: null, emotionalPhase: "tense" },
  });

  assert.equal(parsed.proposedEffects.metricChanges.kerem_trust, 3);
  assert.equal(parsed.proposedEffects.flagsToSet.met_mother, true);
  assert.equal(parsed.proposedEffects.memories[0].importance, 1, "aralık dışı değer sıkıştırılır");
  assert.equal(parsed.proposedEffects.memories[0].emotionalWeight, -1);
});

// ── Model yönlendirme ───────────────────────────────────────────────────────

test("canon onarımı ucuz modelle yapılmaz", () => {
  const tier = selectModelTier({
    isPremiumScene: false,
    isSubscriber: false,
    isCanonRepair: true,
    isMemoryExtraction: false,
    sceneType: "dialogue",
  });
  assert.equal(tier, "premium");
});

test("hafıza çıkarımı ekonomik modelle yapılır", () => {
  const tier = selectModelTier({
    isPremiumScene: true,
    isSubscriber: true,
    isCanonRepair: false,
    isMemoryExtraction: true,
    sceneType: "dialogue",
  });
  assert.equal(tier, "economy");
});

test("cache'lenmiş token maliyeti indirimli hesaplanır", () => {
  const config = {
    id: "test",
    inputCostPerMillion: 10,
    outputCostPerMillion: 30,
    cachedInputCostPerMillion: 1,
    maxOutputTokens: 1000,
  };
  const cost = estimateCostUsd(config, {
    inputTokens: 1_000_000,
    outputTokens: 0,
    cachedTokens: 900_000,
  });
  // 100k taze * 10$/M + 900k cache * 1$/M = 1 + 0.9
  assert.equal(cost, 1.9);
});

// ── Serbest sohbet (bölüm dışı) ──────────────────────────────────────────────

test("serbest sohbette açılmamış sır sızarsa yakalanır", () => {
  // Ürün riski: kullanıcı hikâyede kapalı olan bilgiyi sohbette sorup
  // öğrenirse, sahnedeki tüm canon koruması anlamsızlaşır.
  const result = validateFreeChatReply({
    reply: "Aslında seni çocukluğundan tanıyorum, cenazede görmüştüm ve unutmadım.",
    secrets,
    state: stateWith(),
    detectLeak: detectSecretLeak,
  });

  assert.equal(result.ok, false);
  assert.deepEqual(result.leakedSecrets, ["kerem_childhood_connection"]);
});

test("açığa çıkmış sır serbest sohbette konuşulabilir", () => {
  const result = validateFreeChatReply({
    reply: "Aslında seni çocukluğundan tanıyorum, cenazede görmüştüm ve unutmadım.",
    secrets,
    state: stateWith({ revealedSecrets: ["kerem_childhood_connection"] }),
    detectLeak: detectSecretLeak,
  });

  assert.equal(result.ok, true);
});

test("serbest sohbet promptu karakterin bilmediğini içermez", () => {
  const prompt = buildFreeChatPrompt({
    character: kerem,
    knowledge: [
      { kind: "memory", content: "Elif kahve içmiyor.", source: "m1" },
    ],
    memories: [memory({ content: "Elif yarın gitmeyi planlıyor.", visibilityScope: ["player"] })],
    relationship: null,
    player: {
      name: "Elif",
      pronouns: "o",
      personality: {},
      boundaries: { fadeToBlack: true },
    },
    state: stateWith(),
    secrets,
    history: [],
    playerMessage: "Nasılsın?",
    locale: "tr",
    episodeTitle: "Sözleşme",
  });

  // Açılmamış sırlar açıkça yasaklanmalı.
  assert.match(prompt.developer, /AÇIKLAYAMAZSIN/);
  assert.match(prompt.developer, /kerem_childhood_connection/);

  // Karakterin hikâyeyi ilerletmemesi system katmanında yazılı olmalı.
  assert.match(prompt.system, /İLERLETMEZSİN/);

  // Bağımlılık manipülasyonu açıkça yasaklı.
  assert.match(prompt.system, /bırakmaması için duygusal baskı/);
});

test("serbest sohbet promptu kullanıcı sınırlarını taşır", () => {
  const prompt = buildFreeChatPrompt({
    character: kerem,
    knowledge: [],
    memories: [],
    relationship: null,
    player: {
      name: "Elif",
      pronouns: "o",
      personality: {},
      boundaries: { romanceLevel: "low", blockedTopics: ["hamilelik"] },
    },
    state: stateWith(),
    secrets: [],
    history: [],
    playerMessage: "Merhaba",
    locale: "tr",
    episodeTitle: "Sözleşme",
  });

  assert.match(prompt.system, /Romantik yoğunluğu düşük tut/);
  assert.match(prompt.system, /hamilelik/);
});

// ── Dallanan hikâyeler ───────────────────────────────────────────────────────

test("nextSceneOptions: koşulu sağlanan İLK aday seçilir", () => {
  // Tek doğrusal yolda nextSceneSlug yeterli; rota seçimi olan hikâyelerde
  // aynı sahneden farklı sahnelere gidilir.
  const branchingScene: SceneDefinition = {
    ...boardroomScene,
    slug: "crossroads",
    orderIndex: 1,
    directorConfig: {
      ...boardroomScene.directorConfig,
      nextSceneSlug: null,
      nextSceneOptions: ["route_a", "route_b"],
    },
  };

  const routeA: SceneDefinition = {
    ...boardroomScene,
    slug: "route_a",
    orderIndex: 2,
    entryCondition: { flag: { key: "chose_a", equals: true } },
  };
  const routeB: SceneDefinition = {
    ...boardroomScene,
    slug: "route_b",
    orderIndex: 2,
    entryCondition: { flag: { key: "chose_b", equals: true } },
  };

  const branchingStory: StoryDefinition = {
    ...story,
    scenes: [branchingScene, routeA, routeB],
  };

  assert.equal(
    pickNextScene(branchingStory, branchingScene, stateWith({ flags: { chose_b: true } }), 5),
    "route_b",
    "ikinci aday da seçilebilmeli — dizi sırası tek başına karar vermemeli",
  );

  assert.equal(
    pickNextScene(branchingStory, branchingScene, stateWith({ flags: { chose_a: true } }), 5),
    "route_a",
  );

  assert.equal(
    pickNextScene(branchingStory, branchingScene, stateWith(), 5),
    null,
    "hiçbir rota seçilmediyse dallanma yapılmaz",
  );
});

test("nextSceneSlug, nextSceneOptions'tan önce gelir", () => {
  const scene: SceneDefinition = {
    ...boardroomScene,
    directorConfig: {
      ...boardroomScene.directorConfig,
      nextSceneSlug: "elevator_aftermath",
      nextSceneOptions: ["boardroom_contract"],
    },
  };

  const state = stateWith({ flags: { contract_signed: true } });
  assert.equal(pickNextScene(story, scene, state, 5), "elevator_aftermath");
});

// ── Bölüm sınırı ─────────────────────────────────────────────────────────────

const episodeStory: StoryDefinition = {
  ...story,
  episodes: [
    { slug: "ep_01", orderIndex: 1, title: "Sözleşme", isFree: true, unlockCostCrystals: 0 },
    { slug: "ep_02", orderIndex: 2, title: "Aile Yemeği", isFree: false, unlockCostCrystals: 120 },
  ],
  scenes: [
    { ...boardroomScene, episodeSlug: "ep_01" },
    { ...elevatorScene, episodeSlug: "ep_02" },
  ],
};

test("aynı bölüm içindeki sahne geçişi bölüm sınırı sayılmaz", () => {
  const boundary = resolveEpisodeBoundary({
    story: { ...episodeStory, scenes: episodeStory.scenes.map((s) => ({ ...s, episodeSlug: "ep_01" })) },
    currentScene: { ...boardroomScene, episodeSlug: "ep_01" },
    nextSceneSlug: "elevator_aftermath",
    unlockedEpisodeSlugs: [],
    isPremium: false,
  });

  assert.equal(boundary.crossesBoundary, false);
  assert.equal(boundary.isLocked, false);
});

test("ücretsiz olmayan sıradaki bölüm kilitlenir ve sahne geçişi engellenir", () => {
  const boundary = resolveEpisodeBoundary({
    story: episodeStory,
    currentScene: { ...boardroomScene, episodeSlug: "ep_01" },
    nextSceneSlug: "elevator_aftermath",
    unlockedEpisodeSlugs: [],
    isPremium: false,
  });

  assert.equal(boundary.crossesBoundary, true);
  assert.equal(boundary.completedEpisode?.slug, "ep_01");
  assert.equal(boundary.isLocked, true);
  assert.equal(boundary.unlockCostCrystals, 120);
});

test("abone kilitli bölümü görebilir", () => {
  const boundary = resolveEpisodeBoundary({
    story: episodeStory,
    currentScene: { ...boardroomScene, episodeSlug: "ep_01" },
    nextSceneSlug: "elevator_aftermath",
    unlockedEpisodeSlugs: [],
    isPremium: true,
  });

  assert.equal(boundary.isLocked, false);
  assert.equal(boundary.unlockCostCrystals, 0);
});

test("kristalle açılmış bölüm abonelik bitse de açık kalır", () => {
  // Kullanıcı ödediğini aboneliği bitince de görebilmeli.
  const boundary = resolveEpisodeBoundary({
    story: episodeStory,
    currentScene: { ...boardroomScene, episodeSlug: "ep_01" },
    nextSceneSlug: "elevator_aftermath",
    unlockedEpisodeSlugs: ["ep_02"],
    isPremium: false,
  });

  assert.equal(boundary.isLocked, false);
});

test("sıradaki sahne yoksa hikâye sonu olarak işaretlenir", () => {
  const boundary = resolveEpisodeBoundary({
    story: episodeStory,
    currentScene: { ...elevatorScene, episodeSlug: "ep_02" },
    nextSceneSlug: null,
    unlockedEpisodeSlugs: [],
    isPremium: false,
  });

  assert.equal(boundary.isStoryEnd, true);
  assert.equal(boundary.completedEpisode?.slug, "ep_02");
});

test("bölümün son sahnesi doğru bulunur", () => {
  assert.equal(isLastSceneOfEpisode(episodeStory, { ...boardroomScene, episodeSlug: "ep_01" }), true);
  assert.equal(
    isLastSceneOfEpisode(
      { ...episodeStory, scenes: episodeStory.scenes.map((s) => ({ ...s, episodeSlug: "ep_01" })) },
      { ...boardroomScene, episodeSlug: "ep_01" },
    ),
    false,
    "aynı bölümde sonraki sahne varsa son sahne değildir",
  );
});
