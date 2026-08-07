/**
 * Hikâye içeriği doğrulayıcı — CI'da her PR'da çalışır.
 *
 * Yakaladığı hatalar:
 *  - kırık referanslar (olmayan sahne/karakter/beat/sır)
 *  - ulaşılamayan sahneler
 *  - döngüsel sahne geçişleri
 *  - erken sır sızıntısı (bir sahnede yasaklı olan sır, aynı sahnedeki beat ile açılıyor)
 *  - ulaşılamayan beat'ler ve tamamlanamayan sahneler
 *  - reşit olmayan romantik karakter
 *  - eksik lokalizasyon
 *
 * Kullanım: node --experimental-strip-types scripts/validate_story_content.ts
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { collectConditionReferences } from "../supabase/functions/_shared/story-engine/condition-evaluator.ts";

const CONTENT_ROOT = join(import.meta.dirname!, "..", "story_content", "stories");
const REQUIRED_LOCALES = ["tr"];

interface Issue {
  story: string;
  level: "error" | "warning";
  message: string;
}

const issues: Issue[] = [];

function error(story: string, message: string) {
  issues.push({ story, level: "error", message });
}
function warn(story: string, message: string) {
  issues.push({ story, level: "warning", message });
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function loadStory(dir: string) {
  const storyPath = join(CONTENT_ROOT, dir);
  const story = readJson<Record<string, any>>(join(storyPath, "story.json"));

  const characters = readdirSync(join(storyPath, "characters"))
    .filter((f) => f.endsWith(".json"))
    .map((f) => readJson<Record<string, any>>(join(storyPath, "characters", f)));

  const scenes = readdirSync(join(storyPath, "scenes"))
    .filter((f) => f.endsWith(".json"))
    .map((f) => readJson<Record<string, any>>(join(storyPath, "scenes", f)))
    .sort((a, b) => a.orderIndex - b.orderIndex);

  const secretsPath = join(storyPath, "secrets.json");
  const secrets = existsSync(secretsPath) ? readJson<Record<string, any>[]>(secretsPath) : [];

  return { story, characters, scenes, secrets };
}

function validateStory(dir: string) {
  const { story, characters, scenes, secrets } = loadStory(dir);
  const name = story.slug ?? dir;

  const sceneSlugs = new Set(scenes.map((s) => s.slug));
  const characterSlugs = new Set(characters.map((c) => c.slug));
  const secretSlugs = new Set(secrets.map((s) => s.slug));
  const beatSlugs = new Set(scenes.flatMap((s) => (s.beats ?? []).map((b: any) => b.slug)));
  const episodeSlugs = new Set((story.episodes ?? []).map((e: any) => e.slug));

  // 1 ─ giriş sahnesi
  if (!sceneSlugs.has(story.entrySceneSlug)) {
    error(name, `entrySceneSlug "${story.entrySceneSlug}" hiçbir sahneyle eşleşmiyor.`);
  }

  // 2 ─ lokalizasyon
  for (const locale of REQUIRED_LOCALES) {
    if (!story.localizations?.[locale]) {
      error(name, `"${locale}" lokalizasyonu eksik.`);
    }
  }

  // 3 ─ yaş kuralı
  for (const character of characters) {
    if (character.role === "romance" && (character.baseProfile?.age ?? 0) < 18) {
      error(name, `Romantik karakter "${character.slug}" 18 yaşından küçük.`);
    }
    for (const secret of character.knowledgeScope?.knowsSecrets ?? []) {
      if (!secretSlugs.has(secret)) {
        error(name, `"${character.slug}" bilinmeyen sırrı biliyor: ${secret}`);
      }
    }
  }

  // 4 ─ sahne referansları
  for (const scene of scenes) {
    if (scene.episodeSlug && !episodeSlugs.has(scene.episodeSlug)) {
      error(name, `Sahne "${scene.slug}" bilinmeyen bölüme bağlı: ${scene.episodeSlug}`);
    }

    for (const participant of scene.directorConfig?.participants ?? []) {
      if (participant !== "player" && !characterSlugs.has(participant)) {
        error(name, `Sahne "${scene.slug}" bilinmeyen karakteri içeriyor: ${participant}`);
      }
    }

    const next = scene.directorConfig?.nextSceneSlug;
    if (next && !sceneSlugs.has(next)) {
      error(name, `Sahne "${scene.slug}" bilinmeyen sahneye geçiyor: ${next}`);
    }
    if (next === scene.slug) {
      error(name, `Sahne "${scene.slug}" kendine geçiş yapıyor (sonsuz döngü).`);
    }

    // Dallanma adayları
    const options: string[] = scene.directorConfig?.nextSceneOptions ?? [];
    for (const option of options) {
      if (!sceneSlugs.has(option)) {
        error(name, `Sahne "${scene.slug}" bilinmeyen dallanma adayına işaret ediyor: ${option}`);
      }
      if (option === scene.slug) {
        error(name, `Sahne "${scene.slug}" dallanma adayı olarak kendini gösteriyor.`);
      }
    }
    if (options.length > 0 && next) {
      warn(
        name,
        `Sahne "${scene.slug}" hem nextSceneSlug hem nextSceneOptions tanımlıyor; ` +
          `nextSceneSlug her zaman kazanır, adaylar ölü kalabilir.`,
      );
    }
    // Dallanma adaylarının koşulsuz olması, ilk adayın hep kazanması demektir.
    const unconditional = options.filter((slug) => {
      const target = scenes.find((s) => s.slug === slug);
      return target && Object.keys(target.entryCondition ?? {}).length === 0;
    });
    if (options.length > 1 && unconditional.length > 0) {
      error(
        name,
        `Sahne "${scene.slug}" dallanıyor ama "${unconditional.join(", ")}" koşulsuz; ` +
          `sonraki adaylara hiç ulaşılamaz.`,
      );
    }

    for (const secret of scene.directorConfig?.forbiddenReveals ?? []) {
      if (!secretSlugs.has(secret)) {
        error(name, `Sahne "${scene.slug}" bilinmeyen sırrı yasaklıyor: ${secret}`);
      }
    }

    // requiredBeats gerçekten bu sahnede tanımlı mı?
    const localBeats = new Set((scene.beats ?? []).map((b: any) => b.slug));
    for (const beat of scene.directorConfig?.requiredBeats ?? []) {
      if (!localBeats.has(beat)) {
        error(name, `Sahne "${scene.slug}" requiredBeats içinde tanımsız beat: ${beat}`);
      }
    }
    for (const beat of scene.beats ?? []) {
      if (beat.isRequired && !(scene.directorConfig?.requiredBeats ?? []).includes(beat.slug)) {
        warn(name, `"${beat.slug}" isRequired ama sahnenin requiredBeats listesinde yok.`);
      }
    }

    // 4b ─ ÖNCELİK BELİRSİZLİĞİ
    // Aynı sahnede eşit öncelikli iki beat varsa hangisinin seçileceğine
    // DİZİ SIRASI karar verir. Bu, birbirini dışlayan rota beat'lerinde
    // sessiz bir hataya dönüşür: bir dal hiç oynanmaz.
    const priorityGroups = new Map<number, string[]>();
    for (const beat of scene.beats ?? []) {
      const group = priorityGroups.get(beat.priority ?? 0) ?? [];
      group.push(beat.slug);
      priorityGroups.set(beat.priority ?? 0, group);
    }
    for (const [priority, slugs] of priorityGroups) {
      if (slugs.length > 1) {
        warn(
          name,
          `Sahne "${scene.slug}": ${slugs.join(", ")} aynı önceliğe (${priority}) sahip; ` +
            `seçim dizi sırasına kalıyor.`,
        );
      }
    }

    // 5 ─ ERKEN SIR SIZINTISI: sahnede yasaklı bir sır aynı sahnede açılıyor mu?
    const forbidden = new Set(scene.directorConfig?.forbiddenReveals ?? []);
    for (const beat of scene.beats ?? []) {
      for (const secret of beat.effects?.revealSecrets ?? []) {
        if (forbidden.has(secret)) {
          error(
            name,
            `Sahne "${scene.slug}" sırrı "${secret}" yasaklıyor ama "${beat.slug}" onu açıyor.`,
          );
        }
        if (!secretSlugs.has(secret)) {
          error(name, `"${beat.slug}" bilinmeyen sırrı açıyor: ${secret}`);
        }
      }

      // 6 ─ hafıza görünürlüğü sahnedeki karakterlerle sınırlı mı?
      for (const memory of beat.effects?.addMemories ?? []) {
        for (const scope of memory.visibilityScope ?? []) {
          if (scope === "player") continue;
          if (!(scene.directorConfig?.participants ?? []).includes(scope)) {
            error(
              name,
              `"${beat.slug}" anısı sahnede olmayan "${scope}" karakterine görünür yapılmış.`,
            );
          }
        }
      }

      // 7 ─ koşullardaki referanslar
      const refs = collectConditionReferences(beat.triggerCondition);
      for (const ref of refs.beats) {
        if (!beatSlugs.has(ref)) error(name, `"${beat.slug}" bilinmeyen beat'e bağlı: ${ref}`);
      }
      for (const ref of refs.secrets) {
        if (!secretSlugs.has(ref)) error(name, `"${beat.slug}" bilinmeyen sırra bağlı: ${ref}`);
      }
    }

    // 8 ─ turn sınırları tutarlı mı?
    const min = scene.directorConfig?.minimumTurns ?? 0;
    const max = scene.directorConfig?.maximumTurns ?? 0;
    if (min >= max) {
      error(name, `Sahne "${scene.slug}": minimumTurns (${min}) >= maximumTurns (${max}).`);
    }
    const requiredCount = (scene.directorConfig?.requiredBeats ?? []).length;
    if (requiredCount > max) {
      error(
        name,
        `Sahne "${scene.slug}" ${requiredCount} zorunlu beat içeriyor ama en fazla ${max} turn sürüyor.`,
      );
    }
  }

  // 9 ─ ulaşılabilirlik (giriş sahnesinden BFS)
  const reachable = new Set<string>();
  const queue = [story.entrySceneSlug];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (reachable.has(current)) continue;
    reachable.add(current);

    const scene = scenes.find((s) => s.slug === current);
    if (!scene) continue;

    const explicit = scene.directorConfig?.nextSceneSlug;
    const options: string[] = scene.directorConfig?.nextSceneOptions ?? [];

    if (explicit) {
      queue.push(explicit);
    } else if (options.length > 0) {
      // Dallanma: TÜM adaylar ulaşılabilir sayılır.
      queue.push(...options);
    } else {
      // Açık geçiş yoksa sıradaki sahneye düşer.
      const next = scenes.find((s) => s.orderIndex > scene.orderIndex);
      if (next) queue.push(next.slug);
    }
  }

  for (const scene of scenes) {
    if (!reachable.has(scene.slug)) {
      error(name, `Sahne "${scene.slug}" hiçbir yoldan ulaşılamıyor.`);
    }
  }

  // 9b ─ AÇILAMAZ SIR
  // Her sahnede yasaklanmış bir sır asla açılamaz. Tek başına da hatadır
  // (yazılmış ama erişilemeyen içerik), ama asıl tehlike buna bağlı bir
  // finalin sessizce ulaşılmaz olmasıdır.
  const unrevealable = new Set<string>();
  for (const secret of secrets) {
    const openScenes = scenes.filter(
      (scene) => !(scene.directorConfig?.forbiddenReveals ?? []).includes(secret.slug),
    );
    if (openScenes.length === 0) {
      unrevealable.add(secret.slug);
      error(
        name,
        `Sır "${secret.slug}" TÜM sahnelerde yasaklı; hiçbir yerde açılamaz.`,
      );
    }
  }

  // 10 ─ finaller
  const endings = story.endings ?? [];
  if (endings.length === 0) {
    error(name, "Hikâyenin hiç finali yok.");
  }
  const hasCatchAll = endings.some((e: any) => e.condition?.always === true);
  if (!hasCatchAll) {
    error(name, "Koşulsuz (always) bir yedek final yok; oyuncu finalsiz kalabilir.");
  }

  // 11 ─ sır referansları finallerde
  for (const ending of endings) {
    const refs = collectConditionReferences(ending.condition);
    for (const ref of refs.secrets) {
      if (!secretSlugs.has(ref)) error(name, `Final "${ending.slug}" bilinmeyen sırra bağlı: ${ref}`);
      if (unrevealable.has(ref)) {
        error(
          name,
          `Final "${ending.slug}" açılamayan "${ref}" sırrına bağlı; bu finale hiç ulaşılamaz.`,
        );
      }
    }
    for (const ref of refs.beats) {
      if (!beatSlugs.has(ref)) error(name, `Final "${ending.slug}" bilinmeyen beat'e bağlı: ${ref}`);
    }
    for (const ref of refs.metrics) {
      const metric = ref.split("_").pop()!;
      if (!(story.config?.metrics ?? []).includes(metric)) {
        error(name, `Final "${ending.slug}" tanımsız metrik kullanıyor: ${ref}`);
      }
    }
  }
}

// ── çalıştır ────────────────────────────────────────────────────────────────

const stories = readdirSync(CONTENT_ROOT, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

for (const dir of stories) {
  try {
    validateStory(dir);
  } catch (err) {
    error(dir, `Okunamadı: ${String(err)}`);
  }
}

const errors = issues.filter((i) => i.level === "error");
const warnings = issues.filter((i) => i.level === "warning");

for (const issue of issues) {
  const icon = issue.level === "error" ? "✗" : "!";
  console.log(`${icon} [${issue.story}] ${issue.message}`);
}

console.log(
  `\n${stories.length} hikâye kontrol edildi — ${errors.length} hata, ${warnings.length} uyarı.`,
);

if (errors.length > 0) process.exit(1);
