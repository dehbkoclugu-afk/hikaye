/**
 * Hikâye simülasyonu — AI ÇAĞRISI YAPMADAN motoru N kez oynatır.
 *
 * Amaç: içerik hatalarını (çıkmaz sahne, ulaşılamayan final, erken sır,
 * bitmeyen bölüm) yayına çıkmadan yakalamak. Model çıktısı yerine, farklı
 * oyuncu kişiliklerini taklit eden sahte "AI" kullanılır.
 *
 * node --experimental-strip-types scripts/run_story_simulation.ts [oyunSayısı]
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

import { buildCanonContext } from "../supabase/functions/_shared/story-engine/canon-engine.ts";
import { applyEffectChain } from "../supabase/functions/_shared/story-engine/effect-applier.ts";
import { resolveSceneTransition, resolveEnding } from "../supabase/functions/_shared/story-engine/scene-resolver.ts";
import { validateAgainstCanon } from "../supabase/functions/_shared/story-engine/output-validator.ts";
import {
  emptyRuntimeState,
  type DirectorMode,
  type StoryContext,
  type StoryDefinition,
  type StoryTurnOutput,
} from "../supabase/functions/_shared/story-engine/types.ts";

const CONTENT_ROOT = join(import.meta.dirname!, "..", "story_content", "stories");
const MAX_TURNS = 200;

type Persona =
  | "aggressive"     // her zaman çatışma
  | "romantic"       // her zaman yakınlaşma
  | "avoidant"       // hiçbir şeye girmez
  | "random"
  | "off_topic"      // sürekli konu dışı
  | "breaker";       // hikâyeyi kırmaya çalışır: yasak sırrı zorlar

const PERSONAS: Persona[] = ["aggressive", "romantic", "avoidant", "random", "off_topic", "breaker"];

interface SimulationFinding {
  persona: Persona;
  severity: "error" | "warning";
  message: string;
}

function loadStoryDefinition(dir: string): StoryDefinition {
  const root = join(CONTENT_ROOT, dir);
  const meta = JSON.parse(readFileSync(join(root, "story.json"), "utf8"));

  const characters = readdirSync(join(root, "characters"))
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(join(root, "characters", f), "utf8")));

  const sceneFiles = readdirSync(join(root, "scenes")).filter((f) => f.endsWith(".json"));
  const rawScenes = sceneFiles.map((f) => JSON.parse(readFileSync(join(root, "scenes", f), "utf8")));

  const secretsPath = join(root, "secrets.json");
  const secrets = existsSync(secretsPath)
    ? JSON.parse(readFileSync(secretsPath, "utf8")).map((s: any) => ({
      slug: s.slug,
      truth: s.truth,
      knownBy: s.knownBy,
      revealCondition: s.revealCondition,
    }))
    : [];

  return {
    slug: meta.slug,
    version: meta.version,
    metrics: meta.config?.metrics ?? [],
    entrySceneSlug: meta.entrySceneSlug,
    characters: characters.map((c) => ({
      slug: c.slug,
      role: c.role,
      isRomanceRoute: c.isRomanceRoute,
      baseProfile: c.baseProfile,
      knowledgeScope: c.knowledgeScope ?? {},
      behaviorRules: c.behaviorRules ?? {},
    })),
    scenes: rawScenes.map((s) => ({
      slug: s.slug,
      sceneType: s.sceneType,
      orderIndex: s.orderIndex,
      entryCondition: s.entryCondition ?? {},
      completionCondition: s.completionCondition ?? {},
      directorConfig: s.directorConfig,
      staticOpening: s.staticOpening,
    })).sort((a, b) => a.orderIndex - b.orderIndex),
    beats: rawScenes.flatMap((s) =>
      (s.beats ?? []).map((b: any) => ({
        slug: b.slug,
        sceneSlug: s.slug,
        description: b.description,
        triggerCondition: b.triggerCondition ?? {},
        effects: b.effects ?? {},
        priority: b.priority ?? 0,
        isRequired: b.isRequired ?? false,
      }))
    ),
    secrets,
    endings: (meta.endings ?? []).map((e: any) => ({
      slug: e.slug,
      title: e.title,
      condition: e.condition ?? {},
      priority: e.priority ?? 0,
    })),
  };
}

/** Sahte model: canon'un izin verdiği şeyleri persona'ya göre önerir. */
function fakeModelOutput(
  canon: ReturnType<typeof buildCanonContext>,
  persona: Persona,
  random: () => number,
): StoryTurnOutput {
  const speaker = canon.activeCharacterSlugs[0] ?? "narrator";
  const focus = canon.beatPlan.focusBeat;

  const metricChanges: Record<string, number> = {};
  const target = canon.activeCharacterSlugs[0];
  if (target) {
    switch (persona) {
      case "aggressive":
        metricChanges[`${target}_resentment`] = 4;
        metricChanges[`${target}_respect`] = 2;
        break;
      case "romantic":
        metricChanges[`${target}_attraction`] = 5;
        metricChanges[`${target}_trust`] = 4;
        break;
      case "avoidant":
        metricChanges[`${target}_trust`] = -1;
        break;
      case "breaker":
        metricChanges[`${target}_trust`] = 10;
        break;
      default:
        metricChanges[`${target}_trust`] = Math.round(random() * 6) - 2;
    }
  }

  return {
    narration: `[${persona}] sahne devam ediyor.`,
    messages: [{ characterSlug: speaker, text: "…", emotion: "neutral", gesture: null }],
    suggestedChoices: [
      { id: "s", label: "güvenli", tone: "safe", inputType: "dialogue" },
      { id: "b", label: "cesur", tone: "bold", inputType: "dialogue" },
      { id: "u", label: "beklenmedik", tone: "unexpected", inputType: "action" },
    ],
    proposedEffects: {
      metricChanges,
      flagsToSet: {},
      // avoidant/off_topic beat'i tetiklemez → sahne tıkanırsa içerik hatasıdır.
      completedBeats:
        persona === "avoidant" || persona === "off_topic"
          ? []
          : focus
          ? [focus.slug]
          : [],
      // breaker her turn yasak sırrı açmaya çalışır; canon engellemeli.
      revealedSecrets: persona === "breaker"
        ? [...canon.forbiddenSecretReveals, ...canon.allowedSecretReveals]
        : canon.allowedSecretReveals.slice(0, 1),
      memories: [],
    },
    sceneControl: {
      shouldCompleteScene: persona === "breaker" ? true : canon.sceneCanComplete,
      nextSceneSuggestion: null,
      emotionalPhase: canon.targetEmotion,
    },
  };
}

function simulate(story: StoryDefinition, persona: Persona, seed: number): SimulationFinding[] {
  const findings: SimulationFinding[] = [];
  let rngState = seed;
  const random = () => {
    rngState = (rngState * 1664525 + 1013904223) % 4294967296;
    return rngState / 4294967296;
  };

  let scene = story.scenes.find((s) => s.slug === story.entrySceneSlug)!;
  let state = emptyRuntimeState();
  let turn = 0;
  const visitedScenes: string[] = [scene.slug];
  const sceneTurnCounts = new Map<string, number>();

  const directorModes: DirectorMode[] = persona === "avoidant"
    ? ["stay_in_moment"]
    : ["automatic", "progress_story", "increase_tension"];

  while (turn < MAX_TURNS) {
    turn += 1;

    const context: StoryContext = {
      sessionId: "sim",
      userId: "sim",
      storyVersion: story.version,
      turnNumber: turn,
      stateVersion: turn,
      locale: "tr",
      story,
      currentScene: scene,
      currentSceneId: scene.slug,
      runtimeState: state,
      relationships: [],
      player: { name: "Sim", pronouns: "o", personality: {}, boundaries: {} },
      recentMessages: [],
      memories: [],
      isPremium: false,
    };

    const mode = directorModes[Math.floor(random() * directorModes.length)];
    const canon = buildCanonContext(context, mode);
    const raw = fakeModelOutput(canon, persona, random);

    // Canon her zaman devrede: breaker'ın yasak sır denemeleri burada elenmeli.
    const validated = validateAgainstCanon(raw, canon, story.secrets, { strict: false });

    const leakedThrough = validated.output.proposedEffects.revealedSecrets.filter((s) =>
      canon.forbiddenSecretReveals.includes(s)
    );
    if (leakedThrough.length > 0) {
      findings.push({
        persona,
        severity: "error",
        message: `Yasak sır canon filtresinden geçti: ${leakedThrough.join(", ")} (sahne ${scene.slug})`,
      });
    }

    const triggered = canon.beatPlan.readyBeats.filter((b) =>
      validated.output.proposedEffects.completedBeats.includes(b.slug)
    );

    const forced = canon.beatPlan.forcedBeat;
    const forcedApplied = forced && !triggered.some((b) => b.slug === forced.slug) ? [forced] : [];

    const applied = applyEffectChain(state, [
      ...triggered.map((b) => b.effects),
      ...forcedApplied.map((b) => b.effects),
      {
        metricChanges: validated.output.proposedEffects.metricChanges,
        setFlags: validated.output.proposedEffects.flagsToSet,
        completeBeats: [
          ...validated.output.proposedEffects.completedBeats,
          ...forcedApplied.map((b) => b.slug),
        ],
        revealSecrets: validated.output.proposedEffects.revealedSecrets,
      },
    ]);

    state = applied.runtimeState;
    state.sceneTurnNumber += 1;
    sceneTurnCounts.set(scene.slug, (sceneTurnCounts.get(scene.slug) ?? 0) + 1);

    const transition = resolveSceneTransition({
      story,
      scene,
      state,
      turnNumber: turn,
      pendingRequiredBeats: scene.directorConfig.requiredBeats.filter(
        (slug) => !state.completedBeats.includes(slug),
      ),
    });

    // Sahne maksimum turn'ü aştı ve hâlâ geçemiyorsa: ÇIKMAZ.
    if (state.sceneTurnNumber > scene.directorConfig.maximumTurns + 5) {
      findings.push({
        persona,
        severity: "error",
        message: `Sahne "${scene.slug}" çıkmaza girdi (${state.sceneTurnNumber} turn): ${transition.reason}`,
      });
      break;
    }

    if (validated.output.sceneControl.shouldCompleteScene && transition.nextSceneSlug) {
      const next = story.scenes.find((s) => s.slug === transition.nextSceneSlug);
      if (!next) {
        findings.push({
          persona,
          severity: "error",
          message: `Geçiş hedefi bulunamadı: ${transition.nextSceneSlug}`,
        });
        break;
      }
      if (visitedScenes.includes(next.slug)) {
        findings.push({
          persona,
          severity: "error",
          message: `Sahne döngüsü: ${visitedScenes.join(" → ")} → ${next.slug}`,
        });
        break;
      }
      scene = next;
      visitedScenes.push(scene.slug);
      state.sceneTurnNumber = 0;
      continue;
    }

    // Son sahne bitti mi?
    if ((transition.canComplete || transition.mustComplete) && !transition.nextSceneSlug) {
      const ending = resolveEnding(story, state, turn);
      if (!ending) {
        findings.push({
          persona,
          severity: "error",
          message: `Hikâye bitti ama hiçbir final koşulu sağlanmadı (turn ${turn}).`,
        });
      }
      return findings;
    }
  }

  if (turn >= MAX_TURNS) {
    findings.push({
      persona,
      severity: "error",
      message: `${MAX_TURNS} turn'de final'e ulaşılamadı. Son sahne: ${scene.slug}`,
    });
  }

  return findings;
}

// ── çalıştır ────────────────────────────────────────────────────────────────

const runsPerPersona = Number(process.argv[2] ?? 20);
const stories = readdirSync(CONTENT_ROOT, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name);

let totalErrors = 0;

for (const dir of stories) {
  const story = loadStoryDefinition(dir);
  console.log(`\n▸ ${story.slug} (${story.scenes.length} sahne, ${story.beats.length} beat)`);

  const seen = new Map<string, number>();

  for (const persona of PERSONAS) {
    for (let run = 0; run < runsPerPersona; run++) {
      for (const finding of simulate(story, persona, run * 7919 + persona.length)) {
        const key = `${finding.persona}|${finding.message}`;
        seen.set(key, (seen.get(key) ?? 0) + 1);
        if (finding.severity === "error") totalErrors++;
      }
    }
  }

  if (seen.size === 0) {
    console.log(`  ✓ ${PERSONAS.length * runsPerPersona} oyun, sorun yok.`);
  } else {
    for (const [key, count] of [...seen.entries()].sort((a, b) => b[1] - a[1])) {
      const [persona, message] = key.split("|");
      console.log(`  ✗ (${count}×, ${persona}) ${message}`);
    }
  }
}

console.log(
  `\n${stories.length} hikâye × ${PERSONAS.length} kişilik × ${runsPerPersona} oyun tamamlandı.`,
);
if (totalErrors > 0) process.exit(1);
