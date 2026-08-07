import type { SceneDefinition, StoryDefinition } from "./types.ts";

/**
 * Bölüm sınırı çözümü.
 *
 * Sahneler bölümlere gruplanır. Bir sahne bitip sıradaki sahne BAŞKA bir
 * bölümdeyse, orası hikâyenin nefes aldığı yerdir: bölüm sonu ekranı, paywall
 * ve serbest sohbet burada devreye girer.
 *
 * Ürün kararı: paywall sahnenin ortasında değil, TAM BURADA gösterilir.
 * Rakiplerin en çok şikâyet edilen hatası kullanıcıyı en heyecanlı anda
 * durdurmaktır.
 */

export interface EpisodeDefinition {
  slug: string;
  orderIndex: number;
  title: string;
  isFree: boolean;
  unlockCostCrystals: number;
}

export interface EpisodeBoundary {
  /** Sıradaki sahne başka bir bölümde mi? */
  crossesBoundary: boolean;
  completedEpisode: EpisodeDefinition | null;
  nextEpisode: EpisodeDefinition | null;
  /** Kilitliyse sahne geçişi YAPILMAZ; kullanıcı bölüm sonunda tutulur. */
  isLocked: boolean;
  unlockCostCrystals: number;
  /** Hikâyenin sonu mu? (sıradaki sahne yok) */
  isStoryEnd: boolean;
}

export function resolveEpisodeBoundary(params: {
  story: StoryDefinition;
  currentScene: SceneDefinition;
  nextSceneSlug: string | null;
  unlockedEpisodeSlugs: string[];
  isPremium: boolean;
}): EpisodeBoundary {
  const { story, currentScene, nextSceneSlug, unlockedEpisodeSlugs, isPremium } = params;

  const currentEpisode = findEpisode(story, currentScene.episodeSlug);

  if (!nextSceneSlug) {
    return {
      crossesBoundary: false,
      completedEpisode: currentEpisode,
      nextEpisode: null,
      isLocked: false,
      unlockCostCrystals: 0,
      isStoryEnd: true,
    };
  }

  const nextScene = story.scenes.find((s) => s.slug === nextSceneSlug);
  const nextEpisode = findEpisode(story, nextScene?.episodeSlug);

  const crossesBoundary = Boolean(
    currentEpisode && nextEpisode && currentEpisode.slug !== nextEpisode.slug,
  );

  if (!crossesBoundary) {
    return {
      crossesBoundary: false,
      completedEpisode: null,
      nextEpisode: null,
      isLocked: false,
      unlockCostCrystals: 0,
      isStoryEnd: false,
    };
  }

  const isLocked = !isEpisodeAccessible({
    episode: nextEpisode!,
    unlockedEpisodeSlugs,
    isPremium,
  });

  return {
    crossesBoundary: true,
    completedEpisode: currentEpisode,
    nextEpisode,
    isLocked,
    unlockCostCrystals: isLocked ? nextEpisode!.unlockCostCrystals : 0,
    isStoryEnd: false,
  };
}

/**
 * Erişim kuralı, öncelik sırasıyla:
 *   1. Ücretsiz bölüm — herkese açık
 *   2. Abone — tüm bölümler açık
 *   3. Kristalle daha önce açılmış
 *
 * Abonelik kristalle açılmış bölümleri geçersiz kılmaz: kullanıcı ödediği
 * şeyi aboneliği bitince de görebilmeli.
 */
export function isEpisodeAccessible(params: {
  episode: EpisodeDefinition;
  unlockedEpisodeSlugs: string[];
  isPremium: boolean;
}): boolean {
  const { episode, unlockedEpisodeSlugs, isPremium } = params;

  if (episode.isFree) return true;
  if (isPremium) return true;
  return unlockedEpisodeSlugs.includes(episode.slug);
}

/** Bir bölümün son sahnesi mi? (bölüm sonu ekranını tetikler) */
export function isLastSceneOfEpisode(
  story: StoryDefinition,
  scene: SceneDefinition,
): boolean {
  if (!scene.episodeSlug) return false;

  const episodeScenes = story.scenes
    .filter((s) => s.episodeSlug === scene.episodeSlug)
    .sort((a, b) => a.orderIndex - b.orderIndex);

  return episodeScenes[episodeScenes.length - 1]?.slug === scene.slug;
}

function findEpisode(
  story: StoryDefinition,
  slug: string | null | undefined,
): EpisodeDefinition | null {
  if (!slug) return null;
  return story.episodes.find((e) => e.slug === slug) ?? null;
}
