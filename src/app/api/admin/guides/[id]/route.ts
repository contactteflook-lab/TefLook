import type { NextRequest } from "next/server";
import type { Guide } from "@/lib/guides";
import { guideAccess, guideDbError, guideId, guideVersion, json, publicationError, readGuideInput, refreshGuides } from "../access";

type RouteContext = { params: Promise<{ id: string }> };
const missing = () => json({ error: "Guide introuvable." }, 404);
const invalidId = () => json({ error: "Identifiant de guide invalide." }, 400);
const conflict = () => json({ error: "Ce guide a changé. Rouvrez-le avant de réessayer." }, 409);

export async function GET(request: NextRequest, { params }: RouteContext) {
  const auth = await guideAccess(request, "view");
  if (!auth.authorized) return auth.response;
  const { id } = await params;
  if (!guideId.safeParse(id).success) return invalidId();

  const { data, error } = await auth.db.from("seo_guides").select().eq("id", id).maybeSingle();
  if (error) return guideDbError(error);
  return data ? json({ guide: data }) : missing();
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const auth = await guideAccess(request, "edit");
  if (!auth.authorized) return auth.response;
  const { id } = await params;
  if (!guideId.safeParse(id).success) return invalidId();

  const input = await readGuideInput(request, "update");
  if (input.response) return input.response;
  const current = await auth.db.from("seo_guides").select().eq("id", id).maybeSingle();
  if (current.error) return guideDbError(current.error);
  if (!current.data) return missing();

  const guide = current.data as Guide;
  if (input.expectedUpdate && input.expectedUpdate !== guide.updated_at) return conflict();

  const invalid = publicationError({ ...guide, ...input.changes });
  if (invalid) return invalid;

  const { data, error } = await auth.db.from("seo_guides").update(input.changes)
    .eq("id", id).eq("updated_at", guide.updated_at).select().maybeSingle();
  if (error) return guideDbError(error);
  if (!data) return conflict();
  refreshGuides(guide.slug, data.slug);
  return json({ guide: data });
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
  const auth = await guideAccess(request, "delete");
  if (!auth.authorized) return auth.response;
  const { id } = await params;
  if (!guideId.safeParse(id).success) return invalidId();

  const expectedUpdate = request.nextUrl.searchParams.get("expected_updated_at");
  if (expectedUpdate !== null && !guideVersion.safeParse(expectedUpdate).success) {
    return json({ error: "Version du guide invalide." }, 400);
  }
  let query = auth.db.from("seo_guides").delete().eq("id", id);
  if (expectedUpdate) query = query.eq("updated_at", expectedUpdate);
  const { data, error } = await query.select("slug").maybeSingle();
  if (error) return guideDbError(error);
  if (!data) return expectedUpdate ? conflict() : missing();
  refreshGuides(data.slug);
  return json({ ok: true });
}
