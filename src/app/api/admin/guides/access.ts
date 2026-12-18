import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { adminGuidesClient } from "@/lib/guides-server";
import {
  GUIDE_AGES, GUIDE_FAQ_LIMIT, GUIDE_PRODUCT_LIMIT, GUIDE_SLUG_PATTERN,
  guideImageUrl, guidePath, slugifyGuide, type GuideFields,
} from "@/lib/guides";
import { publicBody, PublicRequestError } from "@/lib/public-request";
import { CHILD_STORE_CATEGORIES } from "@/lib/teflook-categories";
import { cleanGuideBody } from "@/lib/guide-body";

const buckets = new Map<string, { count: number; expires: number }>();
const forbiddenControls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const field = (max: number, min = 0) => z.string().trim().min(min).max(max).refine((text) => !forbiddenControls.test(text));
const optionalText = (max: number) => field(max).nullable().transform((value) => value || null);
const unique = <T,>(values: T[]) => [...new Set(values)];
const faq = z.object({
  question: field(250, 1), answer: field(2000, 1),
  question_ar: optionalText(250).optional(), answer_ar: optionalText(2000).optional(),
}).strict();

const fields = z.object({
  slug: field(300).transform(slugifyGuide).pipe(z.string().regex(GUIDE_SLUG_PATTERN)),
  status: z.enum(["draft", "published"]),
  is_recommended: z.boolean(),
  title_fr: field(150, 1),
  excerpt_fr: field(400),
  quick_answer_fr: field(1200),
  body_fr: field(32_000).transform(cleanGuideBody),
  title_ar: optionalText(150),
  excerpt_ar: optionalText(400),
  quick_answer_ar: optionalText(1200),
  body_ar: optionalText(32_000).transform((value) => value && cleanGuideBody(value) || null),
  cover_image_url: field(2048).nullable()
    .refine((value) => !value || Boolean(guideImageUrl(value)), "URL de couverture invalide.")
    .transform(guideImageUrl),
  cover_image_alt: optionalText(250),
  seo_title: optionalText(70),
  seo_description: optionalText(160),
  target_keyword: field(250),
  secondary_keywords: z.array(field(250, 1)).max(15).transform(unique),
  age_stages: z.array(z.enum(GUIDE_AGES)).max(GUIDE_AGES.length).transform(unique),
  pillar_slug: field(100).nullable().refine((value) =>
    value === null || CHILD_STORE_CATEGORIES.some(({ slug }) => slug === value), "Pilier invalide."),
  faq_items: z.array(faq).max(GUIDE_FAQ_LIMIT),
  related_product_handles: z.array(field(180, 1)
    .refine((value) => /^[\p{L}\p{N}_-][\p{L}\p{N}._-]*$/u.test(value))).max(GUIDE_PRODUCT_LIMIT).transform(unique),
}).strict();

export const guideId = z.string().uuid();
export const guideVersion = z.string().datetime({ offset: true });
const jsonOptions = { headers: { "Cache-Control": "private, no-store" } };
export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { ...jsonOptions, status });
}

export async function guideAccess(request: NextRequest, action: "view" | "edit" | "delete") {
  const auth = await requireAdminApiAuth(request);
  if (!auth.authorized) return auth;
  const permissions = auth.permissions.guides;
  if (!auth.isSuperAdmin && (!permissions.view || !permissions[action])) {
    return { authorized: false as const, response: json({ error: "Accès refusé." }, 403) };
  }

  if (action !== "view") {
    const origin = request.headers.get("origin");
    // Next may use its listener hostname in nextUrl (for example localhost).
    const host = request.headers.get("host") ?? request.nextUrl.host;
    const expectedOrigin = `${request.nextUrl.protocol}//${host}`;
    if ((origin && origin !== expectedOrigin) || request.headers.get("sec-fetch-site") === "cross-site") {
      return { authorized: false as const, response: json({ error: "Origine de la requête invalide." }, 403) };
    }
  }

  const now = Date.now();
  const key = `${auth.userId}:${action === "view" ? "read" : "write"}`;
  const bucket = buckets.get(key);
  if (bucket && bucket.expires > now) {
    if (bucket.count >= (action === "view" ? 120 : 30)) {
      const response = json({ error: "Trop de requêtes. Réessayez dans un instant." }, 429);
      response.headers.set("Retry-After", String(Math.ceil((bucket.expires - now) / 1000)));
      return { authorized: false as const, response };
    }
    bucket.count++;
  } else {
    if (buckets.size >= 4096) {
      for (const [id, value] of buckets) if (value.expires <= now) buckets.delete(id);
      if (buckets.size >= 4096) buckets.delete(buckets.keys().next().value!);
    }
    buckets.set(key, { count: 1, expires: now + 60_000 });
  }

  try {
    const db = adminGuidesClient();
    if (db) return { ...auth, db, canEdit: auth.isSuperAdmin || permissions.edit, canDelete: auth.isSuperAdmin || permissions.delete };
  } catch (error) {
    console.error("Guides Supabase configuration", error);
  }
  return { authorized: false as const, response: json({ error: "Configurez la connexion Supabase du compte 3." }, 503) };
}

const createFields = fields.partial().extend({ title_fr: fields.shape.title_fr });
const updateFields = fields.partial().extend({ expected_updated_at: guideVersion.optional() });

export async function readGuideInput(request: NextRequest, mode: "create" | "update") {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return { response: json({ error: "Le format JSON est requis." }, 415) };
  }

  try {
    const raw = await publicBody(request, 320_000, (body) => body.json());
    const schema = mode === "create" ? createFields : updateFields;
    const parsed = schema.safeParse(mode === "create" && raw && typeof raw.title_fr === "string" && raw.slug === undefined
      ? { ...raw, slug: raw.title_fr }
      : raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const path = issue.path.join(".");
      return { response: json({ error: path ? `Champ invalide (${path}).` : "Données du guide invalides." }, 400) };
    }
    const { expected_updated_at: expectedUpdate, ...changes } = parsed.data as Partial<GuideFields> & { expected_updated_at?: string };
    if (!Object.keys(changes).length) return { response: json({ error: "Aucun champ à enregistrer." }, 400) };
    return { changes, expectedUpdate };
  } catch (error) {
    if (error instanceof PublicRequestError) return { response: json({ error: error.fr }, error.status) };
    throw error;
  }
}

export function publicationError(guide: Partial<GuideFields>) {
  if (guide.status !== "published") return null;
  if (!guide.excerpt_fr || !guide.quick_answer_fr || !guide.body_fr || !guide.target_keyword) {
    return json({ error: "Renseignez le résumé, la réponse rapide, le contenu et le mot-clé cible avant de publier." }, 400);
  }
  return null;
}

export function guideDbError(error: { code?: string; message?: string }) {
  if (error.code === "23505") return json({ error: "Cette adresse de guide est déjà utilisée." }, 409);
  if (["PGRST204", "PGRST205", "42P01", "42703"].includes(error.code ?? "")) {
    return json({ error: "Appliquez les migrations des guides au compte Supabase 3." }, 503);
  }
  console.error("Guides database", error);
  return json({ error: "Impossible d’accéder aux guides." }, 503);
}

export function refreshGuides(...slugs: string[]) {
  revalidatePath("/guides");
  for (const slug of new Set(slugs)) revalidatePath(guidePath(slug));
}
