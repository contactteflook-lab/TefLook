import { TEFLOOK_TARGET_AGE } from "@/lib/teflook-age-matrix";
import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import {
  createRouteSupabaseClient,
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import {
  ADMIN_FAQS_PATH,
  ADMIN_NEWSLETTER_PATH,
  ADMIN_ORDERS_PATH,
  ADMIN_PRODUCTS_PATH,
  ADMIN_REVIEWS_PATH,
} from "@/lib/admin-config";
import {
  CACHE_TAGS,
  NO_STORE_HEADERS,
  revalidateAllCatalogPaths,
  revalidateStorefrontTag,
} from "@/lib/storefront-cache";
import type { ImportMode, TransferEntity } from "@/lib/data-transfer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getDbClient(req: NextRequest) {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return createServiceRoleSupabaseClient();
  }
  return createRouteSupabaseClient(req).supabase as unknown as ReturnType<
    typeof createServiceRoleSupabaseClient
  >;
}

async function selectImportTable(
  db: ReturnType<typeof createServiceRoleSupabaseClient>,
  table: string
) {
  const { data, error } = await db.from(table).select("*");
  if (error || !Array.isArray(data)) {
    throw new Error(`Impossible de lire la table ${table}.`, { cause: error });
  }
  return data;
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  const format = req.nextUrl.searchParams.get("format");
  const countsOnly = format === "counts";
  const entityOnly = format === "entity";
  if (!countsOnly && !entityOnly && !auth.isSuperAdmin) {
    return NextResponse.json({ error: "Export complet réservé au Super Admin." },
      { status: 403, headers: NO_STORE_HEADERS });
  }

  try {
    const db = createServiceRoleSupabaseClient();
    const p = auth.permissions;
    const tables = [
      ["orders", "orders", p.orders.view],
      ["products", "products", p.products.view],
      ["categories", "categories", p.categories.view],
      ["reviews", "product_reviews", p.reviews.view],
      ["faqs", "faqs", p.products.view || p.overview.view],
      ["coupons", "coupons", p.orders.view || p.overview.view],
      ["upsell_offers", "upsell_offers", p.products.view || p.orders.view || p.overview.view],
      ["newsletter", "newsletter_subscribers", p.newsletter.view],
      ["site_settings", "site_settings", p.whatsapp_support.view],
    ] as const;
    const requested = req.nextUrl.searchParams.get("entity");
    const selected = entityOnly
      ? tables.filter(([key]) => key === requested && ["orders", "products", "reviews", "faqs", "newsletter"].includes(key))
      : tables;
    if (!selected.length) {
      return NextResponse.json({ error: "Entité d’export invalide." }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const permitted = selected.filter(([, , canRead]) => auth.isSuperAdmin || canRead);
    if (entityOnly && !permitted.length) {
      return NextResponse.json({ error: "Permission insuffisante pour cet export." }, { status: 403, headers: NO_STORE_HEADERS });
    }
    const results = await Promise.all(permitted
      .map(async ([key, table]) => ({
        key, table,
        result: await (countsOnly
          ? db.from(table).select("*", { count: "exact", head: true })
          : db.from(table).select("*")),
      })));
    const failures = results.filter(({ result }) => result.error ||
      (countsOnly ? typeof result.count !== "number" : !Array.isArray(result.data)));
    if (failures.length) {
      console.error("Admin backup table queries failed", failures.map(({ table, result }) => ({
        table, code: result.error?.code,
      })));
      return NextResponse.json({
        error: "Impossible de lire les tables de sauvegarde.",
        failedTables: failures.map(({ table }) => table),
      }, { status: 500, headers: NO_STORE_HEADERS });
    }
    const counts = Object.fromEntries(results.map(({ key, result }) => [
      key, countsOnly ? result.count : result.data!.length,
    ]));
    if (countsOnly) return NextResponse.json({ counts }, { headers: NO_STORE_HEADERS });

    return NextResponse.json(
      {
        exportedAt: new Date().toISOString(),
        version: "1.0",
        counts,
        tables: Object.fromEntries(results.map(({ key, result }) => [key, result.data])),
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("GET /api/admin/data-backup error:", err);
    return NextResponse.json(
      { error: "Erreur lors de la création de la sauvegarde complète." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json().catch(() => null);
    const entity = body?.entity as TransferEntity;
    const mode = (body?.mode === "insert_only" ? "insert_only" : "upsert") as ImportMode;
    const rows: Record<string, any>[] = Array.isArray(body?.rows) ? body.rows : [];

    if (
      !["orders", "products", "reviews", "faqs", "newsletter"].includes(entity) ||
      rows.length === 0
    ) {
      return NextResponse.json(
        { error: "Entité ou lignes d'importation invalides." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    // Enforce granular RBAC permission per imported entity
    if (!auth.isSuperAdmin) {
      if (entity === "orders" && !auth.permissions.orders.edit) {
        return NextResponse.json({ error: "Permission insuffisante (orders)." }, { status: 403 });
      }
      if (entity === "products" && !auth.permissions.products.edit) {
        return NextResponse.json({ error: "Permission insuffisante (products)." }, { status: 403 });
      }
      if (entity === "reviews" && !auth.permissions.reviews.edit) {
        return NextResponse.json({ error: "Permission insuffisante (reviews)." }, { status: 403 });
      }
      if (entity === "faqs" && !auth.permissions.products.edit) {
        return NextResponse.json({ error: "Permission insuffisante (faqs)." }, { status: 403 });
      }
      if (entity === "newsletter" && !auth.permissions.newsletter.edit) {
        return NextResponse.json({ error: "Permission insuffisante (newsletter)." }, { status: 403 });
      }
    }

    const db = getDbClient(req);
    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const errors: string[] = [];

    if (entity === "orders") {
      const existingOrders = await selectImportTable(db, "orders");
      const existingById = new Map<string, any>();
      for (const o of existingOrders) {
        existingById.set(String(o.id), o);
      }

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const rawId = String(r.id || "").trim();
        let matched = rawId ? existingById.get(rawId) : null;
        if (!matched && rawId) {
          // Allow matching by last 8 characters (when CSV uses short #ID)
          const cleanSuffix = rawId.toLowerCase();
          for (const [k, v] of existingById.entries()) {
            if (k.toLowerCase().endsWith(cleanSuffix)) {
              matched = v;
              break;
            }
          }
        }

        if (matched) {
          if (mode === "insert_only") {
            skippedCount += 1;
            continue;
          }
          const patch: Record<string, unknown> = {};
          if (r.status) patch.status = r.status;
          if (r.notes) patch.notes = r.notes;
          if (r.customer_city) patch.customer_city = r.customer_city;
          if (r.customer_address) patch.customer_address = r.customer_address;
          if (Object.keys(patch).length === 0) {
            skippedCount += 1;
            continue;
          }
          const { error } = await db
            .from("orders")
            .update(patch)
            .eq("id", matched.id);
          if (error) errors.push(`Ligne ${i + 1}: ${error.message}`);
          else updatedCount += 1;
        } else {
          if (!r.customer_name || !r.customer_phone) {
            skippedCount += 1;
            continue;
          }
          const newId = rawId || `cod-imp-${Date.now()}-${i}`;
          const { error } = await db.from("orders").insert([
            {
              id: newId,
              customer_name: r.customer_name,
              customer_phone: r.customer_phone,
              customer_city: r.customer_city || "Maroc",
              customer_address: r.customer_address || "",
              total_mad: Number(r.total_mad) || 0,
              status: r.status || "pending",
              notes: r.notes || "",
              items: Array.isArray(r.items) ? r.items : [],
            },
          ]);
          if (error) errors.push(`Ligne ${i + 1}: ${error.message}`);
          else insertedCount += 1;
        }
      }

      try {
        revalidatePath(ADMIN_ORDERS_PATH);
      } catch {}
    } else if (entity === "products") {
      const existingProducts = await selectImportTable(db, "products");
      const existingIds = new Set(existingProducts.map((p) => String(p.id)));
      const idBySku = new Map<string, string>();
      for (const p of existingProducts) {
        if (p.sku) idBySku.set(String(p.sku).trim().toLowerCase(), String(p.id));
      }

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const skuKey = String(r.sku || "").trim().toLowerCase();
        const resolvedId =
          (r.id ? String(r.id).trim() : "") ||
          (skuKey && idBySku.get(skuKey)) ||
          `prod-imp-${Date.now()}-${i}`;
        const exists = existingIds.has(resolvedId);

        if (exists && mode === "insert_only") {
          skippedCount += 1;
          continue;
        }

        const catSlugs =
          Array.isArray(r.categorySlugs) && r.categorySlugs.length > 0
            ? r.categorySlugs
            : [r.categorySlug || "discipline-gestion-de-soi"];

        const payload: Record<string, unknown> = {
          id: resolvedId,
          handle: resolvedId,
          title: r.title,
          name: r.title,
          ...(r.title_ar ? { title_ar: r.title_ar } : {}),
          price: Number(r.priceMad) || 0,
          price_mad: Number(r.priceMad) || 0,
          old_price: r.oldPriceMad ?? null,
          old_price_mad: r.oldPriceMad ?? null,
          cost_price: Number(r.costPrice) || 0,
          stock_quantity: Number(r.stockQuantity ?? 25),
          in_stock: r.inStock !== false,
          is_active: r.isActive !== false,
          category: catSlugs[0],
          category_slug: catSlugs[0],
          category_slugs: catSlugs,
          age_ranges: Array.isArray(r.ageRanges) ? r.ageRanges : [TEFLOOK_TARGET_AGE.fr],
          sku: r.sku || resolvedId,
          description: r.description || "",
          updated_at: new Date().toISOString(),
        };

        let { error } = await db
          .from("products")
          .upsert(payload, { onConflict: "id" });

        if (error && (error.code === "42703" || error.code === "PGRST204")) {
          const { category_slugs: _cs, title_ar: _ta, updated_at: _up, ...compat } = payload;
          const retry = await db
            .from("products")
            .upsert(compat, { onConflict: "id" });
          error = retry.error;
        }

        if (error) {
          errors.push(`Ligne ${i + 1} (${r.title}): ${error.message}`);
        } else if (exists) {
          updatedCount += 1;
        } else {
          insertedCount += 1;
        }
      }

      revalidateStorefrontTag(CACHE_TAGS.products);
      revalidateStorefrontTag(CACHE_TAGS.categories);
      revalidateAllCatalogPaths();
      try {
        revalidatePath(ADMIN_PRODUCTS_PATH);
      } catch {}
    } else if (entity === "reviews") {
      const existingReviews = await selectImportTable(db, "product_reviews");
      const existingIds = new Set(existingReviews.map((rv) => String(rv.id)));
      const existingSigSet = new Set(
        existingReviews.map(
          (rv) =>
            `${String(rv.product_id || "").toLowerCase()}::${String(
              rv.author_name || ""
            ).toLowerCase()}::${String(rv.comment || "").trim().toLowerCase()}`
        )
      );

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const sig = `${String(r.product_id || "").toLowerCase()}::${String(
          r.author_name || ""
        ).toLowerCase()}::${String(r.comment || "").trim().toLowerCase()}`;
        const hasIdMatch = Boolean(r.id && existingIds.has(String(r.id)));

        if ((hasIdMatch || existingSigSet.has(sig)) && mode === "insert_only") {
          skippedCount += 1;
          continue;
        }

        const payload = {
          ...(r.id ? { id: String(r.id) } : {}),
          product_id: r.product_id,
          product_handle: r.product_handle || r.product_id,
          author_name: r.author_name,
          author_role: r.author_role || "Parent",
          rating: Number(r.rating) || 5,
          comment: r.comment,
          is_verified: r.is_verified !== false,
          is_active: r.is_active !== false,
        };

        const res = hasIdMatch
          ? await db
              .from("product_reviews")
              .update(payload)
              .eq("id", String(r.id))
          : await db.from("product_reviews").insert([payload]);

        if (res.error) {
          errors.push(`Ligne ${i + 1}: ${res.error.message}`);
        } else if (hasIdMatch) {
          updatedCount += 1;
        } else {
          insertedCount += 1;
          existingSigSet.add(sig);
        }
      }

      revalidateStorefrontTag(CACHE_TAGS.reviews);
      revalidateStorefrontTag(CACHE_TAGS.products);
      revalidateAllCatalogPaths();
      try {
        revalidatePath(ADMIN_REVIEWS_PATH);
      } catch {}
    } else if (entity === "faqs") {
      const existingFaqs = await selectImportTable(db, "faqs");
      const existingIds = new Set(existingFaqs.map((f) => String(f.id)));
      const existingQuestions = new Set(
        existingFaqs.map(
          (f) =>
            `${String(f.scope || "home")}::${String(
              f.product_id || ""
            )}::${String(f.question_fr || "").trim().toLowerCase()}`
        )
      );

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const qSig = `${r.scope || "home"}::${r.product_id || ""}::${String(
          r.question_fr || ""
        )
          .trim()
          .toLowerCase()}`;
        const hasIdMatch = Boolean(r.id && existingIds.has(String(r.id)));

        if ((hasIdMatch || existingQuestions.has(qSig)) && mode === "insert_only") {
          skippedCount += 1;
          continue;
        }

        const payload = {
          ...(r.id ? { id: String(r.id) } : {}),
          scope: r.scope === "product" ? "product" : "home",
          product_id: r.scope === "product" && r.product_id ? r.product_id : null,
          question_fr: r.question_fr,
          question_ar: r.question_ar || "",
          answer_fr: r.answer_fr,
          answer_ar: r.answer_ar || "",
          display_order: Number(r.display_order) || 0,
          show_whatsapp_cta: Boolean(r.show_whatsapp_cta),
          is_active: r.is_active !== false,
          updated_at: new Date().toISOString(),
        };

        const res = hasIdMatch
          ? await db.from("faqs").update(payload).eq("id", String(r.id))
          : await db.from("faqs").insert([payload]);

        if (res.error) {
          errors.push(`Ligne ${i + 1}: ${res.error.message}`);
        } else if (hasIdMatch) {
          updatedCount += 1;
        } else {
          insertedCount += 1;
          existingQuestions.add(qSig);
        }
      }

      revalidateStorefrontTag(CACHE_TAGS.faqs);
      revalidateAllCatalogPaths();
      try {
        revalidatePath(ADMIN_FAQS_PATH);
      } catch {}
    } else if (entity === "newsletter") {
      const existingSubs = await selectImportTable(db, "newsletter_subscribers");
      const existingEmails = new Set(
        existingSubs.map((s) => String(s.email || "").trim().toLowerCase())
      );

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const email = String(r.email || "").trim().toLowerCase();
        if (!email) {
          skippedCount += 1;
          continue;
        }
        const exists = existingEmails.has(email);
        if (exists && mode === "insert_only") {
          skippedCount += 1;
          continue;
        }

        const { error } = await db.from("newsletter_subscribers").upsert(
          {
            email,
            source: r.source || "footer",
            status: r.status === "unsubscribed" ? "unsubscribed" : "active",
          },
          { onConflict: "email" }
        );

        if (error) {
          errors.push(`Ligne ${i + 1} (${email}): ${error.message}`);
        } else if (exists) {
          updatedCount += 1;
        } else {
          insertedCount += 1;
          existingEmails.add(email);
        }
      }

      try {
        revalidatePath(ADMIN_NEWSLETTER_PATH);
      } catch {}
    }

    return NextResponse.json(
      {
        success: true,
        insertedCount,
        updatedCount,
        skippedCount,
        errors,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("POST /api/admin/data-backup error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Erreur lors de l'importation.",
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
