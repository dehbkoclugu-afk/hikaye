/**
 * story_content/ JSON'larını motorun StoryDefinition tipine çevirir.
 *
 * Simülasyon, eval runner ve import scripti aynı okuyucuyu kullanır —
 * üçü ayrı ayrı okusaydı, biri diğerinden sessizce sapardı.
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

import type { StoryDefinition } from "../../supabase/functions/_shared/story-engine/types.ts";

export function loadStoryDefinitionFromDisk(storyDir: string): StoryDefinition {
  const meta = JSON.parse(readFileSync(join(storyDir, "story.json"), "utf8"));

  const characters = readdirSync(join(storyDir, "characters"))
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(storyDir, "characters", f), "utf8")));

  const rawScenes = readdirSync(join(storyDir, "scenes"))
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(storyDir, "scenes", f), "utf8")));

  const secretsPath = join(storyDir, "secrets.json");
  const secrets = existsSync(secretsPath)
    ? JSON.parse(readFileSync(secretsPath, "utf8"))
    : [];

  return {
    slug: meta.slug,
    version: meta.version,
    metrics: meta.config?.metrics ?? [],
    entrySceneSlug: meta.entrySceneSlug,
    episodes: (meta.episodes ?? []).map((e: Record<string, unknown>) => ({
      slug: e.slug as string,
      orderIndex: (e.orderIndex as number) ?? 0,
      title: (e.title as string) ?? "",
      isFree: (e.isFree as boolean) ?? false,
      unlockCostCrystals: (e.unlockCostCrystals as number) ?? 0,
    })),
    characters: characters.map((c) => ({
      slug: c.slug,
      role: c.role,
      isRomanceRoute: c.isRomanceRoute ?? false,
      baseProfile: c.baseProfile,
      knowledgeScope: c.knowledgeScope ?? {},
      behaviorRules: c.behaviorRules ?? {},
    })),
    scenes: rawScenes
      .map((s) => ({
        slug: s.slug,
        episodeSlug: s.episodeSlug ?? null,
        sceneType: s.sceneType,
        orderIndex: s.orderIndex,
        entryCondition: s.entryCondition ?? {},
        completionCondition: s.completionCondition ?? {},
        directorConfig: s.directorConfig,
        staticOpening: s.staticOpening,
      }))
      .sort((a, b) => a.orderIndex - b.orderIndex),
    beats: rawScenes.flatMap((s) =>
      (s.beats ?? []).map((b: Record<string, unknown>) => ({
        slug: b.slug as string,
        sceneSlug: s.slug as string,
        description: b.description as string,
        triggerCondition: (b.triggerCondition ?? {}) as never,
        effects: (b.effects ?? {}) as never,
        priority: (b.priority as number) ?? 0,
        isRequired: (b.isRequired as boolean) ?? false,
      }))
    ),
    secrets: secrets.map((s: Record<string, unknown>) => ({
      slug: s.slug as string,
      truth: s.truth as string,
      knownBy: (s.knownBy ?? []) as string[],
      revealCondition: (s.revealCondition ?? {}) as never,
    })),
    endings: (meta.endings ?? []).map((e: Record<string, unknown>) => ({
      slug: e.slug as string,
      title: e.title as string,
      condition: (e.condition ?? {}) as never,
      priority: (e.priority as number) ?? 0,
    })),
  };
}
