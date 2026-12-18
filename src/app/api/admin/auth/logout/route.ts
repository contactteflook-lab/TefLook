import type { NextRequest } from "next/server";
import { handleAdminLogout } from "@/app/api/admin/auth/logout-handler";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: NextRequest) {
  return handleAdminLogout(req, "/api/admin/auth/logout");
}
