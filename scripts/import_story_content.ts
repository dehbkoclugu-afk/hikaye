/**
 * story_content/ → PostgreSQL içerik import'u.
 *
 * Kurallar:
 *  - Import ETMEDEN ÖNCE doğrulama çalışır; hatalı içerik veritabanına girmez.
 *  - Yayımlanmış bir sürüm ASLA üzerine yazılmaz. Değişiklik varsa version
 *    artırılır ve yeni satırlar eklenir; devam eden oturumlar eski sürümde
 *    kalır (story_sessions.story_version).
 *  - Aynı sürüm tekrar import edilirse fark yoksa hiçbir şey yapılmaz.
 *
 * Kullanım:
 *   node --experimental-strip-types scripts/import_story_content.ts --dry-run
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node --experimental-strip-types scripts/import_story_content.ts
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

const CONTENT_ROOT = join(import.meta.dirname!, "..", "story_content", "stories");

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const only = args.find((a) => a.startsWith("--story="))?.split("=")[1];

interface StoryBundle {
  meta: Record<string, any>;
  characters: Record<string, any>[];
  scenes: Record<string, any>[];
  secrets: Record<string, any>[];
  contentHash: string;
}

function loadBundle(dir: string): StoryBundle {
  const root = join(CONTENT_ROOT, dir);
  const meta = JSON.parse(readFileSync(join(root, "story.json"), "utf8"));

  const characters = readdirSync(join(root, "characters"))
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(root, "characters", f), "utf8")));

  const scenes = readdirSync(join(root, "scenes"))
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(root, "scenes", f), "utf8")))
    .sort((a, b) => a.orderIndex - b.orderIndex);

  const secretsPath = join(root, "secrets.json");
  const secrets = existsSync(secretsPath)
    ? JSON.parse(readFileSync(secretsPath, "utf8"))
    : [];

  // İçerik parmak izi: aynı sürüm değişmeden tekrar import edilirse anlarız.
  const contentHash = createHash("sha256")
    .update(JSON.stringify({ meta, characters, scenes, secrets }))
    .digest("hex")
    .slice(0, 16);

  return { meta, characters, scenes, secrets, contentHash };
}

/**
 * Bundle'ı veritabanı satırlarına çevirir.
 * Saf fonksiyon — ağ erişimi yok, bu yüzden --dry-run ile doğrulanabilir.
 */
export function buildRows(bundle: StoryBundle) {
  const { meta, characters, scenes, secrets } = bundle;

  const story = {
    slug: meta.slug,
    version: meta.version,
    status: meta.status ?? "draft",
    age_rating: meta.ageRating ?? "17+",
    default_locale: meta.defaultLocale ?? "tr",
    entry_scene_slug: meta.entrySceneSlug,
    is_premium: meta.isPremium ?? false,
    free_episode_count: meta.freeEpisodeCount ?? 2,
    estimated_minutes: meta.estimatedMinutes ?? 60,
    config: { ...(meta.config ?? {}), contentHash: bundle.contentHash },
    published_at: meta.status === "published" ? new Date().toISOString() : null,
  };

  const storyLocalizations = Object.entries(meta.localizations ?? {}).map(
    ([locale, value]: [string, any]) => ({
      locale,
      title: value.title,
      description: value.description,
      short_hook: value.shortHook,
      tags: value.tags ?? [],
    }),
  );

  const episodes = (meta.episodes ?? []).map((e: any) => ({
    slug: e.slug,
    order_index: e.orderIndex,
    title: e.title,
    is_free: e.isFree ?? false,
    unlock_cost_crystals: e.unlockCostCrystals ?? 0,
  }));

  const characterRows = characters.map((c) => ({
    slug: c.slug,
    role: c.role,
    is_romance_route: c.isRomanceRoute ?? false,
    base_profile: c.baseProfile,
    knowledge_scope: c.knowledgeScope ?? {},
    behavior_rules: c.behaviorRules ?? {},
    portrait_asset_path: c.portraitAssetPath ?? null,
  }));

  const sceneRows = scenes.map((s) => ({
    slug: s.slug,
    episode_slug: s.episodeSlug ?? null,
    scene_type: s.sceneType,
    order_index: s.orderIndex,
    entry_condition: s.entryCondition ?? {},
    completion_condition: s.completionCondition ?? {},
    director_config: s.directorConfig,
    static_opening: s.staticOpening ?? {},
  }));

  const beatRows = scenes.flatMap((s) =>
    (s.beats ?? []).map((b: any) => ({
      scene_slug: s.slug,
      slug: b.slug,
      description: b.description,
      trigger_condition: b.triggerCondition ?? {},
      effects: b.effects ?? {},
      priority: b.priority ?? 0,
      is_required: b.isRequired ?? false,
    }))
  );

  const secretRows = secrets.map((s) => ({
    slug: s.slug,
    truth: s.truth,
    known_by: s.knownBy ?? [],
    reveal_condition: s.revealCondition ?? {},
  }));

  const endingRows = (meta.endings ?? []).map((e: any) => ({
    slug: e.slug,
    title: e.title,
    summary: e.summary ?? "",
    condition: e.condition ?? {},
    priority: e.priority ?? 0,
  }));

  return {
    story,
    storyLocalizations,
    episodes,
    characters: characterRows,
    scenes: sceneRows,
    beats: beatRows,
    secrets: secretRows,
    endings: endingRows,
  };
}

async function importBundle(bundle: StoryBundle) {
  const rows = buildRows(bundle);

  if (dryRun) {
    console.log(`\n▸ ${rows.story.slug} v${rows.story.version} (${bundle.contentHash})`);
    console.log(`  stories                1`);
    console.log(`  story_localizations    ${rows.storyLocalizations.length}`);
    console.log(`  episodes               ${rows.episodes.length}`);
    console.log(`  characters             ${rows.characters.length}`);
    console.log(`  scenes                 ${rows.scenes.length}`);
    console.log(`  story_beats            ${rows.beats.length}`);
    console.log(`  story_secrets          ${rows.secrets.length}`);
    console.log(`  story_endings          ${rows.endings.length}`);
    return;
  }

  const { createClient } = await import("@supabase/supabase-js");
  const client = createClient(
    requireEnv("SUPABASE_URL"),
    requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false } },
  );

  // Yayımlanmış aynı sürüm var mı?
  const existingResult = await client
    .from("stories")
    .select("id, status, config")
    .eq("slug", rows.story.slug)
    .eq("version", rows.story.version)
    .maybeSingle();
  if (existingResult.error) throw existingResult.error;
  const existing = existingResult.data;

  if (existing?.status === "published") {
    if (existing.config?.contentHash === bundle.contentHash) {
      console.log(`= ${rows.story.slug} v${rows.story.version} değişmemiş, atlanıyor.`);
      return;
    }
    throw new Error(
      `${rows.story.slug} v${rows.story.version} zaten YAYIMLANMIŞ ve içerik değişmiş.\n` +
        `Yayımlanmış içerik değiştirilmez — story.json içinde "version" alanını artırın.`,
    );
  }

  let storyId = existing?.id;
  if (!storyId) {
    const inserted = await client.from("stories").insert(rows.story).select("id").single();
    if (inserted.error) throw inserted.error;
    storyId = inserted.data.id;
  }

  if (existing) {
    const updated = await client.from("stories").update(rows.story).eq("id", storyId);
    if (updated.error) throw updated.error;
    // Taslak sürümde alt kayıtlar tazelenir.
    for (const table of ["story_beats", "scenes", "characters", "story_secrets", "story_endings", "episodes", "story_localizations"]) {
      if (table === "story_beats") continue; // scenes cascade ile siler
      const deleted = await client.from(table).delete().eq("story_id", storyId);
      if (deleted.error) throw deleted.error;
    }
  }

  const localizations = await client.from("story_localizations").insert(
    rows.storyLocalizations.map((r) => ({ ...r, story_id: storyId })),
  );
  if (localizations.error) throw localizations.error;

  const episodeResult = await client
    .from("episodes")
    .insert(rows.episodes.map((r: Record<string, any>) => ({ ...r, story_id: storyId })))
    .select("id, slug");
  if (episodeResult.error) throw episodeResult.error;
  const episodeRows = episodeResult.data;

  const episodeIdBySlug = new Map((episodeRows ?? []).map((e) => [e.slug, e.id]));

  const characterResult = await client.from("characters").insert(
    rows.characters.map((r) => ({ ...r, story_id: storyId })),
  );
  if (characterResult.error) throw characterResult.error;

  const sceneResult = await client
    .from("scenes")
    .insert(
      rows.scenes.map(({ episode_slug, ...r }) => ({
        ...r,
        story_id: storyId,
        episode_id: episode_slug ? episodeIdBySlug.get(episode_slug) : null,
      })),
    )
    .select("id, slug");
  if (sceneResult.error) throw sceneResult.error;
  const sceneRows = sceneResult.data;

  const sceneIdBySlug = new Map((sceneRows ?? []).map((s) => [s.slug, s.id]));

  const beatResult = await client.from("story_beats").insert(
    rows.beats.map(({ scene_slug, ...r }) => ({
      ...r,
      scene_id: sceneIdBySlug.get(scene_slug),
    })),
  );
  if (beatResult.error) throw beatResult.error;

  const secretResult = await client.from("story_secrets").insert(
    rows.secrets.map((r) => ({ ...r, story_id: storyId })),
  );
  if (secretResult.error) throw secretResult.error;

  const endingResult = await client.from("story_endings").insert(
    rows.endings.map((r: Record<string, any>) => ({ ...r, story_id: storyId })),
  );
  if (endingResult.error) throw endingResult.error;

  console.log(`✓ ${rows.story.slug} v${rows.story.version} import edildi (${storyId}).`);
}

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) throw new Error(`MISSING_ENV: ${key}`);
  return value;
}

// ── çalıştır ────────────────────────────────────────────────────────────────

const dirs = readdirSync(CONTENT_ROOT, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
  .filter((name) => !only || name === only);

if (!dryRun) {
  console.log("Doğrulama çalıştırılıyor…");
  const { spawnSync } = await import("node:child_process");
  const result = spawnSync(
    process.execPath,
    ["--experimental-strip-types", join(import.meta.dirname!, "validate_story_content.ts")],
    { stdio: "inherit" },
  );
  if (result.status !== 0) {
    console.error("\nDoğrulama başarısız — import iptal edildi.");
    process.exit(1);
  }
}

for (const dir of dirs) {
  await importBundle(loadBundle(dir));
}

console.log(dryRun ? "\n(dry-run: veritabanına yazılmadı)" : "\nImport tamamlandı.");
