import { NextResponse } from "next/server";

/**
 * This endpoint is no longer used.
 * Admin authentication now uses supabase.auth.signInWithPassword directly.
 */
export async function retiredAdminOtpPost() {
  return NextResponse.json(
    { success: false, error: "This endpoint has been removed. Use email/password login." },
    { status: 410 }
  );
}
