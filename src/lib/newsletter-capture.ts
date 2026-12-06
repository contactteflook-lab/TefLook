import { getSupabaseAdmin } from "@/lib/review-server";
import {
  normalizeNewsletterSource,
  type NewsletterSource,
} from "@/lib/community-submissions";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Safely captures an email from checkout orders or contact submissions into
 * `newsletter_subscribers` with its origin source without blocking or failing
 * the primary flow. Never overrides an already-unsubscribed user.
 */
export async function captureNewsletterSubscriber({
  email,
  source,
}: {
  email: string | null | undefined;
  source: NewsletterSource;
}): Promise<void> {
  const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail) || cleanEmail.length > 200) {
    return;
  }

  const normalizedSource = normalizeNewsletterSource(source);

  try {
    const supabase = getSupabaseAdmin();
    const { data: existing } = await supabase
      .from("newsletter_subscribers")
      .select("id")
      .eq("email", cleanEmail)
      .maybeSingle();

    if (existing?.id) return;

    const { error } = await supabase
      .from("newsletter_subscribers")
      .insert([{ email: cleanEmail, status: "active", source: normalizedSource }]);

    if (error && (error.code === "42703" || error.code === "PGRST204")) {
      await supabase
        .from("newsletter_subscribers")
        .insert([{ email: cleanEmail, status: "active" }]);
    }
  } catch {
    // Non-blocking capture: never fail checkout or contact submission
  }
}
