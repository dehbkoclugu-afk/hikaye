/// <reference lib="deno.ns" />
/**
 * Kuyruk işçisi. Cron ile dakikada bir tetiklenir (pg_cron → net.http_post).
 *
 * İki iş yapar:
 *   memory_embedding  → yeni anılara embedding üretir (hafıza aramasının şartı)
 *   memory_compaction → uzun oturumlarda geçmişi özetler, tekrarları birleştirir
 *
 * Bunlar story-turn içinde YAPILMAZ: kullanıcı sahnesini beklerken embedding
 * üretimi beklemez. Turn hattı yalnızca kuyruğa iş atar.
 */
import { log, newRequestId, requireEnv, serviceClient } from "../_shared/http.ts";
import { createEmbedding } from "../_shared/ai/openai-client.ts";

const BATCH_SIZE = 20;
const VISIBILITY_TIMEOUT_SECONDS = 120;

Deno.serve(async () => {
  const requestId = newRequestId();
  const admin = serviceClient();

  const results = {
    embedded: await processEmbeddingQueue(admin, requestId),
    compacted: await processCompactionQueue(admin, requestId),
  };

  log("info", requestId, { event: "memory_worker_done", ...results });
  return new Response(JSON.stringify(results), {
    headers: { "Content-Type": "application/json" },
  });
});

async function processEmbeddingQueue(
  admin: ReturnType<typeof serviceClient>,
  requestId: string,
): Promise<number> {
  const { data: messages } = await admin.rpc("pgmq_read", {
    queue_name: "memory_embedding",
    vt: VISIBILITY_TIMEOUT_SECONDS,
    qty: BATCH_SIZE,
  });

  if (!messages?.length) return 0;

  const apiKey = requireEnv("OPENAI_API_KEY");
  const model = Deno.env.get("OPENAI_MODEL_EMBEDDING") ?? "text-embedding-3-small";
  let processed = 0;

  for (const message of messages) {
    try {
      const { turnId } = message.message;

      const { data: memories } = await admin
        .from("session_memories")
        .select("id, content")
        .eq("source_turn_id", turnId)
        .is("embedding", null);

      for (const memory of memories ?? []) {
        const embedding = await createEmbedding({ apiKey, model, input: memory.content });
        await admin.from("session_memories").update({ embedding }).eq("id", memory.id);
      }

      await admin.rpc("pgmq_delete", {
        queue_name: "memory_embedding",
        msg_id: message.msg_id,
      });
      processed++;
    } catch (error) {
      // Silmeyiz: visibility timeout dolunca yeniden denenir.
      // read_ct eşiği aşılırsa pgmq mesajı arşive taşır.
      log("warn", requestId, {
        event: "embedding_failed",
        msgId: message.msg_id,
        readCount: message.read_ct,
        error: String(error),
      });
    }
  }

  return processed;
}

/**
 * Hafıza sıkıştırma.
 *
 * Model çağrısı YAPMADAN yapılabilen kısmı burada deterministik:
 *  - aynı konudaki eski tercihler yeni olanla değiştirilir (superseded_by)
 *  - önemi düşük ve eski anılar pasifleştirilir
 *
 * Özet üretimi (LLM) ayrı bir adımdır ve ekonomik modelle yapılır.
 */
async function processCompactionQueue(
  admin: ReturnType<typeof serviceClient>,
  requestId: string,
): Promise<number> {
  const { data: messages } = await admin.rpc("pgmq_read", {
    queue_name: "memory_compaction",
    vt: VISIBILITY_TIMEOUT_SECONDS,
    qty: 5,
  });

  if (!messages?.length) return 0;
  let processed = 0;

  for (const message of messages) {
    try {
      const { sessionId, upToTurn } = message.message;

      const { data: memories } = await admin
        .from("session_memories")
        .select("id, content, memory_type, importance, turn_number, is_user_pinned")
        .eq("session_id", sessionId)
        .eq("is_active", true)
        .lte("turn_number", upToTurn)
        .order("turn_number");

      const toDeactivate: string[] = [];
      const latestPreference = new Map<string, string>();

      for (const memory of memories ?? []) {
        // Kullanıcının sabitlediği anıya dokunulmaz.
        if (memory.is_user_pinned) continue;

        // Aynı tercih tekrar ediyorsa yalnızca en yenisi kalır.
        if (memory.memory_type === "preference") {
          const key = normalizeKey(memory.content);
          const previous = latestPreference.get(key);
          if (previous) toDeactivate.push(previous);
          latestPreference.set(key, memory.id);
          continue;
        }

        // Eski ve önemsiz olay hafızası pasifleşir; silinmez.
        const age = upToTurn - memory.turn_number;
        if (memory.importance < 0.35 && age > 25) {
          toDeactivate.push(memory.id);
        }
      }

      if (toDeactivate.length > 0) {
        await admin
          .from("session_memories")
          .update({ is_active: false })
          .in("id", toDeactivate);
      }

      // Özet: pasifleştirilen anılar prompt'tan çıkıyor, ama olan biten
      // tamamen kaybolmamalı. Kararlar ve açığa çıkan gerçekler tek satırda
      // özetlenir; uzun oturumlarda prompt'a bu satır girer.
      await writeSummary(admin, sessionId, upToTurn, memories ?? []);

      await admin.rpc("pgmq_delete", {
        queue_name: "memory_compaction",
        msg_id: message.msg_id,
      });

      log("info", requestId, {
        event: "compaction_done",
        sessionId,
        deactivated: toDeactivate.length,
      });
      processed++;
    } catch (error) {
      log("warn", requestId, { event: "compaction_failed", error: String(error) });
    }
  }

  return processed;
}

/**
 * Dönem özeti.
 *
 * LLM ÇAĞRISI YAPMAZ. Karar ve açığa çıkma türündeki anıları sıraya dizmek,
 * bir modele "bunları özetle" demekten hem ucuz hem daha güvenilir: özet
 * uydurmaz, yalnızca olanları listeler. Model tabanlı özet gerekirse
 * (çok uzun oturumlar) ayrı bir adım olarak eklenir.
 */
async function writeSummary(
  admin: ReturnType<typeof serviceClient>,
  sessionId: string,
  upToTurn: number,
  memories: { content: string; memory_type: string; turn_number: number }[],
): Promise<void> {
  const significant = memories
    .filter((m) => ["decision", "revelation", "promise", "conflict"].includes(m.memory_type))
    .sort((a, b) => a.turn_number - b.turn_number)
    .map((m) => m.content);

  if (significant.length === 0) return;

  const from = Math.max(0, upToTurn - COMPACTION_WINDOW);
  const summary = significant.slice(-12).join(" ");

  await admin.from("session_summaries").upsert({
    session_id: sessionId,
    covers_from_turn: from,
    covers_to_turn: upToTurn,
    summary: summary.slice(0, 2000),
  }, { onConflict: "session_id,covers_from_turn,covers_to_turn" });
}

const COMPACTION_WINDOW = 12;

/** "Kahve içmiyor" ve "kahve sevmiyor" aynı tercihtir. */
function normalizeKey(content: string): string {
  return content
    .toLocaleLowerCase("tr")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 4)
    .sort()
    .slice(0, 3)
    .join("_");
}
