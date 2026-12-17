import { ADMIN_RESEARCH_PATH } from "@/lib/admin-config";
import { R2_BUCKET_NAME, r2Configured } from "@/lib/r2";
import { researchAssetHandlers } from "@/lib/research-asset-handlers";
import {
  deleteResearchAssetsFromProject2,
  getSupabaseResearchClient,
  RESEARCH_ASSETS_BUCKET,
  uploadResearchAssetToProject2,
} from "@/lib/supabase-research";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const { POST, DELETE } = researchAssetHandlers({
  adminPath: ADMIN_RESEARCH_PATH,
  getDb: getSupabaseResearchClient,
  table: "product_research_entries",
  cover: "thumbnail_url",
  folderPrefix: "entry",
  bucket: () => r2Configured ? R2_BUCKET_NAME : RESEARCH_ASSETS_BUCKET,
  upload: uploadResearchAssetToProject2,
  remove: deleteResearchAssetsFromProject2,
});
