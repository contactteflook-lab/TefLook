import { NextRequest, NextResponse } from "next/server";
import {
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import type { AdminPermissions } from "@/lib/admin-rbac";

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

interface ToolDef {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, { type: string; description: string; enum?: string[] }>;
    required?: string[];
  };
}

function getTimeframeStartIso(timeframe: string): string | null {
  const now = new Date();
  if (timeframe === "today") {
    // Morocco / Casablanca is UTC+1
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
  if (timeframe === "7d") {
    return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  }
  if (timeframe === "30d") {
    return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  }
  return null;
}

function getAuthorizedToolDefs(
  isSuperAdmin: boolean,
  permissions: AdminPermissions
): {
  tools: ToolDef[];
  allowedModules: string[];
  restrictedModules: string[];
} {
  const tools: ToolDef[] = [];
  const allowedModules: string[] = [];
  const restrictedModules: string[] = [];

  const canOrders = isSuperAdmin || permissions.orders.view;
  const canFinancials =
    isSuperAdmin || permissions.overview.view || permissions.funnel_analytics.view;
  const canProducts = isSuperAdmin || permissions.products.view;
  const canReviews = isSuperAdmin || permissions.reviews.view;
  const canMessages = isSuperAdmin || permissions.contact_messages.view;
  const canNewsletter = isSuperAdmin || permissions.newsletter.view;
  const canTeam = isSuperAdmin || permissions.team_management.view;

  if (canOrders) {
    allowedModules.push("Commandes COD");
    tools.push({
      name: "query_cod_orders",
      description:
        "Query live Cash on Delivery (COD) orders from Supabase. Use for order counts, today's orders, status breakdown, or searching by customer name/city.",
      parameters: {
        type: "object",
        properties: {
          timeframe: {
            type: "string",
            description: "Time window: today, 7d, 30d, or all",
            enum: ["today", "7d", "30d", "all"],
          },
          status: {
            type: "string",
            description: "Optional status filter",
            enum: ["pending", "confirmed", "shipped", "delivered", "cancelled"],
          },
          search: {
            type: "string",
            description: "Optional customer name or city search",
          },
        },
      },
    });
  } else {
    restrictedModules.push("Commandes COD");
  }

  if (canProducts) {
    allowedModules.push("Catalogue Produits & Stock");
    tools.push({
      name: "query_products_stock",
      description:
        "Query live products and stock availability from Supabase (in_stock vs out_of_stock counts, product titles, prices).",
      parameters: {
        type: "object",
        properties: {
          filter: {
            type: "string",
            description: "Filter by stock status",
            enum: ["all", "in_stock", "out_of_stock"],
          },
          search: {
            type: "string",
            description: "Optional product title keyword",
          },
        },
      },
    });
  } else {
    restrictedModules.push("Catalogue Produits & Stock");
  }

  if (canReviews) {
    allowedModules.push("Avis & Témoignages");
    tools.push({
      name: "query_reviews",
      description:
        "Query customer product reviews, average rating, verified count, and latest comments.",
      parameters: {
        type: "object",
        properties: {
          verifiedOnly: {
            type: "string",
            description: "Set 'true' to filter verified buyer reviews only",
            enum: ["true", "false"],
          },
        },
      },
    });
  } else {
    restrictedModules.push("Avis & Témoignages");
  }

  if (canMessages) {
    allowedModules.push("Messages de Contact");
    tools.push({
      name: "query_contact_messages",
      description:
        "Query customer contact inquiries, unread message count, and latest messages.",
      parameters: {
        type: "object",
        properties: {
          status: {
            type: "string",
            description: "Filter by read/unread status",
            enum: ["all", "unread", "read"],
          },
        },
      },
    });
  } else {
    restrictedModules.push("Messages de Contact");
  }

  if (canNewsletter) {
    allowedModules.push("Newsletter");
    tools.push({
      name: "query_newsletter",
      description: "Query newsletter subscriber counts (total and active).",
      parameters: {
        type: "object",
        properties: {},
      },
    });
  } else {
    restrictedModules.push("Newsletter");
  }

  if (canFinancials) {
    allowedModules.push("Vue d'ensemble & Analytics");
    tools.push({
      name: "query_sales_analytics",
      description:
        "Query total sales revenue (MAD) and order conversion summary for a timeframe.",
      parameters: {
        type: "object",
        properties: {
          timeframe: {
            type: "string",
            description: "Time window: today, 7d, 30d, or all",
            enum: ["today", "7d", "30d", "all"],
          },
        },
      },
    });
  } else {
    restrictedModules.push("Vue d'ensemble & Analytics (données financières)");
  }

  if (canTeam) {
    allowedModules.push("Équipe & Accès");
    tools.push({
      name: "query_team_staff",
      description:
        "Query admin staff accounts, roles (manager/viewer), and active/suspended counts.",
      parameters: {
        type: "object",
        properties: {},
      },
    });
  } else {
    restrictedModules.push("Équipe & Accès");
  }

  return { tools, allowedModules, restrictedModules };
}

async function executeAuthorizedTool(
  name: string,
  args: Record<string, unknown>,
  isSuperAdmin: boolean,
  permissions: AdminPermissions
): Promise<Record<string, unknown>> {
  const supabase = createServiceRoleSupabaseClient();
  const canFinancials =
    isSuperAdmin || permissions.overview.view || permissions.funnel_analytics.view;

  if (name === "query_cod_orders") {
    if (!isSuperAdmin && !permissions.orders.view) {
      return { error: "RBAC_DENIED: orders.view permission required." };
    }

    const timeframe = typeof args.timeframe === "string" ? args.timeframe : "all";
    const status = typeof args.status === "string" ? args.status : "";
    const search = typeof args.search === "string" ? args.search.trim().toLowerCase() : "";
    const sinceIso = getTimeframeStartIso(timeframe);

    let query = supabase
      .from("orders")
      .select("id, customer_name, customer_city, total_mad, status, items, created_at")
      .order("created_at", { ascending: false })
      .limit(200);

    if (sinceIso) query = query.gte("created_at", sinceIso);
    if (status) query = query.eq("status", status);

    const { data, error } = await query;
    if (error) return { error: error.message };

    let rows = data || [];
    if (search) {
      rows = rows.filter(
        (r) =>
          String(r.customer_name || "").toLowerCase().includes(search) ||
          String(r.customer_city || "").toLowerCase().includes(search) ||
          String(r.id || "").toLowerCase().includes(search)
      );
    }

    const byStatus: Record<string, number> = {};
    let totalRevenueMad = 0;
    for (const r of rows) {
      const st = String(r.status || "pending");
      byStatus[st] = (byStatus[st] || 0) + 1;
      if (st !== "cancelled") totalRevenueMad += Number(r.total_mad || 0);
    }

    return {
      timeframe,
      totalOrders: rows.length,
      byStatus,
      ...(canFinancials ? { totalRevenueMad: Math.round(totalRevenueMad * 100) / 100 } : {}),
      recentOrders: rows.slice(0, 10).map((r) => ({
        id: r.id,
        customer_name: r.customer_name,
        customer_city: r.customer_city,
        ...(canFinancials ? { total_mad: r.total_mad } : {}),
        status: r.status,
        created_at: r.created_at,
      })),
    };
  }

  if (name === "query_products_stock") {
    if (!isSuperAdmin && !permissions.products.view) {
      return { error: "RBAC_DENIED: products.view permission required." };
    }

    const filter = typeof args.filter === "string" ? args.filter : "all";
    const search = typeof args.search === "string" ? args.search.trim().toLowerCase() : "";

    const { data, error } = await supabase
      .from("products")
      .select("id, title, price_mad, in_stock, category_slug")
      .limit(300);

    if (error) return { error: error.message };

    let rows = data || [];
    const totalAll = rows.length;
    const inStockAll = rows.filter((p) => p.in_stock !== false).length;
    const outOfStockAll = totalAll - inStockAll;

    if (filter === "in_stock") rows = rows.filter((p) => p.in_stock !== false);
    else if (filter === "out_of_stock") rows = rows.filter((p) => p.in_stock === false);

    if (search) {
      rows = rows.filter((p) =>
        String(p.title || "").toLowerCase().includes(search)
      );
    }

    return {
      totalProductsInCatalog: totalAll,
      inStockCount: inStockAll,
      outOfStockCount: outOfStockAll,
      matchingCount: rows.length,
      products: rows.slice(0, 20).map((p) => ({
        title: p.title,
        price_mad: p.price_mad,
        in_stock: p.in_stock !== false,
        category_slug: p.category_slug,
      })),
    };
  }

  if (name === "query_reviews") {
    if (!isSuperAdmin && !permissions.reviews.view) {
      return { error: "RBAC_DENIED: reviews.view permission required." };
    }

    const { data, error } = await supabase
      .from("product_reviews")
      .select("author_name, rating, comment, is_verified, created_at")
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) return { error: error.message };

    let rows = data || [];
    if (args.verifiedOnly === "true") {
      rows = rows.filter((r) => r.is_verified);
    }

    const avg =
      rows.length > 0
        ? Math.round(
            (rows.reduce((s, r) => s + Number(r.rating || 5), 0) / rows.length) * 10
          ) / 10
        : 0;

    return {
      totalReviews: rows.length,
      averageRating: avg,
      verifiedCount: rows.filter((r) => r.is_verified).length,
      recentReviews: rows.slice(0, 8),
    };
  }

  if (name === "query_contact_messages") {
    if (!isSuperAdmin && !permissions.contact_messages.view) {
      return { error: "RBAC_DENIED: contact_messages.view permission required." };
    }

    const status = typeof args.status === "string" ? args.status : "all";
    let query = supabase
      .from("contact_messages")
      .select("name, email, phone, status, message, created_at")
      .order("created_at", { ascending: false })
      .limit(50);

    if (status === "unread" || status === "read") {
      query = query.eq("status", status);
    }

    const { data, error } = await query;
    if (error) return { error: error.message };

    const rows = data || [];
    return {
      totalMessages: rows.length,
      unreadCount: rows.filter((m) => m.status === "unread").length,
      recentMessages: rows.slice(0, 8),
    };
  }

  if (name === "query_newsletter") {
    if (!isSuperAdmin && !permissions.newsletter.view) {
      return { error: "RBAC_DENIED: newsletter.view permission required." };
    }

    const { data, error } = await supabase
      .from("newsletter_subscribers")
      .select("status")
      .limit(1000);

    if (error) return { error: error.message };
    const rows = data || [];
    return {
      totalSubscribers: rows.length,
      activeSubscribers: rows.filter((n) => n.status === "active").length,
    };
  }

  if (name === "query_sales_analytics") {
    if (!canFinancials) {
      return { error: "RBAC_DENIED: overview.view or funnel_analytics.view required." };
    }

    const timeframe = typeof args.timeframe === "string" ? args.timeframe : "30d";
    const sinceIso = getTimeframeStartIso(timeframe);

    let ordersQuery = supabase
      .from("orders")
      .select("total_mad, status, created_at")
      .limit(500);
    if (sinceIso) ordersQuery = ordersQuery.gte("created_at", sinceIso);

    const { data: ordersData } = await ordersQuery;
    const rows = ordersData || [];
    const nonCancelled = rows.filter((o) => o.status !== "cancelled");
    const delivered = rows.filter((o) => o.status === "delivered");

    const grossMad = nonCancelled.reduce((s, o) => s + Number(o.total_mad || 0), 0);
    const deliveredMad = delivered.reduce((s, o) => s + Number(o.total_mad || 0), 0);

    return {
      timeframe,
      totalOrders: rows.length,
      activeOrCompletedOrders: nonCancelled.length,
      deliveredOrders: delivered.length,
      grossRevenueMad: Math.round(grossMad * 100) / 100,
      deliveredRevenueMad: Math.round(deliveredMad * 100) / 100,
    };
  }

  if (name === "query_team_staff") {
    if (!isSuperAdmin && !permissions.team_management.view) {
      return { error: "RBAC_DENIED: team_management.view permission required." };
    }

    const { data, error } = await supabase
      .from("admin_staff_roles")
      .select("full_name, email, role, is_active");
    if (error) return { error: error.message };
    const rows = data || [];
    return {
      totalStaff: rows.length,
      activeStaff: rows.filter((s) => s.is_active).length,
      members: rows,
    };
  }

  return { error: `Unknown tool: ${name}` };
}

async function runGeminiToolLoop(
  systemPrompt: string,
  history: ChatMessageInput[],
  userMessage: string,
  tools: ToolDef[],
  isSuperAdmin: boolean,
  permissions: AdminPermissions
): Promise<string | null> {
  const geminiKey =
    process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
  if (!geminiKey) return null;

  try {
    const contents: Array<Record<string, unknown>> = [
      ...history.slice(-8).map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      })),
      { role: "user", parts: [{ text: userMessage }] },
    ];

    const geminiTools =
      tools.length > 0
        ? [
            {
              functionDeclarations: tools.map((t) => ({
                name: t.name,
                description: t.description,
                parameters: t.parameters,
              })),
            },
          ]
        : undefined;

    for (let step = 0; step < 4; step += 1) {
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
            ...(geminiTools ? { tools: geminiTools } : {}),
            generationConfig: {
              temperature: 0.7,
              maxOutputTokens: 2048,
            },
          }),
        }
      );

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        console.warn("Gemini API non-OK response:", res.status, errText.slice(0, 200));
        return null;
      }
      const json = await res.json();
      const candidateParts = json?.candidates?.[0]?.content?.parts;
      if (!Array.isArray(candidateParts) || candidateParts.length === 0) return null;

      const functionCalls = candidateParts.filter(
        (p: Record<string, unknown>) => Boolean(p.functionCall)
      );

      if (functionCalls.length === 0) {
        const text = candidateParts
          .map((p: Record<string, unknown>) =>
            typeof p.text === "string" ? p.text : ""
          )
          .join("")
          .trim();
        return text || null;
      }

      contents.push({ role: "model", parts: candidateParts });

      const responseParts = await Promise.all(
        functionCalls.map(async (part: { functionCall: { name: string; args?: Record<string, unknown> } }) => {
          const fnName = part.functionCall.name;
          const fnArgs = part.functionCall.args || {};
          const result = await executeAuthorizedTool(
            fnName,
            fnArgs,
            isSuperAdmin,
            permissions
          );
          return {
            functionResponse: {
              name: fnName,
              response: result,
            },
          };
        })
      );

      contents.push({ role: "user", parts: responseParts });
    }
  } catch {
    return null;
  }

  return null;
}

async function runOpenAIToolLoop(
  systemPrompt: string,
  history: ChatMessageInput[],
  userMessage: string,
  tools: ToolDef[],
  isSuperAdmin: boolean,
  permissions: AdminPermissions
): Promise<string | null> {
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (!openaiKey) return null;

  try {
    const messages: Array<Record<string, unknown>> = [
      { role: "system", content: systemPrompt },
      ...history.slice(-8),
      { role: "user", content: userMessage },
    ];

    const openaiTools =
      tools.length > 0
        ? tools.map((t) => ({
            type: "function",
            function: {
              name: t.name,
              description: t.description,
              parameters: t.parameters,
            },
          }))
        : undefined;

    for (let step = 0; step < 4; step += 1) {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          temperature: 0.7,
          max_tokens: 2048,
          messages,
          ...(openaiTools ? { tools: openaiTools, tool_choice: "auto" } : {}),
        }),
      });

      if (!res.ok) return null;
      const json = await res.json();
      const msg = json?.choices?.[0]?.message;
      if (!msg) return null;

      if (!Array.isArray(msg.tool_calls) || msg.tool_calls.length === 0) {
        return typeof msg.content === "string" ? msg.content.trim() : null;
      }

      messages.push(msg);

      for (const tc of msg.tool_calls) {
        const fnName = tc?.function?.name;
        let fnArgs: Record<string, unknown> = {};
        try {
          fnArgs = JSON.parse(tc?.function?.arguments || "{}");
        } catch {}
        const result = await executeAuthorizedTool(
          fnName,
          fnArgs,
          isSuperAdmin,
          permissions
        );
        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          content: JSON.stringify(result),
        });
      }
    }
  } catch {
    return null;
  }

  return null;
}

async function runAnthropicToolLoop(
  systemPrompt: string,
  history: ChatMessageInput[],
  userMessage: string,
  tools: ToolDef[],
  isSuperAdmin: boolean,
  permissions: AdminPermissions
): Promise<string | null> {
  const anthropicKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!anthropicKey) return null;

  try {
    const messages: Array<Record<string, unknown>> = [
      ...history.slice(-8).map((m) => ({ role: m.role, content: m.content })),
      { role: "user", content: userMessage },
    ];

    const anthropicTools =
      tools.length > 0
        ? tools.map((t) => ({
            name: t.name,
            description: t.description,
            input_schema: t.parameters,
          }))
        : undefined;

    for (let step = 0; step < 4; step += 1) {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": anthropicKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: "claude-3-5-sonnet-latest",
          max_tokens: 2048,
          temperature: 0.7,
          system: systemPrompt,
          messages,
          ...(anthropicTools ? { tools: anthropicTools } : {}),
        }),
      });

      if (!res.ok) return null;
      const json = await res.json();
      const blocks = Array.isArray(json?.content) ? json.content : [];
      const toolUses = blocks.filter(
        (b: Record<string, unknown>) => b.type === "tool_use"
      );

      if (toolUses.length === 0) {
        const text = blocks
          .filter((b: Record<string, unknown>) => b.type === "text")
          .map((b: Record<string, unknown>) => String(b.text || ""))
          .join("")
          .trim();
        return text || null;
      }

      messages.push({ role: "assistant", content: blocks });

      const toolResults = await Promise.all(
        toolUses.map(async (tu: { id: string; name: string; input?: Record<string, unknown> }) => {
          const result = await executeAuthorizedTool(
            tu.name,
            tu.input || {},
            isSuperAdmin,
            permissions
          );
          return {
            type: "tool_result",
            tool_use_id: tu.id,
            content: JSON.stringify(result),
          };
        })
      );

      messages.push({ role: "user", content: toolResults });
    }
  } catch {
    return null;
  }

  return null;
}

async function runDeterministicMultilingualFallback(
  question: string,
  isSuperAdmin: boolean,
  permissions: AdminPermissions,
  allowedModules: string[]
): Promise<string> {
  const q = question.toLowerCase();
  const isDarijaLatin =
    /\b(chhal|shhal|wach|wash|kayn|kaynin|lyoum|lyom|f stock|stck|khedam|taman|flous|mzyan|bghit)\b/i.test(
      q
    );
  const isArabicScript = /[\u0600-\u06FF]/.test(question);
  const isEnglish =
    /\b(how many|orders|products|stock|revenue|sales|reviews|messages|today)\b/i.test(
      q
    ) && !/\b(combien|aujourd|produit|commande|avis)\b/i.test(q);

  const wantsToday =
    /\b(aujourd|today|lyoum|lyom|اليوم)\b/i.test(q) ? "today" : "all";

  if (/\b(commande|order|orders|طلب|طلبات|flous|revenu|chiffre|sales|ventes)\b/i.test(q)) {
    if (!isSuperAdmin && !permissions.orders.view) {
      return isDarijaLatin
        ? "Smah liya, ma 3endekch l'accès bach tchouf les commandes COD."
        : isEnglish
          ? "Access restricted: your role does not have permission to view COD orders."
          : "Accès restreint : votre rôle ne vous autorise pas à consulter les commandes COD.";
    }
    const data = await executeAuthorizedTool(
      "query_cod_orders",
      { timeframe: wantsToday },
      isSuperAdmin,
      permissions
    );
    const total = Number(data.totalOrders || 0);
    const rev =
      typeof data.totalRevenueMad === "number"
        ? ` (${data.totalRevenueMad} MAD)`
        : "";
    if (isDarijaLatin) {
      return `Kayn(in) **${total}** commande(s) COD${wantsToday === "today" ? " lyoum" : ""}${rev}.`;
    }
    if (isArabicScript) {
      return `يوجد **${total}** طلب(ات) الدفع عند الاستلام${wantsToday === "today" ? " اليوم" : ""}${rev}.`;
    }
    if (isEnglish) {
      return `There are **${total}** COD order(s)${wantsToday === "today" ? " today" : ""}${rev}.`;
    }
    return `Nous avons **${total}** commande(s) COD${wantsToday === "today" ? " aujourd'hui" : ""}${rev}.`;
  }

  if (/\b(produit|product|stock|rupture|منتوج|ستوك)\b/i.test(q)) {
    if (!isSuperAdmin && !permissions.products.view) {
      return isDarijaLatin
        ? "Smah liya, ma 3endekch l'accès l catalogue produits."
        : "Accès restreint : votre rôle ne vous autorise pas à consulter le catalogue produits.";
    }
    const data = await executeAuthorizedTool(
      "query_products_stock",
      { filter: "all" },
      isSuperAdmin,
      permissions
    );
    const total = Number(data.totalProductsInCatalog || 0);
    const inStock = Number(data.inStockCount || 0);
    const outStock = Number(data.outOfStockCount || 0);
    if (isDarijaLatin) {
      return `F l'catalogue kayn **${total}** produits : **${inStock}** f stock w **${outStock}** f rupture de stock.`;
    }
    if (isArabicScript) {
      return `يوجد **${total}** منتج في الكتالوج: **${inStock}** متوفر في المخزون و **${outStock}** غير متوفر.`;
    }
    if (isEnglish) {
      return `Catalog has **${total}** products: **${inStock}** in stock and **${outStock}** out of stock.`;
    }
    return `Le catalogue compte **${total}** produits : **${inStock}** en stock et **${outStock}** en rupture.`;
  }

  if (/\b(message|contact|whatsapp|رسالة)\b/i.test(q)) {
    if (!isSuperAdmin && !permissions.contact_messages.view) {
      return "Accès restreint : votre rôle ne vous autorise pas à consulter les messages de contact.";
    }
    const data = await executeAuthorizedTool(
      "query_contact_messages",
      { status: "all" },
      isSuperAdmin,
      permissions
    );
    return `Messages de contact : **${data.totalMessages}** au total (**${data.unreadCount}** non lus).`;
  }

  if (/\b(avis|review|commentaire|note|تقييم)\b/i.test(q)) {
    if (!isSuperAdmin && !permissions.reviews.view) {
      return "Accès restreint : votre rôle ne vous autorise pas à consulter les avis clients.";
    }
    const data = await executeAuthorizedTool(
      "query_reviews",
      {},
      isSuperAdmin,
      permissions
    );
    return `Avis clients : **${data.totalReviews}** avis avec une note moyenne de **${data.averageRating}/5** (${data.verifiedCount} vérifiés).`;
  }

  return `Modules autorisés pour votre session : **${allowedModules.join(", ") || "aucun"}**. Posez-moi une question en français, anglais ou darija (ex. : *Combien de commandes COD aujourd'hui ?* ou *Chhal mn produit f stock ?*).`;
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json().catch(() => null);
    const message =
      typeof body?.message === "string" ? body.message.trim().slice(0, 1200) : "";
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
          .slice(-10)
      : [];

    if (!message) {
      return NextResponse.json(
        { error: "Message requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { tools, allowedModules, restrictedModules } = getAuthorizedToolDefs(
      auth.isSuperAdmin,
      auth.permissions
    );

    const systemPrompt = [
      "You are TefLook AI, an expert, precise, and professional e-commerce & developmental products (Montessori, sensory play, and child safety) advisor for TefLook Morocco (Cash on Delivery).",
      `Current User: ${auth.fullName} (${auth.email}) | Role: ${
        auth.isSuperAdmin ? "Super Admin" : auth.role
      }.`,
      `Current UTC Time: ${new Date().toISOString()} (Morocco is UTC+1).`,
      "",
      "ROLE & ADVISORY GUIDELINES:",
      "- Act as a senior e-commerce strategist and child-development product specialist for TefLook: provide clear, actionable insights on COD order operations, inventory/stock health, customer feedback, and product positioning.",
      "- Fluently understand and respond clearly in Moroccan Darija (Arabic script like 'شحال من طلب اليوم' or Latin/Francarabe like 'chhal mn produit f stock') or French (or English if asked in English), matching the user's exact language and script.",
      "- Keep answers well-structured, sharp, and factual. Never guess or fabricate numbers.",
      "",
      "STRICT RBAC SECURITY RULES:",
      `- AUTHORIZED modules for this user: ${allowedModules.join(", ") || "None"}.`,
      `- RESTRICTED modules (FORBIDDEN): ${restrictedModules.join(", ") || "None"}.`,
      "- ALWAYS call the provided database tools to retrieve live, exact figures before answering questions about orders, stock, reviews, messages, newsletter, analytics, or staff.",
      "- If the user asks about ANY restricted module, politely refuse in their language and state that their current role does not have permission to access that data.",
    ].join("\n");

    const reply =
      (await runOpenAIToolLoop(
        systemPrompt,
        history,
        message,
        tools,
        auth.isSuperAdmin,
        auth.permissions
      )) ||
      (await runAnthropicToolLoop(
        systemPrompt,
        history,
        message,
        tools,
        auth.isSuperAdmin,
        auth.permissions
      )) ||
      (await runGeminiToolLoop(
        systemPrompt,
        history,
        message,
        tools,
        auth.isSuperAdmin,
        auth.permissions
      )) ||
      (await runDeterministicMultilingualFallback(
        message,
        auth.isSuperAdmin,
        auth.permissions,
        allowedModules
      ));

    return NextResponse.json(
      {
        reply,
        role: auth.isSuperAdmin ? "admin" : auth.role,
        allowedModules,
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
