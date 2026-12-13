import { NextRequest } from "next/server";
import { z } from "zod";
import { extractWhatsAppInsights, limitObservationText, redactContactDetails } from "@/lib/customer-persona-ingestion";
import { json, withPersonaAccess } from "@/lib/customer-persona-server";

export const maxDuration = 60;

const candidateBatch = z.array(z.object({
  id: z.string().uuid(),
  conversation_id: z.string().uuid(),
  body: z.string(),
  customer_name: z.string().nullable(),
  pending_customer_name: z.string().nullable(),
}));

export function POST(req: NextRequest) {
  return withPersonaAccess(req, true, async (db) => {
    const { data, error } = await db.rpc("customer_persona_whatsapp_candidates");
    if (error) throw error;
    const candidates = candidateBatch.parse(data);
    if (!candidates.length) return json({ entry: null, analyzed: 0 });
    if (!process.env.GEMINI_API_KEY?.trim()) return json({ error: "Gemini n’est pas configuré." }, 503);

    const names = [...new Set(candidates.flatMap((message) =>
      [message.customer_name, message.pending_customer_name].filter((name): name is string => Boolean(name))))];
    const conversations = new Map<string, string[]>();
    for (const { conversation_id, body } of [...candidates].reverse()) {
      const thread = conversations.get(conversation_id) ?? [];
      thread.push(limitObservationText(redactContactDetails(body, names), 2000));
      conversations.set(conversation_id, thread);
    }
    const result = await extractWhatsAppInsights([...conversations.values()]);
    if (!result) return json({ error: "Gemini n’a pas pu analyser ces messages. Réessayez." }, 502);

    const saved = await db.rpc("save_customer_persona_whatsapp_batch", {
      message_ids: candidates.map(({ id }) => id),
      insights: limitObservationText(redactContactDetails(result.insights, names), 8000),
    });
    if (saved.error?.code === "PT409") {
      return json({ error: "Une autre analyse a traité certains messages. Relancez l’analyse pour lire les messages restants." }, 409);
    }
    if (saved.error) throw saved.error;
    return json({ entry: saved.data, analyzed: candidates.length });
  });
}
