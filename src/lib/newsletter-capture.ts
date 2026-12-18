import { getSupabaseAdmin } from "@/lib/review-server";
import { normalizeNewsletterSource, type NewsletterSource } from "@/lib/community-submissions";
import { isDisposableEmail, normalizeEmail } from "@/lib/email-guard";

export async function captureNewsletterSubscriber({
  email, source,
}: {
  email: string | null | undefined;
  source: NewsletterSource;
}): Promise<void> {
  const address = normalizeEmail(email);
  if (!address || isDisposableEmail(address)) return;

  try {
    const { error } = await getSupabaseAdmin().rpc("subscribe_newsletter_email", {
      address, signup_source: normalizeNewsletterSource(source),
    });
    if (error) console.warn("Newsletter capture failed", error.code);
  } catch {
    // Newsletter capture must never fail checkout or contact submission.
  }
}
