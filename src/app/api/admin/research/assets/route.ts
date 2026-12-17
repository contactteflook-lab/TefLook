import { ADMIN_RESEARCH_PATH } from "@/lib/admin-config";
import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { R2_BUCKET_NAME, r2Configured } from "@/lib/r2";
import { researchAssetHandlers } from "@/lib/research-asset-handlers";
import {
  deleteResearchStorageUrls,
  RESEARCH_ASSETS_BUCKET,
  uploadBufferToResearchAssetsStorage,
} from "@/lib/storage-research";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const { POST, DELETE } = researchAssetHandlers({
  adminPath: ADMIN_RESEARCH_PATH,
  getDb: createServiceRoleSupabaseClient,
  table: "brand_research_items",
  cover: "cover_image_url",
  folderPrefix: "doc",
  bucket: () => r2Configured ? R2_BUCKET_NAME : RESEARCH_ASSETS_BUCKET,
  upload: uploadBufferToResearchAssetsStorage,
  remove: async (urls, id) => (await deleteResearchStorageUrls(urls, id)).removedPaths,
});
