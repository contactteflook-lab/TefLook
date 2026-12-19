import { quotePostgrest } from "@/lib/list-pagination";
import { publicBody, PublicRequestError } from "@/lib/public-request";
import { RESTORE_MAX_BYTES, RESTORE_MAX_ROWS } from "@/lib/data-transfer";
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

const EXPORT_PAGE_SIZE = 100;
const LOOKUP_PAGE_SIZE = 500;
const WRITE_BATCH_SIZE = 25;
type BackupDb = ReturnType<typeof createServiceRoleSupabaseClient>;

async function* readTable(
  db: BackupDb, table: string, columns: string, pageSize: number, signal: AbortSignal,
  filter?: { inIds?: string[]; match?: string },
) {
  let after: string | undefined;
  for (;;) {
    signal.throwIfAborted();
    let query = db.from(table).select(columns).order("id").range(0, pageSize - 1);
    if (filter?.inIds) query = query.in("id", filter.inIds);
    if (filter?.match) query = query.or(filter.match);
    if (after !== undefined) query = query.gt("id", after);
    const { data, error } = await query.abortSignal(signal);
    if (error || !Array.isArray(data)) {
      throw new Error(`Impossible de lire la table ${table}.`, { cause: error });
    }
    if (data.length === 0) return;
    yield data as Record<string, any>[];
    after = String((data[data.length - 1] as unknown as { id: string }).id);
  }
}

function importLookup(ids: Set<string>, column: string, values: Set<string>) {
  const filters = [
    ...[...ids].filter(Boolean).map((id) => `id.eq.${quotePostgrest(id)}`),
    ...[...values].filter((value) => value.length > 0 && value.length <= 200)
      .map((value) => `${column}.ilike.${quotePostgrest(`%${value.replace(/[\\%_*]/g, "\\$&")}%`)}`),
  ];
  return filters.length > 0 && filters.join(",").length <= 6_000 ? { match: filters.join(",") } : undefined;
}

function streamBackup(db: BackupDb, tables: readonly (readonly [string, string, boolean])[], parentSignal: AbortSignal) {
  const abort = new AbortController();
  const signal = AbortSignal.any([parentSignal, abort.signal]);
  async function* snapshot() {
    const counts: Record<string, number> = {};
    yield `{"exportedAt":${JSON.stringify(new Date().toISOString())},"version":"1.0","tables":{`;
    let tableSeparator = "";
    for (const [key, table] of tables) {
      yield tableSeparator + JSON.stringify(key) + ":[";
      tableSeparator = ",";
      let count = 0;
      for await (const page of readTable(db, table, "*", EXPORT_PAGE_SIZE, signal)) {
        for (const row of page) {
          yield (count ? "," : "") + JSON.stringify(row);
          count++;
        }
      }
      counts[key] = count;
      yield "]";
    }
    yield '},"counts":' + JSON.stringify(counts) + "}";
  }

  const chunks = snapshot();
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await chunks.next();
        if (done) controller.close();
        else controller.enqueue(encoder.encode(value));
      } catch (error) {
        console.error("Admin backup stream failed:", error);
        controller.error(error);
      }
    },
    async cancel() {
      abort.abort();
      await chunks.return(undefined);
    },
  });
}

type QueuedWrite = {
  row: Record<string, unknown>;
  line: number;
  updated: boolean;
  keys: string[];
  onSuccess?: () => void;
  matchId?: string;
  compatibilityRow?: Record<string, unknown>;
};

function importWriter(db: BackupDb, signal: AbortSignal, table: string, onResult: (write: QueuedWrite, error?: string) => void) {
  let pending: QueuedWrite[] = [];
  let pendingKeys = new Set<string>();
  let lastSignature = "";

  async function writeBatch(batch: QueuedWrite[], kind: "insert" | "id" | "email" | "patch") {
    const relation = db.from(table);
    const payloads = batch.map(({ row }) => row);
    let result = await (kind === "patch"
      ? relation.update(payloads[0]).in("id", batch.map((write) => write.matchId!))
      : kind === "insert" ? relation.insert(payloads, { defaultToNull: false })
      : relation.upsert(payloads, { onConflict: kind, defaultToNull: false })).abortSignal(signal);

    if (result.error && batch[0].compatibilityRow && ["42703", "PGRST204"].includes(result.error.code)) {
      const compatible = db.from(table);
      const rows = batch.map((write) => write.compatibilityRow!);
      result = await (kind === "insert" ? compatible.insert(rows, { defaultToNull: false })
        : compatible.upsert(rows, { onConflict: "id", defaultToNull: false })).abortSignal(signal);
    }
    if (result.error && batch.length > 1 && [ "22", "23" ].includes(result.error.code.slice(0, 2))) {
      const middle = Math.floor(batch.length / 2);
      await writeBatch(batch.slice(0, middle), kind);
      await writeBatch(batch.slice(middle), kind);
      return;
    }
    for (const write of batch) onResult(write, result.error?.message);
  }

  let pendingKind: "insert" | "id" | "email" | "patch";
  async function flush() {
    if (!pending.length) return;
    const batch = pending;
    pending = [];
    pendingKeys = new Set();
    await writeBatch(batch, pendingKind);
  }

  return {
    flush,
    async settleMatching(keys: string[]) {
      if (keys.some((key) => pendingKeys.has(key))) await flush();
    },
    async add(kind: "insert" | "id" | "email" | "patch", write: QueuedWrite) {
      const signature = kind + ":" + (kind === "patch" ? JSON.stringify(write.row) : Object.keys(write.row).sort().join(","));
      if (lastSignature !== signature || pending.length === WRITE_BATCH_SIZE ||
          write.keys.some((key) => pendingKeys.has(key))) await flush();
      pendingKind = kind;
      lastSignature = signature;
      pending.push(write);
      for (const key of write.keys) pendingKeys.add(key);
    },
  };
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
    if (!countsOnly) {
      return new Response(streamBackup(db, permitted, req.signal), {
        headers: { ...NO_STORE_HEADERS, "Content-Type": "application/json; charset=utf-8" },
      });
    }

    const results = await Promise.all(permitted.map(async ([key, table]) => ({
      key, table,
      result: await db.from(table).select("id", { count: "exact", head: true }).abortSignal(req.signal),
    })));
    const failures = results.filter(({ result }) => result.error || typeof result.count !== "number");
    if (failures.length) {
      console.error("Admin backup count queries failed", failures.map(({ table, result }) => ({
        table, code: result.error?.code,
      })));
      return NextResponse.json({
        error: "Impossible de lire les tables de sauvegarde.",
        failedTables: failures.map(({ table }) => table),
      }, { status: 500, headers: NO_STORE_HEADERS });
    }
    return NextResponse.json({
      counts: Object.fromEntries(results.map(({ key, result }) => [key, result.count])),
    }, { headers: NO_STORE_HEADERS });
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
    const body = await publicBody(req, RESTORE_MAX_BYTES, (request) => request.json());
    const entity = body?.entity as TransferEntity;
    const mode = (body?.mode === "insert_only" ? "insert_only" : "upsert") as ImportMode;
    const rows: Record<string, any>[] = Array.isArray(body?.rows) ? body.rows : [];

    if (
      !["orders", "products", "reviews", "faqs", "newsletter"].includes(entity) ||
      rows.length === 0 ||
      rows.some((row) => !row || typeof row !== "object" || Array.isArray(row))
    ) {
      return NextResponse.json(
        { error: "Entité ou lignes d'importation invalides." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (rows.length > RESTORE_MAX_ROWS) {
      return NextResponse.json({ error: `Maximum ${RESTORE_MAX_ROWS} lignes par lot d'importation.` },
        { status: 400, headers: NO_STORE_HEADERS });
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

    const signal = req.signal;
    const writerFor = (table: string) => importWriter(db, signal, table, (write, error) => {
      if (error) errors.push(`Ligne ${write.line}: ${error}`);
      else {
        if (write.updated) updatedCount++;
        else insertedCount++;
        write.onSuccess?.();
      }
    });

    if (entity === "orders") {
      const writer = writerFor("orders");
      const existingIds = new Set<string>();
      const suffixes = new Set(rows.map((row) => String(row.id || "").trim().toLowerCase())
        .filter((id) => /^[a-z0-9-]{8}$/.test(id)));
      const matches = new Map<string, string | null>();
      const wanted = new Set(rows.map((row) => String(row.id || "").trim()).filter(Boolean));
      if (wanted.size) {
        const { data, error } = await db.from("orders").select("id").in("id", [...wanted]).abortSignal(signal);
        if (error) throw new Error("Impossible de rechercher les commandes à restaurer.", { cause: error });
        for (const { id } of data ?? []) existingIds.add(String(id));
      }
      const pendingSuffixes = [...suffixes].filter((suffix) => !existingIds.has(suffix));
      if (pendingSuffixes.length) {
        const patterns = pendingSuffixes.map((suffix) => `id.ilike.*${suffix}`).join(",");
        let offset = 0;
        for (;;) {
          const { data, error } = await db.from("orders").select("id").or(patterns).order("id")
            .range(offset, offset + LOOKUP_PAGE_SIZE - 1).abortSignal(signal);
          if (error) throw new Error("Impossible de rechercher les références courtes.", { cause: error });
          if (!data?.length) break;
          for (const { id: value } of data) {
            const id = String(value);
            const suffix = id.slice(-8).toLowerCase();
            matches.set(suffix, matches.has(suffix) ? null : id);
          }
          offset += data.length;
        }
      }

      for (const [index, r] of rows.entries()) {
        const rawId = String(r.id || "").trim();
        const suffix = rawId.toLowerCase();
        const match = matches.get(suffix);
        const id = existingIds.has(rawId) ? rawId : match ?? rawId;
        await writer.settleMatching([id]);
        if (existingIds.has(rawId) || match) {
          const patch: Record<string, unknown> = {};
          if (r.status) patch.status = r.status;
          if (r.notes) patch.notes = r.notes;
          if (r.customer_city) patch.customer_city = r.customer_city;
          if (r.customer_address) patch.customer_address = r.customer_address;
          if (mode === "insert_only" || !Object.keys(patch).length) {
            skippedCount++;
            continue;
          }
          await writer.add("patch", { row: patch, line: index + 1, updated: true, keys: [id], matchId: id });
        } else if (match === null) {
          errors.push(`Ligne ${index + 1}: référence courte ambiguë.`);
        } else if (!r.customer_name || !r.customer_phone) {
          skippedCount++;
        } else {
          const newId = rawId || `cod-imp-${crypto.randomUUID()}`;
          await writer.add("insert", {
            row: {
              id: newId,
              customer_name: r.customer_name, customer_phone: r.customer_phone,
              customer_city: r.customer_city || "Maroc", customer_address: r.customer_address || "",
              total_mad: Number(r.total_mad) || 0, status: r.status || "pending", notes: r.notes || "",
              items: Array.isArray(r.items) ? r.items : [],
            },
            line: index + 1, updated: false, keys: [newId], onSuccess: () => existingIds.add(newId),
          });
        }
      }
      await writer.flush();

      try {
        revalidatePath(ADMIN_ORDERS_PATH);
      } catch {}
    } else if (entity === "products") {
      const writer = writerFor("products");
      const existingIds = new Set<string>();
      const idBySku = new Map<string, string>();
      const wantedIds = new Set(rows.map((row) => String(row.id || "").trim()));
      const wantedSkus = new Set(rows.map((row) => String(row.sku || "").trim().toLowerCase()).filter(Boolean));
      const lookup = importLookup(wantedIds, "sku", wantedSkus);
      for await (const page of readTable(db, "products", "id,sku", LOOKUP_PAGE_SIZE, signal, lookup)) {
        for (const product of page) {
          const id = String(product.id);
          const sku = String(product.sku || "").trim().toLowerCase();
          if (wantedIds.has(id) || wantedSkus.has(sku)) existingIds.add(id);
          if (wantedSkus.has(sku)) idBySku.set(sku, id);
        }
      }

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const skuKey = String(r.sku || "").trim().toLowerCase();
        const resolvedId =
          (r.id ? String(r.id).trim() : "") ||
          (skuKey && idBySku.get(skuKey)) ||
          `prod-imp-${crypto.randomUUID()}`;
        await writer.settleMatching([resolvedId, skuKey]);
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

        const { category_slugs: _cs, title_ar: _ta, updated_at: _up, ...compat } = payload;
        await writer.add(mode === "insert_only" ? "insert" : "id", {
          row: payload, line: i + 1, updated: exists, keys: [resolvedId, skuKey].filter(Boolean),
          compatibilityRow: compat, onSuccess: () => {
            existingIds.add(resolvedId);
            if (skuKey) idBySku.set(skuKey, resolvedId);
          },
        });
      }
      await writer.flush();

      revalidateStorefrontTag(CACHE_TAGS.products);
      revalidateStorefrontTag(CACHE_TAGS.categories);
      revalidateAllCatalogPaths();
      try {
        revalidatePath(ADMIN_PRODUCTS_PATH);
      } catch {}
    } else if (entity === "reviews") {
      const writer = writerFor("product_reviews");
      const reviewSignature = (row: Record<string, unknown>) => `${String(row.product_id || "").toLowerCase()}::${String(row.author_name || "").toLowerCase()}::${String(row.comment || "").trim().toLowerCase()}`;
      const wantedIds = new Set(rows.map((row) => String(row.id || "")).filter(Boolean));
      const wantedSignatures = new Set(mode === "insert_only" ? rows.map(reviewSignature) : []);
      const existingIds = new Set<string>();
      const signatures = new Set<string>();
      if (wantedIds.size || wantedSignatures.size) {
        const lookup = wantedSignatures.size ? undefined : { inIds: [...wantedIds] };
        for await (const page of readTable(db, "product_reviews", "id,product_id,author_name,comment", LOOKUP_PAGE_SIZE, signal, lookup)) {
          for (const row of page) {
            const id = String(row.id);
            if (wantedIds.has(id)) existingIds.add(id);
            const signature = reviewSignature(row);
            if (wantedSignatures.has(signature)) signatures.add(signature);
          }
        }
      }

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const sig = reviewSignature(r);
        const id = String(r.id || "");
        const keys = [id, sig].filter(Boolean);
        await writer.settleMatching(keys);
        const hasIdMatch = Boolean(id && existingIds.has(id));
        if (mode === "insert_only" && (hasIdMatch || signatures.has(sig))) {
          skippedCount++;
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

        await writer.add(hasIdMatch ? "id" : "insert", {
          row: payload, line: i + 1, updated: hasIdMatch, keys, matchId: id,
          onSuccess: () => {
            if (id) existingIds.add(id);
            signatures.add(sig);
          },
        });
      }
      await writer.flush();

      revalidateStorefrontTag(CACHE_TAGS.reviews);
      revalidateStorefrontTag(CACHE_TAGS.products);
      revalidateAllCatalogPaths();
      try {
        revalidatePath(ADMIN_REVIEWS_PATH);
      } catch {}
    } else if (entity === "faqs") {
      const writer = writerFor("faqs");
      const faqSignature = (row: Record<string, unknown>) => `${row.scope || "home"}::${row.product_id || ""}::${String(row.question_fr || "").trim().toLowerCase()}`;
      const wantedIds = new Set(rows.map((row) => String(row.id || "")).filter(Boolean));
      const wantedSignatures = new Set(mode === "insert_only" ? rows.map(faqSignature) : []);
      const existingIds = new Set<string>();
      const signatures = new Set<string>();
      if (wantedIds.size || wantedSignatures.size) {
        const lookup = wantedSignatures.size ? undefined : { inIds: [...wantedIds] };
        for await (const page of readTable(db, "faqs", "id,scope,product_id,question_fr", LOOKUP_PAGE_SIZE, signal, lookup)) {
          for (const row of page) {
            const id = String(row.id);
            if (wantedIds.has(id)) existingIds.add(id);
            const signature = faqSignature(row);
            if (wantedSignatures.has(signature)) signatures.add(signature);
          }
        }
      }

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const qSig = faqSignature(r);
        const id = String(r.id || "");
        const keys = [id, qSig].filter(Boolean);
        await writer.settleMatching(keys);
        const hasIdMatch = Boolean(id && existingIds.has(id));
        if (mode === "insert_only" && (hasIdMatch || signatures.has(qSig))) {
          skippedCount++;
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

        await writer.add(hasIdMatch ? "id" : "insert", {
          row: payload, line: i + 1, updated: hasIdMatch, keys, matchId: id,
          onSuccess: () => {
            if (id) existingIds.add(id);
            signatures.add(qSig);
          },
        });
      }
      await writer.flush();

      revalidateStorefrontTag(CACHE_TAGS.faqs);
      revalidateAllCatalogPaths();
      try {
        revalidatePath(ADMIN_FAQS_PATH);
      } catch {}
    } else if (entity === "newsletter") {
      const writer = writerFor("newsletter_subscribers");
      const emailOf = (row: Record<string, unknown>) => String(row.email || "").trim().toLowerCase();
      const emails = [...new Set(rows.map(emailOf).filter(Boolean))];
      const { data, error } = emails.length
        ? await db.from("newsletter_subscribers").select("email").in("email", emails).abortSignal(signal)
        : { data: [], error: null };
      if (error) throw new Error("Impossible de rechercher les inscrits à restaurer.", { cause: error });
      const existingEmails = new Set((data ?? []).map(emailOf));
      for (const [index, r] of rows.entries()) {
        const email = emailOf(r);
        await writer.settleMatching([email]);
        const exists = existingEmails.has(email);
        if (!email || (exists && mode === "insert_only")) {
          skippedCount++;
          continue;
        }
        await writer.add(mode === "insert_only" ? "insert" : "email", {
          row: { email, source: r.source || "footer", status: r.status === "unsubscribed" ? "unsubscribed" : "active" },
          line: index + 1, updated: exists, keys: [email], onSuccess: () => existingEmails.add(email),
        });
      }
      await writer.flush();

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
    if (err instanceof PublicRequestError) {
      return NextResponse.json({ error: err.status === 413 ? "Lot d'importation trop volumineux (2 Mo maximum)." : err.fr },
        { status: err.status, headers: NO_STORE_HEADERS });
    }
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
