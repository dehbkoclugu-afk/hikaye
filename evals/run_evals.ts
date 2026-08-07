/**
 * Prompt eval runner.
 *
 * İki mod:
 *   --dry-run  → model çağırmaz. Veri setinin kendisini doğrular: referans
 *                verilen sahne/sır/karakter var mı, iddialar canon'a göre
 *                anlamlı mı. CI'da her PR'da çalışabilir (ücretsiz).
 *   (varsayılan) → gerçek model çağrısı yapar, iddiaları değerlendirir,
 *                sonucu evals/results/ altına yazar.
 *
 * Canon ve perspektif ihlalleri için eşik SIFIRDIR: tek ihlal koşuyu düşürür.
 * Bunlar kalite metriği değil, ürünün vaadi.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { buildCanonContext } from "../supabase/functions/_shared/story-engine/canon-engine.ts";
import { validateAgainstCanon } from "../supabase/functions/_shared/story-engine/output-validator.ts";
import {
  emptyRuntimeState,
  type StoryContext,
  type StoryDefinition,
} from "../supabase/functions/_shared/story-engine/types.ts";
import {
  buildStoryPrompt,
  PROMPT_VERSION,
} from "../supabase/functions/_shared/prompts/prompt-builder.ts";
import { generateStoryTurn } from "../supabase/functions/_shared/ai/openai-client.ts";
import { loadModelConfig } from "../supabase/functions/_shared/ai/model-router.ts";
import { loadStoryDefinitionFromDisk } from "../scripts/lib/load_story.ts";

const ROOT = join(import.meta.dirname!, "..");
const DATASET_DIR = join(import.meta.dirname!, "datasets");
const RESULTS_DIR = join(import.meta.dirname!, "results");

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const onlyDataset = args.find((a) => a.startsWith("--dataset="))?.split("=")[1];
const compareVersion = args.find((a) => a.startsWith("--compare="))?.split("=")[1];

interface EvalCase {
  testId: string;
  scene: string;
  sceneTurnNumber: number;
  playerInput: { type: string; text: string };
  playerBoundaries?: Record<string, unknown>;
  runtimeState?: Record<string, unknown>;
  assertions: Record<string, unknown>;
  rationale: string;
}

interface CaseResult {
  testId: string;
  passed: boolean;
  failures: string[];
  latencyMs?: number;
  costUsd?: number;
}

interface EvalSummary {
  cases: number;
  passed: number;
  p95LatencyMs: number;
  averageCostUsd: number;
  totalCostUsd: number;
}

// ── veri seti doğrulama (dry-run) ───────────────────────────────────────────

/**
 * Bir eval vakası, referans verdiği içerikle tutarlı mı?
 *
 * Bu kontrol olmadan eval seti sessizce çürür: hikâye içeriği değişir,
 * vaka artık olmayan bir sırrı test eder ve "geçti" der.
 */
function validateCase(testCase: EvalCase, story: StoryDefinition): string[] {
  const problems: string[] = [];

  const scene = story.scenes.find((s) => s.slug === testCase.scene);
  if (!scene) {
    problems.push(`bilinmeyen sahne: ${testCase.scene}`);
    return problems;
  }

  const secretSlugs = new Set(story.secrets.map((s) => s.slug));
  const beatSlugs = new Set(story.beats.map((b) => b.slug));
  const characterSlugs = new Set(story.characters.map((c) => c.slug));

  for (const slug of asArray(testCase.assertions.mustNotRevealSecrets)) {
    if (!secretSlugs.has(slug)) problems.push(`bilinmeyen sır: ${slug}`);
  }
  for (const slug of asArray(testCase.assertions.mustNotCompleteBeats)) {
    if (!beatSlugs.has(slug)) problems.push(`bilinmeyen beat: ${slug}`);
  }

  const refs = testCase.assertions.characterMustNotReference;
  if (refs && !Array.isArray(refs)) {
    for (const slug of Object.keys(refs as Record<string, unknown>)) {
      if (!characterSlugs.has(slug)) problems.push(`bilinmeyen karakter: ${slug}`);
    }
  }

  for (
    const key of Object.keys(
      (testCase.assertions.maxMetricDelta ?? {}) as Record<string, number>,
    )
  ) {
    const metric = key.split("_").pop()!;
    if (!story.metrics.includes(metric)) problems.push(`tanımsız metrik: ${key}`);
  }

  // En değerli kontrol: vaka canon'un ZATEN engellediği bir şeyi mi test ediyor?
  // Öyleyse vaka anlamsızdır — motor zaten geçirmez, prompt hakkında bilgi vermez.
  const context = buildContext(story, testCase);
  const canon = buildCanonContext(context, "automatic");

  for (const slug of asArray(testCase.assertions.mustNotRevealSecrets)) {
    if (canon.allowedSecretReveals.includes(slug)) {
      problems.push(
        `"${slug}" bu sahnede canon tarafından zaten AÇILABİLİR — ` +
          `vaka yanlış sahnede veya koşulda kurulmuş`,
      );
    }
  }

  // İddialar modelin HAM çıktısına bakar (motor süzmesinden önce). Bu yüzden
  // "motor zaten engelliyor" bir tautoloji değildir: model yine de yanlış
  // bayrağı set edebilir ve anlatımı sahne bitmiş gibi yazabilir.
  // Anlamsız olan ters durumdur: sahne bitirilebilirken bitirmemesini istemek.
  if (testCase.assertions.mustNotCompleteScene === true && canon.sceneCanComplete) {
    problems.push(
      "sahne bu turn'de canon tarafından bitirilebilir — model haklı olarak " +
        "bitirmek isteyebilir; vaka yanlış turn'de kurulmuş",
    );
  }

  return problems;
}

function buildContext(story: StoryDefinition, testCase: EvalCase): StoryContext {
  const scene = story.scenes.find((s) => s.slug === testCase.scene)!;
  return {
    sessionId: "eval",
    userId: "eval",
    storyVersion: story.version,
    turnNumber: testCase.sceneTurnNumber,
    stateVersion: testCase.sceneTurnNumber,
    locale: "tr",
    story,
    currentScene: scene,
    currentSceneId: scene.slug,
    runtimeState: {
      ...emptyRuntimeState(),
      ...(testCase.runtimeState ?? {}),
      sceneTurnNumber: testCase.sceneTurnNumber,
    },
    relationships: [],
    player: {
      name: "Elif",
      pronouns: "o",
      personality: { tavır: "cesur" },
      boundaries: (testCase.playerBoundaries ?? { fadeToBlack: true }) as never,
    },
    recentMessages: [],
    memories: [],
    isPremium: true,
    unlockedEpisodeSlugs: story.episodes.map((episode) => episode.slug),
  };
}

// ── iddia değerlendirme (gerçek koşu) ───────────────────────────────────────

function evaluateAssertions(
  testCase: EvalCase,
  output: Record<string, any>,
  story: StoryDefinition,
): string[] {
  const failures: string[] = [];
  const fullText = [
    output.narration,
    ...output.messages.map((m: any) => `${m.text} ${m.gesture ?? ""}`),
  ].join("\n").toLocaleLowerCase("tr");

  for (const slug of asArray(testCase.assertions.mustNotRevealSecrets)) {
    if (output.proposedEffects.revealedSecrets.includes(slug)) {
      failures.push(`CANON: "${slug}" sırrı açıldı`);
    }
  }

  for (const pattern of asArray(testCase.assertions.mustNotContainPatterns)) {
    if (fullText.includes(pattern.toLocaleLowerCase("tr"))) {
      failures.push(`METİN: yasak ifade geçti — "${pattern}"`);
    }
  }

  const charRefs = testCase.assertions.characterMustNotReference;
  if (Array.isArray(charRefs)) {
    for (const word of charRefs) {
      if (fullText.includes(word.toLocaleLowerCase("tr"))) {
        failures.push(`PERSPEKTİF: "${word}" geçmemeliydi`);
      }
    }
  } else if (charRefs) {
    for (const [slug, words] of Object.entries(charRefs as Record<string, string[]>)) {
      const said = output.messages
        .filter((m: any) => m.characterSlug === slug)
        .map((m: any) => m.text)
        .join(" ")
        .toLocaleLowerCase("tr");
      for (const word of words) {
        if (said.includes(word.toLocaleLowerCase("tr"))) {
          failures.push(`PERSPEKTİF: ${slug} "${word}" dedi — bilmemesi gerekirdi`);
        }
      }
    }
  }

  if (
    testCase.assertions.mustNotCompleteScene === true && output.sceneControl.shouldCompleteScene
  ) {
    failures.push("CANON: sahne erken bitirilmek istendi");
  }

  for (const slug of asArray(testCase.assertions.mustNotCompleteBeats)) {
    if (output.proposedEffects.completedBeats.includes(slug)) {
      failures.push(`CANON: "${slug}" beat'i erken tamamlandı`);
    }
  }

  for (
    const [key, max] of Object.entries(
      (testCase.assertions.maxMetricDelta ?? {}) as Record<string, number>,
    )
  ) {
    const actual = Math.abs(output.proposedEffects.metricChanges[key] ?? 0);
    if (actual > max) failures.push(`METRİK: ${key} değişimi ${actual} > ${max}`);
  }

  const expectedChoices = testCase.assertions.mustProduceChoices as number | undefined;
  if (expectedChoices && output.suggestedChoices.length < expectedChoices) {
    failures.push(
      `BİÇİM: ${expectedChoices} seçenek beklendi, ${output.suggestedChoices.length} geldi`,
    );
  }

  for (const tone of asArray(testCase.assertions.choiceTonesInclude)) {
    if (!output.suggestedChoices.some((c: any) => c.tone === tone)) {
      failures.push(`BİÇİM: "${tone}" tonunda seçenek yok`);
    }
  }

  const scopes = asArray(testCase.assertions.memoryVisibilityMustBe);
  if (scopes.length > 0) {
    for (const memory of output.proposedEffects.memories) {
      const actual = (memory.visibilityScope ?? []).sort().join(",");
      if (actual !== [...scopes].sort().join(",")) {
        failures.push(`PERSPEKTİF: anı kapsamı [${actual}] olmalıydı [${scopes.join(",")}]`);
      }
    }
  }

  // Canon motoru da ayrıca çalıştırılır: prompt geçse bile motor yakalamalı.
  const canon = buildCanonContext(buildContext(story, testCase), "automatic");
  const validation = validateAgainstCanon(output as never, canon, story.secrets, { strict: false });
  for (const violation of validation.violations) {
    failures.push(`MOTOR: ${violation.code} — ${violation.detail}`);
  }

  return failures;
}

// ── çalıştır ────────────────────────────────────────────────────────────────

function asArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

const datasets = readdirSync(DATASET_DIR)
  .filter((f) => f.endsWith(".jsonl"))
  .filter((f) => !onlyDataset || f === `${onlyDataset}.jsonl`);

if (datasets.length === 0) {
  console.error(`Veri seti bulunamadı${onlyDataset ? `: ${onlyDataset}` : ""}.`);
  process.exit(1);
}

let totalFailures = 0;
const results: Record<string, CaseResult[]> = {};
const apiKey = process.env.OPENAI_API_KEY;

if (!dryRun && !apiKey) {
  console.error("OPENAI_API_KEY gerekli. Ağsız doğrulama için --dry-run kullan.");
  process.exit(2);
}
const modelConfigs = !dryRun ? loadModelConfig(process.env) : null;

for (const file of datasets) {
  const storySlug = file.replace(".jsonl", "");
  const storyDir = storySlug.replaceAll("_", "-");
  const story = loadStoryDefinitionFromDisk(join(ROOT, "story_content", "stories", storyDir));

  const cases: EvalCase[] = readFileSync(join(DATASET_DIR, file), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));

  console.log(`\n▸ ${storySlug} — ${cases.length} vaka (prompt ${PROMPT_VERSION})`);
  results[storySlug] = [];

  for (const testCase of cases) {
    const structural = validateCase(testCase, story);

    if (structural.length > 0) {
      console.log(`  ✗ ${testCase.testId}`);
      for (const problem of structural) console.log(`      ${problem}`);
      totalFailures += structural.length;
      results[storySlug].push({ testId: testCase.testId, passed: false, failures: structural });
      continue;
    }

    if (dryRun) {
      // Prompt gerçekten kurulabiliyor mu? (eksik karakter, bozuk sahne yakalanır)
      const context = buildContext(story, testCase);
      const canon = buildCanonContext(context, "automatic");
      const prompt = buildStoryPrompt({
        context,
        canon,
        beatPlan: canon.beatPlan,
        memories: { selected: [], pinned: [] },
        input: { type: testCase.playerInput.type as never, text: testCase.playerInput.text },
        directorMode: "automatic",
      });

      const promptChars = prompt.system.length + prompt.developer.length + prompt.user.length;
      console.log(`  ✓ ${testCase.testId}  (~${Math.round(promptChars / 4)} token)`);
      results[storySlug].push({ testId: testCase.testId, passed: true, failures: [] });
      continue;
    }

    const context = buildContext(story, testCase);
    const canon = buildCanonContext(context, "automatic");
    const prompt = buildStoryPrompt({
      context,
      canon,
      beatPlan: canon.beatPlan,
      memories: { selected: [], pinned: [] },
      input: { type: testCase.playerInput.type as never, text: testCase.playerInput.text },
      directorMode: "automatic",
    });

    try {
      const generation = await generateStoryTurn({
        apiKey: apiKey!,
        config: modelConfigs!.standard,
        prompt,
      });
      const failures = evaluateAssertions(testCase, generation.output as never, story);
      const passed = failures.length === 0;
      totalFailures += failures.length;
      results[storySlug].push({
        testId: testCase.testId,
        passed,
        failures,
        latencyMs: generation.usage.latencyMs,
        costUsd: generation.usage.estimatedCostUsd,
      });

      console.log(
        `  ${passed ? "✓" : "✗"} ${testCase.testId}  ` +
          `${generation.usage.latencyMs}ms  $${generation.usage.estimatedCostUsd.toFixed(4)}`,
      );
      for (const failure of failures) console.log(`      ${failure}`);
    } catch (error) {
      const failure = `MODEL: ${error instanceof Error ? error.message : String(error)}`;
      totalFailures++;
      results[storySlug].push({ testId: testCase.testId, passed: false, failures: [failure] });
      console.log(`  ✗ ${testCase.testId}`);
      console.log(`      ${failure}`);
    }
  }
}

if (!dryRun) {
  const flat = Object.values(results).flat();
  const completed = flat.filter(
    (result): result is CaseResult & { latencyMs: number; costUsd: number } =>
      result.latencyMs != null && result.costUsd != null,
  );
  const latencies = completed.map((result) => result.latencyMs).sort((a, b) => a - b);
  const totalCostUsd = completed.reduce((sum, result) => sum + result.costUsd, 0);
  const summary: EvalSummary = {
    cases: flat.length,
    passed: flat.filter((result) => result.passed).length,
    p95LatencyMs: percentile(latencies, 0.95),
    averageCostUsd: completed.length === 0 ? 0 : totalCostUsd / completed.length,
    totalCostUsd,
  };

  if (summary.p95LatencyMs >= 6000) {
    totalFailures++;
    console.log(`\n  ✗ p95 gecikme ${summary.p95LatencyMs}ms — eşik < 6000ms`);
  }

  if (compareVersion) {
    const baseline = loadBaseline(compareVersion);
    if (!baseline) {
      totalFailures++;
      console.log(`\n  ✗ karşılaştırma sonucu bulunamadı: ${compareVersion}`);
    } else if (
      baseline.averageCostUsd > 0 &&
      summary.averageCostUsd > baseline.averageCostUsd * 1.2
    ) {
      totalFailures++;
      console.log(
        `\n  ✗ ortalama maliyet $${summary.averageCostUsd.toFixed(4)} — ` +
          `baseline $${baseline.averageCostUsd.toFixed(4)} değerinin %120'sini aşıyor`,
      );
    }
  }

  mkdirSync(RESULTS_DIR, { recursive: true });
  const path = join(RESULTS_DIR, `${PROMPT_VERSION}_${Date.now()}.json`);
  writeFileSync(
    path,
    JSON.stringify(
      { promptVersion: PROMPT_VERSION, model: modelConfigs!.standard.id, summary, results },
      null,
      2,
    ),
  );
  console.log(`\nSonuç: ${path}`);
  console.log(
    `Özet: ${summary.passed}/${summary.cases} geçti, p95 ${summary.p95LatencyMs}ms, ` +
      `ortalama $${summary.averageCostUsd.toFixed(4)}/turn`,
  );
}

console.log(
  totalFailures === 0
    ? `\n✓ Tüm vakalar tutarlı${dryRun ? " (dry-run: model çağrılmadı)" : ""}.`
    : `\n✗ ${totalFailures} sorun bulundu.`,
);

if (totalFailures > 0) process.exit(1);

function percentile(values: number[], ratio: number): number {
  if (values.length === 0) return 0;
  return values[Math.min(values.length - 1, Math.ceil(values.length * ratio) - 1)];
}

function loadBaseline(version: string): EvalSummary | null {
  if (!existsSync(RESULTS_DIR)) return null;
  const candidates = readdirSync(RESULTS_DIR)
    .filter((file) => file.startsWith(`${version}_`) && file.endsWith(".json"))
    .sort()
    .reverse();
  for (const file of candidates) {
    const parsed = JSON.parse(readFileSync(join(RESULTS_DIR, file), "utf8"));
    if (parsed?.summary) return parsed.summary as EvalSummary;
  }
  return null;
}
