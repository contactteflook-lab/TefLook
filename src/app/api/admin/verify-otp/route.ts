import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * This endpoint is no longer used.
 * Admin authentication now uses supabase.auth.signInWithPassword directly.
 */
export async function POST() {
  return NextResponse.json(
    { success: false, error: "This endpoint has been removed. Use email/password login." },
    { status: 410 }
  );
}
