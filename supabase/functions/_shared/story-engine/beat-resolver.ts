import { evaluateCondition } from "./condition-evaluator.ts";
import type {
  BeatDefinition,
  DirectorMode,
  SceneDefinition,
  StoryRuntimeState,
} from "./types.ts";

export interface BeatPlan {
  /** Bu turn'de tetiklenmeye HAZIR beat'ler (koşulu sağlanmış, tamamlanmamış). */
  readyBeats: BeatDefinition[];
  /** Modele "şu an bunu hedefle" diye verilecek tek beat. */
  focusBeat: BeatDefinition | null;
  /** Sahnenin bitmesi için hâlâ eksik olan zorunlu beat'ler. */
  pendingRequiredBeats: string[];
  /** Modelin tamamlandı diyebileceği beat slug'ları. */
  allowedBeatCompletions: string[];
  /**
   * Model ne yaparsa yapsın bu turn'de UYGULANACAK beat.
   *
   * Sahne maksimum turn'ünü aştığında devreye girer. Aksi hâlde hiçbir şey
   * seçmeyen ya da konuyu sürekli değiştiren bir oyuncu sahneyi sonsuza kadar
   * tıkayabilir (simülasyonda "avoidant" ve "off_topic" kişilikleri bunu
   * yapıyordu). Hikâye oyuncuyu beklemez; anlatı ilerler.
   */
  forcedBeat: BeatDefinition | null;
}

/**
 * Sahnedeki beat'leri çözer.
 *
 * Yönetmen kontrolleri beat seçimini şöyle etkiler:
 *  - stay_in_moment  : yeni beat tetiklenmez (focusBeat = null)
 *  - progress_story  : en yüksek öncelikli hazır beat hedeflenir
 *  - increase_tension: çatışma etkisi olan beat öne alınır
 *  - automatic       : minimumTurns dolduysa ilerlenir
 */
export function resolveBeats(params: {
  scene: SceneDefinition;
  beats: BeatDefinition[];
  state: StoryRuntimeState;
  turnNumber: number;
  directorMode: DirectorMode;
}): BeatPlan {
  const { scene, beats, state, turnNumber, directorMode } = params;

  const sceneBeats = beats.filter((b) => b.sceneSlug === scene.slug);
  const notCompleted = sceneBeats.filter(
    (b) => !state.completedBeats.includes(b.slug),
  );

  const readyBeats = notCompleted
    .filter((b) => evaluateCondition(b.triggerCondition, state, turnNumber))
    .sort((a, b) => b.priority - a.priority);

  const pendingRequiredBeats = sceneBeats
    .filter((b) => b.isRequired && !state.completedBeats.includes(b.slug))
    .map((b) => b.slug);

  let focusBeat: BeatDefinition | null = null;

  if (directorMode !== "stay_in_moment") {
    const belowMinimum = state.sceneTurnNumber < scene.directorConfig.minimumTurns;
    const mustPush =
      directorMode === "progress_story" ||
      state.sceneTurnNumber >= scene.directorConfig.maximumTurns - 1;

    if (mustPush || !belowMinimum) {
      focusBeat = pickFocus(readyBeats, directorMode);
    }
  }

  // Sahne uzadıysa zorunlu beat'leri sırayla kendimiz tetikleriz.
  // Sıra korunur: en yüksek öncelikli eksik zorunlu beat önce gelir.
  let forcedBeat: BeatDefinition | null = null;
  if (state.sceneTurnNumber >= scene.directorConfig.maximumTurns - 1) {
    forcedBeat = sceneBeats
      .filter((b) => b.isRequired && !state.completedBeats.includes(b.slug))
      .sort((a, b) => b.priority - a.priority)[0] ?? null;
  }

  if (forcedBeat) focusBeat = forcedBeat;

  return {
    readyBeats,
    focusBeat,
    forcedBeat,
    pendingRequiredBeats,
    // Model yalnızca koşulu sağlanmış beat'leri "tamamlandı" diyebilir;
    // zorlanan beat buna eklenir (koşulu henüz sağlanmamış olabilir).
    allowedBeatCompletions: [
      ...new Set([...readyBeats.map((b) => b.slug), ...(forcedBeat ? [forcedBeat.slug] : [])]),
    ],
  };
}

function pickFocus(
  readyBeats: BeatDefinition[],
  directorMode: DirectorMode,
): BeatDefinition | null {
  if (readyBeats.length === 0) return null;

  if (directorMode === "increase_tension") {
    const conflictBeat = readyBeats.find((b) =>
      hasNegativeMetricChange(b) || (b.effects.revealSecrets ?? []).length > 0
    );
    if (conflictBeat) return conflictBeat;
  }

  if (directorMode === "soften_tone") {
    const gentleBeat = readyBeats.find((b) => !hasNegativeMetricChange(b));
    if (gentleBeat) return gentleBeat;
  }

  // Zorunlu beat'ler önce.
  const required = readyBeats.find((b) => b.isRequired);
  return required ?? readyBeats[0];
}

function hasNegativeMetricChange(beat: BeatDefinition): boolean {
  return Object.values(beat.effects.metricChanges ?? {}).some((v) => v < 0);
}
