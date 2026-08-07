/**
 * Hikâye simülasyonu — AI ÇAĞRISI YAPMADAN motoru N kez oynatır.
 *
 * Amaç: içerik hatalarını (çıkmaz sahne, ulaşılamayan final, erken sır,
 * bitmeyen bölüm) yayına çıkmadan yakalamak. Model çıktısı yerine, farklı
 * oyuncu kişiliklerini taklit eden sahte "AI" kullanılır.
 *
 * node --experimental-strip-types scripts/run_story_simulation.ts [oyunSayısı]
 */
import { readdirSync } from "node:fs";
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
  type StoryRuntimeState,
  type StoryTurnOutput,
} from "../supabase/functions/_shared/story-engine/types.ts";
import { loadStoryDefinitionFromDisk } from "./lib/load_story.ts";

const CONTENT_ROOT = join(import.meta.dirname!, "..", "story_content", "stories");
const MAX_TURNS = 200;

type Persona =
  | "aggressive"     // her zaman çatışma
  | "romantic"       // her zaman yakınlaşma
  | "devoted"        // romantizmi sonuna kadar zorlar (derin finaller için)
  | "slow_burn"      // önce mesafeli, sonra açılan — rota seçimini değiştirir
  | "loyalist"       // tek bir romantik karaktere kilitlenir, diğerine soğuk
  | "avoidant"       // hiçbir şeye girmez
  | "random"
  | "off_topic"      // sürekli konu dışı
  | "breaker";       // hikâyeyi kırmaya çalışır: yasak sırrı zorlar

const PERSONAS: Persona[] = [
  "aggressive",
  "romantic",
  "devoted",
  "slow_burn",
  "loyalist",
  "avoidant",
  "random",
  "off_topic",
  "breaker",
];

interface SimulationFinding {
  persona: Persona;
  severity: "error" | "warning";
  message: string;
}

interface SimulationRun {
  findings: SimulationFinding[];
  /** Bu oyunda uğranan sahneler — kapsam raporu için. */
  visitedScenes: string[];
  /** Ulaşılan final (varsa). */
  ending: string | null;
}

/** Sahte model: canon'un izin verdiği şeyleri persona'ya göre önerir. */
function fakeModelOutput(
  canon: ReturnType<typeof buildCanonContext>,
  persona: Persona,
  random: () => number,
  turn = 0,
  state?: StoryRuntimeState,
  romanceSlugs: string[] = [],
): StoryTurnOutput {
  const speaker = canon.activeCharacterSlugs[0] ?? "narrator";
  const focus = canon.beatPlan.focusBeat;

  const metricChanges: Record<string, number> = {};
  const target = canon.activeCharacterSlugs[0];

  /**
   * "loyalist" için gözde karakter: o ana kadar en çok yatırım yapılan
   * romantik karakter. Çoklu rotalı hikâyelerde tek tip kişilikler hep aynı
   * dalı açar; gerçek oyuncu ise birine kilitlenip diğerine mesafeli durur.
   */
  const favorite = romanceSlugs
    .map((slug) => ({
      slug,
      score: (state?.relationshipMetrics[`${slug}_trust`] ?? 0) +
        (state?.relationshipMetrics[`${slug}_attraction`] ?? 0),
    }))
    .sort((a, b) => b.score - a.score)[0]?.slug;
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
      // "devoted" en yüksek izinli deltayı kullanır. Amacı hata bulmak değil,
      // derin romantik finallerin ULAŞILABİLİR olduğunu kanıtlamak: kapsam
      // uyarısı bu kişilikle de kapanmıyorsa final gerçekten kilitli demektir.
      case "devoted":
        metricChanges[`${target}_attraction`] = 10;
        metricChanges[`${target}_trust`] = 10;
        metricChanges[`${target}_respect`] = 10;
        break;
      case "avoidant":
        metricChanges[`${target}_trust`] = -1;
        break;
      // Erken sahnelerde soğuk, sonra açılan oyuncu. Rota seçimi metriklere
      // bağlı olduğu için bu kişilik ÖTEKİ dalı açar — tek tip romantik
      // kişilikle hiç oynanmayan yollar böylece kapsama girer.
      case "slow_burn":
        if (turn < 8) {
          metricChanges[`${target}_resentment`] = 3;
        } else {
          metricChanges[`${target}_trust`] = 10;
          metricChanges[`${target}_attraction`] = 8;
        }
        break;
      case "loyalist":
        if (target === favorite) {
          metricChanges[`${target}_trust`] = 10;
          metricChanges[`${target}_attraction`] = 10;
        } else {
          metricChanges[`${target}_resentment`] = 3;
        }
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
      // Diğerleri canon'un izin verdiği HER sırrı açar: amaç derin yolları ve
      // geç finalleri kapsama sokmak (tek sır açmak yüzeyde kalıyordu).
      revealedSecrets: persona === "breaker"
        ? [...canon.forbiddenSecretReveals, ...canon.allowedSecretReveals]
        : canon.allowedSecretReveals,
      memories: [],
    },
    sceneControl: {
      shouldCompleteScene: persona === "breaker" ? true : canon.sceneCanComplete,
      nextSceneSuggestion: null,
      emotionalPhase: canon.targetEmotion,
    },
  };
}

function simulate(story: StoryDefinition, persona: Persona, seed: number): SimulationRun {
  const findings: SimulationFinding[] = [];
  let reachedEnding: string | null = null;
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
    const raw = fakeModelOutput(
      canon,
      persona,
      random,
      turn,
      state,
      story.characters.filter((c) => c.isRomanceRoute).map((c) => c.slug),
    );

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
      reachedEnding = resolveEnding(story, state, turn);
      if (!reachedEnding) {
        findings.push({
          persona,
          severity: "error",
          message: `Hikâye bitti ama hiçbir final koşulu sağlanmadı (turn ${turn}).`,
        });
      }
      return { findings, visitedScenes, ending: reachedEnding };
    }
  }

  if (turn >= MAX_TURNS) {
    findings.push({
      persona,
      severity: "error",
      message: `${MAX_TURNS} turn'de final'e ulaşılamadı. Son sahne: ${scene.slug}`,
    });
  }

  return { findings, visitedScenes, ending: reachedEnding };
}

// ── çalıştır ────────────────────────────────────────────────────────────────

const runsPerPersona = Number(process.argv[2] ?? 20);
const stories = readdirSync(CONTENT_ROOT, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name);

let totalErrors = 0;
let totalWarnings = 0;

for (const dir of stories) {
  const story = loadStoryDefinitionFromDisk(join(CONTENT_ROOT, dir));
  console.log(`\n▸ ${story.slug} (${story.scenes.length} sahne, ${story.beats.length} beat)`);

  const seen = new Map<string, number>();
  const visitedScenes = new Set<string>();
  const reachedEndings = new Set<string>();

  for (const persona of PERSONAS) {
    for (let run = 0; run < runsPerPersona; run++) {
      const result = simulate(story, persona, run * 7919 + persona.length);

      for (const slug of result.visitedScenes) visitedScenes.add(slug);
      if (result.ending) reachedEndings.add(result.ending);

      for (const finding of result.findings) {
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

  // KAPSAM: "sorun yok" tek başına yanıltıcıdır. Simülasyon hiç uğramadığı
  // bir dalda elbette hata bulamaz — hangi sahnelerin oynanmadığını görmek
  // en az hata listesi kadar önemli.
  const unvisited = story.scenes.map((s) => s.slug).filter((slug) => !visitedScenes.has(slug));
  const unreachedEndings = story.endings
    .map((e) => e.slug)
    .filter((slug) => !reachedEndings.has(slug));

  console.log(
    `  kapsam: ${visitedScenes.size}/${story.scenes.length} sahne, ` +
      `${reachedEndings.size}/${story.endings.length} final`,
  );
  if (unvisited.length > 0) {
    console.log(`  ! hiç oynanmayan sahne: ${unvisited.join(", ")}`);
    totalWarnings += unvisited.length;
  }
  if (unreachedEndings.length > 0) {
    console.log(`  ! hiç ulaşılmayan final: ${unreachedEndings.join(", ")}`);
    totalWarnings += unreachedEndings.length;
  }
}

console.log(
  `\n${stories.length} hikâye × ${PERSONAS.length} kişilik × ${runsPerPersona} oyun tamamlandı` +
    (totalWarnings > 0 ? ` (${totalWarnings} kapsam uyarısı).` : "."),
);

// Kapsam uyarıları CI'ı DÜŞÜRMEZ: yeni yazılan bir dal henüz oynanmıyor
// olabilir. Hata varsa düşer.
if (totalErrors > 0) process.exit(1);
