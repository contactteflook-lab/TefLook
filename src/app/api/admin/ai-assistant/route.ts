import { TEFLOOK_MATRIX_PROMPT } from "@/lib/teflook-age-matrix";
import { GoogleGenAI, type Content } from "@google/genai";
import { NextRequest } from "next/server";
import {
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import { ADMIN_RESEARCH_PATH } from "@/lib/admin-config";
import { canAccessAdminPath, type AdminPermissions } from "@/lib/admin-rbac";
import { readOnlyResearchContext } from "@/lib/research-readonly-context";
import {
  CHAT_QUESTION_LIMIT,
  NO_STORE_HEADERS,
  UUID_PATTERN,
  chatJson,
  conversationNotFound,
  ownedChatMessages,
  ownedChatSessions,
  type SavedChatMessage,
} from "./history";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

interface ChatMessageInput {
  role: "user" | "assistant" | "model";
  content: string;
}

function getMoroccoTodayStartIso(): string {
  const now = new Date();
  const moroccoOffsetMs = 60 * 60 * 1000;
  const moroccoNow = new Date(now.getTime() + moroccoOffsetMs);
  const startOfDay = new Date(
    Date.UTC(
      moroccoNow.getUTCFullYear(),
      moroccoNow.getUTCMonth(),
      moroccoNow.getUTCDate(),
      0,
      0,
      0
    ) - moroccoOffsetMs
  );
  return startOfDay.toISOString();
}

async function buildRbacScopedStoreContext(
  isSuperAdmin: boolean,
  permissions: AdminPermissions,
  queryText = ""
): Promise<{
  allowedModules: string[];
  restrictedModules: string[];
  canAccessResearch: boolean;
  data: Record<string, unknown>;
}> {
  const supabase = createServiceRoleSupabaseClient();
  const allowedModules: string[] = [];
  const restrictedModules: string[] = [];
  const data: Record<string, unknown> = {};

  const canOrders = isSuperAdmin || permissions.orders.view;
  const canFinancials =
    isSuperAdmin || permissions.overview.view || permissions.funnel_analytics.view;
  const canProducts = isSuperAdmin || permissions.products.view;
  const canCategories = isSuperAdmin || permissions.categories.view;
  const canReviews = isSuperAdmin || permissions.reviews.view;
  const canMessages = isSuperAdmin || permissions.contact_messages.view;
  const canNewsletter = isSuperAdmin || permissions.newsletter.view;
  const canTeam = isSuperAdmin || permissions.team_management.view;
  const canAccessResearch = canAccessAdminPath(
    ADMIN_RESEARCH_PATH,
    permissions,
    isSuperAdmin
  );

  if (canOrders) allowedModules.push("Commandes COD");
  else restrictedModules.push("Commandes COD");

  if (canFinancials) allowedModules.push("Vue d'ensemble & Analytics");
  else restrictedModules.push("Vue d'ensemble & Analytics (données financières)");

  if (canProducts) allowedModules.push("Catalogue Produits & Stock");
  else restrictedModules.push("Catalogue Produits & Stock");

  if (canCategories) allowedModules.push("Catégories d'éveil");
  else restrictedModules.push("Catégories d'éveil");

  if (canReviews) allowedModules.push("Avis & Témoignages");
  else restrictedModules.push("Avis & Témoignages");

  if (canMessages) allowedModules.push("Messages de Contact");
  else restrictedModules.push("Messages de Contact");

  if (canNewsletter) allowedModules.push("Newsletter");
  else restrictedModules.push("Newsletter");

  if (canTeam) allowedModules.push("Équipe & Accès");
  else restrictedModules.push("Équipe & Accès");

  if (canAccessResearch) {
    allowedModules.push(
      "Brand Lab — Business & Market Research & Product Hunter (Lecture seule)"
    );
  } else {
    restrictedModules.push(
      "Brand Lab — Business & Market Research & Product Hunter"
    );
  }

  const tasks: Promise<void>[] = [];
  const todayStartIso = getMoroccoTodayStartIso();

  if (canOrders) {
    tasks.push(
      (async () => {
        const { data: rows } = await supabase
          .from("orders")
          .select("id, customer_name, customer_city, total_mad, status, items, created_at")
          .order("created_at", { ascending: false })
          .limit(200);
        const orders = rows || [];
        const todayOrders = orders.filter(
          (o) => String(o.created_at || "") >= todayStartIso
        );
        const byStatus: Record<string, number> = {};
        let totalRevenueMad = 0;
        let todayRevenueMad = 0;

        for (const o of orders) {
          const st = String(o.status || "pending");
          byStatus[st] = (byStatus[st] || 0) + 1;
          if (st !== "cancelled") totalRevenueMad += Number(o.total_mad || 0);
        }
        for (const o of todayOrders) {
          if (o.status !== "cancelled") todayRevenueMad += Number(o.total_mad || 0);
        }

        data.orders = {
          totalOrders: orders.length,
          todayOrdersCount: todayOrders.length,
          confirmedOrdersCount: byStatus.confirmed || 0,
          pendingOrdersCount: byStatus.pending || 0,
          shippedOrdersCount: byStatus.shipped || 0,
          deliveredOrdersCount: byStatus.delivered || 0,
          cancelledOrdersCount: byStatus.cancelled || 0,
          byStatus,
          ...(canFinancials
            ? {
                totalRevenueMad: Math.round(totalRevenueMad * 100) / 100,
                todayRevenueMad: Math.round(todayRevenueMad * 100) / 100,
              }
            : {}),
          recentOrders: orders.slice(0, 12).map((o) => ({
            id: o.id,
            customer_name: o.customer_name,
            customer_city: o.customer_city,
            ...(canFinancials ? { total_mad: o.total_mad } : {}),
            status: o.status,
            created_at: o.created_at,
          })),
        };
      })()
    );
  }

  if (canProducts) {
    tasks.push(
      (async () => {
        const { data: rows } = await supabase
          .from("products")
          .select("id, title, price_mad, in_stock, category_slug")
          .limit(300);
        const products = rows || [];
        const outOfStock = products.filter((p) => p.in_stock === false);
        data.products = {
          totalProducts: products.length,
          inStockCount: products.length - outOfStock.length,
          outOfStockCount: outOfStock.length,
          outOfStockTitles: outOfStock.map((p) => String(p.title || "")),
          catalogSample: products.slice(0, 20).map((p) => ({
            title: p.title,
            price_mad: p.price_mad,
            in_stock: p.in_stock !== false,
            category_slug: p.category_slug,
          })),
        };
      })()
    );
  }

  if (canCategories) {
    tasks.push(
      (async () => {
        const { data: rows } = await supabase
          .from("categories")
          .select("name, slug")
          .limit(50);
        data.categories = {
          totalCategories: (rows || []).length,
          items: rows || [],
        };
      })()
    );
  }

  if (canReviews) {
    tasks.push(
      (async () => {
        const { data: rows } = await supabase
          .from("product_reviews")
          .select("author_name, rating, comment, is_verified, created_at")
          .order("created_at", { ascending: false })
          .limit(50);
        const reviews = rows || [];
        const avg =
          reviews.length > 0
            ? Math.round(
                (reviews.reduce((s, r) => s + Number(r.rating || 5), 0) /
                  reviews.length) *
                  10
              ) / 10
            : 0;
        data.reviews = {
          totalReviews: reviews.length,
          averageRating: avg,
          verifiedCount: reviews.filter((r) => r.is_verified).length,
          recentReviews: reviews.slice(0, 8),
        };
      })()
    );
  }

  if (canMessages) {
    tasks.push(
      (async () => {
        const { data: rows } = await supabase
          .from("contact_messages")
          .select("name, status, message, created_at")
          .order("created_at", { ascending: false })
          .limit(40);
        const msgs = rows || [];
        data.contact_messages = {
          totalMessages: msgs.length,
          unreadCount: msgs.filter((m) => m.status === "unread").length,
          recentMessages: msgs.slice(0, 8),
        };
      })()
    );
  }

  if (canNewsletter) {
    tasks.push(
      (async () => {
        const { data: rows } = await supabase
          .from("newsletter_subscribers")
          .select("status")
          .limit(1000);
        const subs = rows || [];
        data.newsletter = {
          totalSubscribers: subs.length,
          activeSubscribers: subs.filter((n) => n.status === "active").length,
        };
      })()
    );
  }

  if (canFinancials) {
    tasks.push(
      (async () => {
        const thirtyDaysAgoIso = new Date(
          Date.now() - 30 * 24 * 60 * 60 * 1000
        ).toISOString();
        const sevenDaysAgoIso = new Date(
          Date.now() - 7 * 24 * 60 * 60 * 1000
        ).toISOString();

        const [eventsRes, metricsRes] = await Promise.all([
          supabase
            .from("analytics_events")
            .select("created_at, visitor_id, session_id, event_type")
            .order("created_at", { ascending: false })
            .limit(15000),
          supabase
            .from("marketing_metrics")
            .select("id, ad_spend_mad, brand_searches, rewards_engagements, account_activations")
            .in("id", ["30d", "default"]),
        ]);

        const events = eventsRes.data || [];
        const eventsToday = events.filter(
          (e) => String(e.created_at || "") >= todayStartIso
        );
        const events7d = events.filter(
          (e) => String(e.created_at || "") >= sevenDaysAgoIso
        );
        const events30d = events.filter(
          (e) => String(e.created_at || "") >= thirtyDaysAgoIso
        );

        const countMetrics = (list: typeof events) => {
          const sessions = new Set(list.map((e) => e.session_id).filter(Boolean)).size;
          const visitors = new Set(list.map((e) => e.visitor_id).filter(Boolean)).size;
          const pageViews = list.filter((e) => e.event_type === "page_view").length;
          const addToCarts = list.filter((e) => e.event_type === "add_to_cart").length;
          return {
            impressions: sessions,
            totalVisits: sessions,
            uniqueVisitors: visitors,
            pageViews,
            addToCarts,
          };
        };

        const metricsRow =
          (metricsRes.data || []).find((m) => m.id === "30d") ||
          (metricsRes.data || []).find((m) => m.id === "default") ||
          null;

        data.analytics = {
          allTime: countMetrics(events),
          last30Days: countMetrics(events30d),
          last7Days: countMetrics(events7d),
          today: countMetrics(eventsToday),
          marketingMetrics: metricsRow
            ? {
                ad_spend_mad: Number(metricsRow.ad_spend_mad || 0),
                brand_searches: Number(metricsRow.brand_searches || 0),
                rewards_engagements: Number(metricsRow.rewards_engagements || 0),
                account_activations: Number(metricsRow.account_activations || 0),
              }
            : null,
        };
      })()
    );
  }

  if (canTeam) {
    tasks.push(
      (async () => {
        const { data: rows } = await supabase
          .from("admin_staff_roles")
          .select("full_name, email, role, is_active");
        const members = rows || [];
        data.team_management = {
          totalStaff: members.length,
          activeStaff: members.filter((m) => m.is_active).length,
          members,
        };
      })()
    );
  }

  // Strictly read-only access to Project 2 Research & Scraping data (only if authorized)
  if (canAccessResearch) {
    tasks.push(
      (async () => {
        data.research_and_hunter_readonly = await readOnlyResearchContext(
          queryText
        );
      })()
    );
  }

  await Promise.allSettled(tasks);
  return { allowedModules, restrictedModules, canAccessResearch, data };
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json().catch(() => null);

    // Existing callers can still send messages or { message, history } without saving.
    const persistent = body?.requestId !== undefined || body?.conversationId !== undefined;
    const requestId = body?.requestId;
    const conversationId = body?.conversationId ?? null;
    const question = typeof body?.message === "string" ? body.message.trim() : "";
    let lastMessageId: number | null = null;
    let rawMessages: ChatMessageInput[] = Array.isArray(body?.messages)
      ? body.messages
      : [
          ...(Array.isArray(body?.history) ? body.history : []),
          ...(typeof body?.message === "string"
            ? [{ role: "user" as const, content: body.message }]
            : []),
        ];

    const db = persistent ? createServiceRoleSupabaseClient() : null;
    if (db) {
      if (
        typeof requestId !== "string" || !UUID_PATTERN.test(requestId) ||
        (conversationId !== null &&
          (typeof conversationId !== "string" || !UUID_PATTERN.test(conversationId))) ||
        !question || question.length > CHAT_QUESTION_LIMIT
      ) {
        return chatJson({ error: "Message ou conversation invalide." }, 400);
      }

      const chatId = (conversationId ?? requestId).toLowerCase();
      const { data: conversation, error } = await ownedChatSessions(db, auth.userId)
        .eq("id", chatId)
        .maybeSingle();
      if (error) throw error;
      if (conversationId && !conversation) return conversationNotFound();

      let priorMessages: SavedChatMessage[] = [];
      if (conversation) {
        const { data: savedTurn, error: turnError } = await ownedChatMessages(db, auth.userId, chatId)
          .eq("request_id", requestId)
          .order("id")
          .returns<SavedChatMessage[]>();
        if (turnError) throw turnError;
        if (savedTurn.length === 2) {
          if (savedTurn[0].content !== question) {
            return chatJson({ error: "Cette requête a déjà été utilisée." }, 409);
          }
          const text = savedTurn[1].content;
          return chatJson({ conversationId: chatId, messages: savedTurn, text, reply: text });
        }

        const { data: recent, error: messagesError } = await ownedChatMessages(db, auth.userId, chatId)
          .order("id", { ascending: false })
          .limit(20)
          .returns<SavedChatMessage[]>();
        if (messagesError) throw messagesError;
        lastMessageId = recent[0]?.id ?? null;
        priorMessages = recent.reverse();
      }
      rawMessages = [...priorMessages, { role: "user", content: question }];
    }

    const normalizedMessages = rawMessages
      .filter(
        (m): m is ChatMessageInput =>
          Boolean(m) &&
          typeof m === "object" &&
          typeof m.content === "string" &&
          m.content.trim().length > 0 &&
          (m.role === "user" || m.role === "assistant" || m.role === "model")
      )
      .slice(-20);

    if (normalizedMessages.length === 0) {
      return Response.json(
        { error: "Aucun message fourni." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const lastMsg = normalizedMessages[normalizedMessages.length - 1];
    if (lastMsg.role !== "user") {
      return Response.json(
        { error: "Le dernier message doit provenir de l'utilisateur." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return chatJson(
        { error: "Configuration manquante : définissez GEMINI_API_KEY dans les variables d'environnement." },
        500
      );
    }

    // Build Gemini Content[] history (must start with a 'user' turn)
    const priorMessages = normalizedMessages.slice(0, -1);
    const firstUserIdx = priorMessages.findIndex((m) => m.role === "user");
    const cleanPrior =
      firstUserIdx >= 0 ? priorMessages.slice(firstUserIdx) : [];

    const history: Content[] = cleanPrior.map((m) => ({
      role: m.role === "user" ? "user" : "model",
      parts: [{ text: m.content.trim() }],
    }));

    const {
      allowedModules,
      restrictedModules,
      canAccessResearch,
      data,
    } = await buildRbacScopedStoreContext(
      auth.isSuperAdmin,
      auth.permissions,
      lastMsg.content.trim()
    );

    const userName =
      auth.fullName && auth.fullName.trim().length > 0
        ? auth.fullName.trim()
        : auth.email.split("@")[0];

    const systemInstruction = [
      "You are TefLook AI, an expert, ultra-concise internal assistant for TefLook Morocco (Cash on Delivery).",
      TEFLOOK_MATRIX_PROMPT,
      `Authenticated User Name: ${userName} (${auth.email}) | Role: ${
        auth.isSuperAdmin ? "Super Admin" : auth.role
      }.`,
      `Current UTC Time: ${new Date().toISOString()} (Morocco is UTC+1).`,
      "",
      "STRICT BEHAVIOR & STYLE RULES:",
      `1. PERSONALIZED ADDRESSING: Always greet and address the user by their actual account name ("${userName}").`,
      "2. ULTRA-PRECISE & DIRECT ANSWERS: Answer strictly and directly to the point using ONLY the exact facts/numbers requested. Do NOT add unrequested breakdowns, extra details, confirmation logs, or filler text.",
      `   - Example: If asked "ch7al mn commande jat lyoma?", reply directly like: "Salam ${userName}, jat 5 les commandes lyoma." (using the exact live count).`,
      "   - Example: If asked for a list or breakdown, give only that exact list concisely.",
      "3. LANGUAGE & TONE: Keep responses concise, sharp, and professional, strictly in Moroccan Darija (matching Arabic script or Latin/Francarabe if the user writes in Darija) OR formal French (if the user writes in French).",
      "",
      "STRICT RBAC SECURITY RULES:",
      `- AUTHORIZED modules for this user: ${allowedModules.join(", ") || "None"}.`,
      `- RESTRICTED modules (FORBIDDEN): ${restrictedModules.join(", ") || "None"}.`,
      "- If the user asks about ANY restricted module, refuse concisely in their language and state that their role does not have permission to access that section.",
      canAccessResearch
        ? "READ-ONLY RESEARCH & SCRAPING RULE: You have READ-ONLY visibility into TefLook's Market Research and Product Hunter scraping database when the current user is authorized. Answer questions, compare competitors, summarize trends, calculate margins, and recommend products based on this data, but NEVER attempt to modify, add, update, or delete any research or scraping records."
        : "BRAND LAB ACCESS DENIED: This user does NOT have permission to access Business & Market Research or Product Hunter data. If they ask about trends, competitors, sourcing, or research data, politely refuse and explain they need Brand Lab / Market Research permissions.",
      "",
      `LIVE AUTHORIZED STORE & RESEARCH DATA (JSON):\n${JSON.stringify(data)}`,
    ].join("\n");

    const ai = new GoogleGenAI({ apiKey });
    const chat = ai.chats.create({
      model: "gemini-3.5-flash-lite",
      history,
      config: {
        systemInstruction,
        temperature: 0.4,
        maxOutputTokens: 2048,
      },
    });

    const result = await chat.sendMessage({
      message: lastMsg.content.trim(),
    });

    const text = result.text?.trim() || "";
    if (!text) {
      return Response.json(
        { error: "Réponse vide reçue du modèle Gemini." },
        { status: 502, headers: NO_STORE_HEADERS }
      );
    }

    if (db) {
      const { data: savedTurn, error } = await db.rpc("save_admin_ai_chat_turn", {
        p_owner_id: auth.userId,
        p_session_id: conversationId,
        p_request_id: requestId,
        p_last_message_id: lastMessageId,
        p_question: question,
        p_reply: text,
      });
      if (error) {
        if (error.code === "PT404") return conversationNotFound();
        if (error.code === "PT409") return chatJson({ error: error.message }, 409);
        console.error("Admin AI chat save failed:", error);
        return chatJson({ error: "Impossible d'enregistrer la conversation." }, 500);
      }
      if (!Array.isArray(savedTurn) || savedTurn.length !== 2) {
        return chatJson({ error: "Impossible de confirmer l'enregistrement de la conversation." }, 500);
      }

      const messages: SavedChatMessage[] = savedTurn;
      const savedReply = messages[1].content;
      return chatJson({
        conversationId: (conversationId ?? requestId).toLowerCase(),
        messages,
        text: savedReply,
        reply: savedReply,
        role: auth.isSuperAdmin ? "admin" : auth.role,
        allowedModules,
      });
    }

    return Response.json(
      {
        text,
        reply: text,
        role: auth.isSuperAdmin ? "admin" : auth.role,
        allowedModules,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("POST /api/admin/ai-assistant exception:", err);
    return Response.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erreur serveur lors du traitement de votre demande.",
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
