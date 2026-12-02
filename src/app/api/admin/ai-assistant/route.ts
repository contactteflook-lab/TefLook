import { NextRequest, NextResponse } from "next/server";
import {
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

interface ChatMessageInput {
  role: "user" | "assistant";
  content: string;
}

interface PermittedStoreContext {
  allowedModules: string[];
  restrictedModules: string[];
  orders?: {
    totalCount: number;
    byStatus: Record<string, number>;
    totalRevenueMad?: number;
    recentOrders: Array<{
      id: string;
      customer_name: string;
      customer_city: string;
      total_mad: number;
      status: string;
      created_at: string;
    }>;
  };
  products?: {
    totalCount: number;
    inStockCount: number;
    outOfStockCount: number;
    outOfStockTitles: string[];
    sampleProducts: Array<{
      title: string;
      price_mad: number;
      in_stock: boolean;
      category_slug: string;
    }>;
  };
  categories?: {
    totalCount: number;
    names: string[];
  };
  reviews?: {
    totalCount: number;
    averageRating: number;
    verifiedCount: number;
    recentReviews: Array<{
      author_name: string;
      rating: number;
      comment: string;
      is_verified: boolean;
    }>;
  };
  contact_messages?: {
    totalCount: number;
    unreadCount: number;
    recentMessages: Array<{
      name: string;
      status: string;
      message: string;
      created_at: string;
    }>;
  };
  newsletter?: {
    totalCount: number;
    activeCount: number;
  };
  team_management?: {
    staffCount: number;
    activeStaffCount: number;
  };
}

async function buildRbacScopedContext(
  isSuperAdmin: boolean,
  permissions: Awaited<ReturnType<typeof requireAdminApiAuth>> extends infer T
    ? T extends { authorized: true; permissions: infer P }
      ? P
      : never
    : never
): Promise<PermittedStoreContext> {
  const supabase = createServiceRoleSupabaseClient();
  const allowedModules: string[] = [];
  const restrictedModules: string[] = [];
  const ctx: PermittedStoreContext = { allowedModules, restrictedModules };

  const canOrders = isSuperAdmin || permissions.orders.view;
  const canFinancials =
    isSuperAdmin || permissions.overview.view || permissions.funnel_analytics.view;
  const canProducts = isSuperAdmin || permissions.products.view;
  const canCategories = isSuperAdmin || permissions.categories.view;
  const canReviews = isSuperAdmin || permissions.reviews.view;
  const canMessages = isSuperAdmin || permissions.contact_messages.view;
  const canNewsletter = isSuperAdmin || permissions.newsletter.view;
  const canTeam = isSuperAdmin || permissions.team_management.view;

  if (canOrders) allowedModules.push("Commandes COD");
  else restrictedModules.push("Commandes COD");

  if (canFinancials) allowedModules.push("Vue d'ensemble & Analytics");
  else restrictedModules.push("Vue d'ensemble & Analytics (données financières)");

  if (canProducts) allowedModules.push("Catalogue Produits");
  else restrictedModules.push("Catalogue Produits");

  if (canCategories) allowedModules.push("Catégories");
  else restrictedModules.push("Catégories");

  if (canReviews) allowedModules.push("Avis & Témoignages");
  else restrictedModules.push("Avis & Témoignages");

  if (canMessages) allowedModules.push("Messages de Contact");
  else restrictedModules.push("Messages de Contact");

  if (canNewsletter) allowedModules.push("Newsletter");
  else restrictedModules.push("Newsletter");

  if (canTeam) allowedModules.push("Équipe & Accès");
  else restrictedModules.push("Équipe & Accès");

  // Only query tables the user is explicitly permitted to view
  const tasks: Promise<void>[] = [];

  if (canOrders) {
    tasks.push(
      (async () => {
        const { data } = await supabase
          .from("orders")
          .select("id, customer_name, customer_city, total_mad, status, created_at")
          .order("created_at", { ascending: false })
          .limit(50);
        const rows = data || [];
        const byStatus: Record<string, number> = {};
        let revenue = 0;
        for (const r of rows) {
          const st = String(r.status || "pending");
          byStatus[st] = (byStatus[st] || 0) + 1;
          if (st !== "cancelled") {
            revenue += Number(r.total_mad || 0);
          }
        }
        ctx.orders = {
          totalCount: rows.length,
          byStatus,
          ...(canFinancials ? { totalRevenueMad: Math.round(revenue) } : {}),
          recentOrders: rows.slice(0, 8).map((r) => ({
            id: String(r.id),
            customer_name: String(r.customer_name || ""),
            customer_city: String(r.customer_city || ""),
            total_mad: Number(r.total_mad || 0),
            status: String(r.status || "pending"),
            created_at: String(r.created_at || ""),
          })),
        };
      })()
    );
  }

  if (canProducts) {
    tasks.push(
      (async () => {
        const { data } = await supabase
          .from("products")
          .select("title, price_mad, in_stock, category_slug")
          .limit(100);
        const rows = data || [];
        const outOfStock = rows.filter((p) => p.in_stock === false);
        ctx.products = {
          totalCount: rows.length,
          inStockCount: rows.length - outOfStock.length,
          outOfStockCount: outOfStock.length,
          outOfStockTitles: outOfStock.map((p) => String(p.title || "")).slice(0, 15),
          sampleProducts: rows.slice(0, 12).map((p) => ({
            title: String(p.title || ""),
            price_mad: Number(p.price_mad || 0),
            in_stock: p.in_stock !== false,
            category_slug: String(p.category_slug || ""),
          })),
        };
      })()
    );
  }

  if (canCategories) {
    tasks.push(
      (async () => {
        const { data } = await supabase.from("categories").select("name").limit(50);
        const rows = data || [];
        ctx.categories = {
          totalCount: rows.length,
          names: rows.map((c) => String(c.name || "")).filter(Boolean),
        };
      })()
    );
  }

  if (canReviews) {
    tasks.push(
      (async () => {
        const { data } = await supabase
          .from("product_reviews")
          .select("author_name, rating, comment, is_verified")
          .order("created_at", { ascending: false })
          .limit(30);
        const rows = data || [];
        const avg =
          rows.length > 0
            ? Math.round(
                (rows.reduce((s, r) => s + Number(r.rating || 5), 0) / rows.length) *
                  10
              ) / 10
            : 0;
        ctx.reviews = {
          totalCount: rows.length,
          averageRating: avg,
          verifiedCount: rows.filter((r) => r.is_verified).length,
          recentReviews: rows.slice(0, 5).map((r) => ({
            author_name: String(r.author_name || ""),
            rating: Number(r.rating || 5),
            comment: String(r.comment || "").slice(0, 140),
            is_verified: Boolean(r.is_verified),
          })),
        };
      })()
    );
  }

  if (canMessages) {
    tasks.push(
      (async () => {
        const { data } = await supabase
          .from("contact_messages")
          .select("name, status, message, created_at")
          .order("created_at", { ascending: false })
          .limit(30);
        const rows = data || [];
        ctx.contact_messages = {
          totalCount: rows.length,
          unreadCount: rows.filter((m) => m.status === "unread").length,
          recentMessages: rows.slice(0, 5).map((m) => ({
            name: String(m.name || ""),
            status: String(m.status || "unread"),
            message: String(m.message || "").slice(0, 120),
            created_at: String(m.created_at || ""),
          })),
        };
      })()
    );
  }

  if (canNewsletter) {
    tasks.push(
      (async () => {
        const { data } = await supabase
          .from("newsletter_subscribers")
          .select("status")
          .limit(500);
        const rows = data || [];
        ctx.newsletter = {
          totalCount: rows.length,
          activeCount: rows.filter((n) => n.status === "active").length,
        };
      })()
    );
  }

  if (canTeam) {
    tasks.push(
      (async () => {
        const { data } = await supabase
          .from("admin_staff_roles")
          .select("is_active");
        const rows = data || [];
        ctx.team_management = {
          staffCount: rows.length,
          activeStaffCount: rows.filter((s) => s.is_active).length,
        };
      })()
    );
  }

  await Promise.allSettled(tasks);
  return ctx;
}

function buildDeterministicFallbackReply(
  question: string,
  ctx: PermittedStoreContext
): string {
  const q = question.toLowerCase();

  if (
    (q.includes("commande") || q.includes("order") || q.includes("chiffre") || q.includes("revenu") || q.includes("ventes")) &&
    !ctx.orders
  ) {
    return "Accès restreint : votre rôle ne vous autorise pas à consulter les données de Commandes COD.";
  }

  if ((q.includes("stock") || q.includes("produit")) && !ctx.products) {
    return "Accès restreint : votre rôle ne vous autorise pas à consulter le Catalogue Produits.";
  }

  if ((q.includes("avis") || q.includes("commentaire") || q.includes("review")) && !ctx.reviews) {
    return "Accès restreint : votre rôle ne vous autorise pas à consulter les Avis & Témoignages.";
  }

  if ((q.includes("message") || q.includes("contact")) && !ctx.contact_messages) {
    return "Accès restreint : votre rôle ne vous autorise pas à consulter les Messages de Contact.";
  }

  if ((q.includes("équipe") || q.includes("staff") || q.includes("membre")) && !ctx.team_management) {
    return "Accès restreint : votre rôle ne vous autorise pas à consulter la section Équipe & Accès.";
  }

  const lines: string[] = [];

  if (ctx.orders && (q.includes("commande") || q.includes("order") || q.includes("revenu") || q.includes("chiffre") || q.includes("vente") || q.includes("résumé") || q.includes("bilan"))) {
    const statusParts = Object.entries(ctx.orders.byStatus)
      .map(([k, v]) => `${k}: ${v}`)
      .join(", ");
    lines.push(
      `• **Commandes COD** (${ctx.orders.totalCount} récentes) : ${statusParts || "aucune"}.` +
        (typeof ctx.orders.totalRevenueMad === "number"
          ? ` Volume total (hors annulées) : **${ctx.orders.totalRevenueMad} MAD**.`
          : "")
    );
  }

  if (ctx.products && (q.includes("produit") || q.includes("stock") || q.includes("rupture") || q.includes("résumé") || q.includes("bilan"))) {
    lines.push(
      `• **Catalogue Produits** : ${ctx.products.totalCount} produits (${ctx.products.inStockCount} en stock, ${ctx.products.outOfStockCount} en rupture).` +
        (ctx.products.outOfStockTitles.length > 0
          ? ` Ruptures : ${ctx.products.outOfStockTitles.join(", ")}.`
          : "")
    );
  }

  if (ctx.reviews && (q.includes("avis") || q.includes("review") || q.includes("note") || q.includes("résumé") || q.includes("bilan"))) {
    lines.push(
      `• **Avis & Témoignages** : ${ctx.reviews.totalCount} avis récents, note moyenne **${ctx.reviews.averageRating}/5** (${ctx.reviews.verifiedCount} vérifiés).`
    );
  }

  if (ctx.contact_messages && (q.includes("message") || q.includes("contact") || q.includes("résumé") || q.includes("bilan"))) {
    lines.push(
      `• **Messages de Contact** : ${ctx.contact_messages.totalCount} messages (${ctx.contact_messages.unreadCount} non lus).`
    );
  }

  if (ctx.newsletter && (q.includes("newsletter") || q.includes("abonné"))) {
    lines.push(
      `• **Newsletter** : ${ctx.newsletter.activeCount} abonnés actifs sur ${ctx.newsletter.totalCount}.`
    );
  }

  if (lines.length === 0) {
    lines.push(
      `Voici les modules autorisés pour votre session : **${ctx.allowedModules.join(", ") || "aucun"}**.`
    );
    if (ctx.orders) {
      lines.push(`• Commandes récentes : **${ctx.orders.totalCount}**`);
    }
    if (ctx.products) {
      lines.push(
        `• Produits : **${ctx.products.totalCount}** (${ctx.products.outOfStockCount} en rupture)`
      );
    }
    if (ctx.contact_messages) {
      lines.push(
        `• Messages non lus : **${ctx.contact_messages.unreadCount}**`
      );
    }
    lines.push(
      "Posez-moi une question précise sur l'un de vos modules autorisés (ex. : *Quels produits sont en rupture ?*, *Résumé des commandes récentes*)."
    );
  }

  return lines.join("\n");
}

async function generateLlmReply(
  systemPrompt: string,
  history: ChatMessageInput[],
  userMessage: string
): Promise<string | null> {
  const geminiKey =
    process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();

  if (geminiKey) {
    try {
      const contents = [
        ...history.slice(-8).map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
        { role: "user", parts: [{ text: userMessage }] },
      ];

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
          geminiKey
        )}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents,
            generationConfig: { temperature: 0.3, maxOutputTokens: 600 },
          }),
        }
      );

      if (res.ok) {
        const json = await res.json();
        const text =
          json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
        if (text) return text;
      }
    } catch {
      // Fallback below
    }
  }

  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (openaiKey) {
    try {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          temperature: 0.3,
          max_tokens: 600,
          messages: [
            { role: "system", content: systemPrompt },
            ...history.slice(-8),
            { role: "user", content: userMessage },
          ],
        }),
      });
      if (res.ok) {
        const json = await res.json();
        const text = json?.choices?.[0]?.message?.content?.trim() || null;
        if (text) return text;
      }
    } catch {
      // Fallback below
    }
  }

  return null;
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json().catch(() => null);
    const message =
      typeof body?.message === "string" ? body.message.trim().slice(0, 1000) : "";
    const history: ChatMessageInput[] = Array.isArray(body?.history)
      ? body.history
          .filter(
            (m: unknown): m is ChatMessageInput =>
              Boolean(m) &&
              typeof m === "object" &&
              ((m as ChatMessageInput).role === "user" ||
                (m as ChatMessageInput).role === "assistant") &&
              typeof (m as ChatMessageInput).content === "string"
          )
          .slice(-8)
      : [];

    if (!message) {
      return NextResponse.json(
        { error: "Message requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const contextData = await buildRbacScopedContext(
      auth.isSuperAdmin,
      auth.permissions
    );

    const systemPrompt = [
      "Tu es TefLook AI Assistant, l'assistant interne de la console de gestion TefLook Maroc (jouets Montessori & sécurité enfant, paiement COD).",
      `Utilisateur connecté : ${auth.fullName} (${auth.email}), Rôle : ${
        auth.isSuperAdmin ? "Super Admin" : auth.role
      }.`,
      `Modules AUTORISÉS pour cet utilisateur : ${
        contextData.allowedModules.join(", ") || "aucun"
      }.`,
      `Modules RESTREINTS (accès interdit) : ${
        contextData.restrictedModules.join(", ") || "aucun"
      }.`,
      "RÈGLE DE SÉCURITÉ STRICTE : Tu ne dois répondre qu'à partir des données des modules AUTORISÉS fournies ci-dessous. Si l'utilisateur pose une question sur un module RESTREINT, refuse poliment en indiquant que son rôle n'a pas accès à cette section.",
      "Réponds de façon concise, claire et structurée en français.",
      `Données autorisées en temps réel (JSON) :\n${JSON.stringify(contextData)}`,
    ].join("\n\n");

    const llmReply = await generateLlmReply(systemPrompt, history, message);
    const reply = llmReply || buildDeterministicFallbackReply(message, contextData);

    return NextResponse.json(
      {
        reply,
        role: auth.isSuperAdmin ? "admin" : auth.role,
        allowedModules: contextData.allowedModules,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("POST /api/admin/ai-assistant exception:", err);
    return NextResponse.json(
      { error: "Erreur serveur lors du traitement de votre demande." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
