import nodemailer from "nodemailer";
import { getSupabaseAdmin } from "@/lib/review-server";

export interface SendAdminOtpEmailParams {
  to: string;
  code: string;
  expiresInMinutes?: number;
}

export interface SendAdminOtpEmailResult {
  sent: boolean;
  provider?: "resend" | "sendgrid" | "brevo" | "smtp" | "supabase_function";
  error?: string;
  errorCode?: "NO_MAILER_CONFIGURED" | "DELIVERY_FAILED";
}

function buildOtpEmailContent(code: string, expiresInMinutes: number) {
  const subject = `Code de vérification TefLook Admin : ${code}`;
  const text = [
    "Bonjour,",
    "",
    `Voici votre code de vérification à 6 chiffres pour accéder à la console admin TefLook : ${code}`,
    "",
    `Ce code expire dans ${expiresInMinutes} minutes et ne peut être utilisé qu'une seule fois.`,
    "Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail.",
    "",
    "— Équipe TefLook",
  ].join("\n");

  const html = `
<!DOCTYPE html>
<html lang="fr">
  <body style="margin:0;padding:24px;background-color:#F3EFE6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1A3C34;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;margin:0 auto;background-color:#FFFFFF;border:1px solid rgba(75,147,147,0.2);border-radius:20px;overflow:hidden;">
      <tr>
        <td style="padding:28px 28px 18px;text-align:center;border-bottom:1px solid rgba(75,147,147,0.12);">
          <div style="font-size:20px;font-weight:800;letter-spacing:-0.02em;color:#1A3C34;">TefLook <span style="color:#4B9393;">Admin</span></div>
          <p style="margin:8px 0 0;font-size:13px;color:#4A6360;">Vérification en deux étapes</p>
        </td>
      </tr>
      <tr>
        <td style="padding:28px;text-align:center;">
          <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#1A3C34;">
            Utilisez le code unique ci-dessous pour vous connecter à la console d'administration :
          </p>
          <div style="display:inline-block;padding:14px 26px;border-radius:14px;background-color:#F3EFE6;border:1px solid rgba(75,147,147,0.28);font-size:30px;font-weight:800;letter-spacing:0.28em;color:#1A3C34;font-variant-numeric:tabular-nums;">
            ${code}
          </div>
          <p style="margin:18px 0 0;font-size:12px;color:#4A6360;">
            Ce code est valable pendant <strong>${expiresInMinutes} minutes</strong> et est à usage unique.
          </p>
        </td>
      </tr>
      <tr>
        <td style="padding:16px 28px;background-color:#F7FAFA;border-top:1px solid rgba(75,147,147,0.1);text-align:center;font-size:11px;color:#64748B;">
          Si vous n'avez pas demandé ce code, vous pouvez ignorer cet e-mail en toute sécurité.
        </td>
      </tr>
    </table>
  </body>
</html>`.trim();

  return { subject, text, html };
}

export async function sendAdminOtpEmail({
  to,
  code,
  expiresInMinutes = 5,
}: SendAdminOtpEmailParams): Promise<SendAdminOtpEmailResult> {
  const { subject, text, html } = buildOtpEmailContent(code, expiresInMinutes);

  // 1. Resend API (zero extra deps, ideal on Vercel)
  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  if (resendApiKey) {
    const fromEmail =
      process.env.RESEND_FROM_EMAIL?.trim() ||
      process.env.SMTP_FROM?.trim() ||
      "TefLook Admin <onboarding@resend.dev>";

    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [to],
          subject,
          text,
          html,
        }),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        console.error("Resend delivery failed:", res.status, errBody);
        return {
          sent: false,
          provider: "resend",
          errorCode: "DELIVERY_FAILED",
          error: "Échec de l'envoi de l'e-mail via Resend.",
        };
      }

      return { sent: true, provider: "resend" };
    } catch (err) {
      console.error("Resend request exception:", err);
      return {
        sent: false,
        provider: "resend",
        errorCode: "DELIVERY_FAILED",
        error: "Erreur réseau lors de l'envoi via Resend.",
      };
    }
  }

  // 2. SendGrid API
  const sendgridKey = process.env.SENDGRID_API_KEY?.trim();
  if (sendgridKey) {
    const fromEmail =
      process.env.SENDGRID_FROM_EMAIL?.trim() ||
      process.env.SMTP_FROM?.trim() ||
      to;

    try {
      const res = await fetch("https://api.sendgrid.com/v3/mail/send", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${sendgridKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: to }] }],
          from: { email: fromEmail, name: "TefLook Admin" },
          subject,
          content: [
            { type: "text/plain", value: text },
            { type: "text/html", value: html },
          ],
        }),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        console.error("SendGrid delivery failed:", res.status, errBody);
        return {
          sent: false,
          provider: "sendgrid",
          errorCode: "DELIVERY_FAILED",
          error: "Échec de l'envoi de l'e-mail via SendGrid.",
        };
      }

      return { sent: true, provider: "sendgrid" };
    } catch (err) {
      console.error("SendGrid exception:", err);
      return {
        sent: false,
        provider: "sendgrid",
        errorCode: "DELIVERY_FAILED",
        error: "Erreur réseau lors de l'envoi via SendGrid.",
      };
    }
  }

  // 3. Brevo API
  const brevoKey = process.env.BREVO_API_KEY?.trim();
  if (brevoKey) {
    const senderEmail =
      process.env.BREVO_FROM_EMAIL?.trim() ||
      process.env.SMTP_FROM?.trim() ||
      to;

    try {
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": brevoKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sender: { name: "TefLook Admin", email: senderEmail },
          to: [{ email: to }],
          subject,
          textContent: text,
          htmlContent: html,
        }),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        console.error("Brevo delivery failed:", res.status, errBody);
        return {
          sent: false,
          provider: "brevo",
          errorCode: "DELIVERY_FAILED",
          error: "Échec de l'envoi de l'e-mail via Brevo.",
        };
      }

      return { sent: true, provider: "brevo" };
    } catch (err) {
      console.error("Brevo exception:", err);
      return {
        sent: false,
        provider: "brevo",
        errorCode: "DELIVERY_FAILED",
        error: "Erreur réseau lors de l'envoi via Brevo.",
      };
    }
  }

  // 4. SMTP via Nodemailer (Gmail App Password or custom SMTP)
  const smtpUser =
    process.env.SMTP_USER?.trim() || process.env.GMAIL_USER?.trim() || "";
  const smtpPass =
    process.env.SMTP_PASS?.trim() || process.env.GMAIL_APP_PASSWORD?.trim() || "";
  const smtpHost =
    process.env.SMTP_HOST?.trim() ||
    (smtpUser.toLowerCase().endsWith("@gmail.com") ? "smtp.gmail.com" : "");

  if (smtpHost && smtpUser && smtpPass) {
    const port = Number(process.env.SMTP_PORT || 465) || 465;
    const secure = process.env.SMTP_SECURE
      ? process.env.SMTP_SECURE === "true"
      : port === 465;
    const fromHeader =
      process.env.SMTP_FROM?.trim() || `TefLook Admin <${smtpUser}>`;

    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port,
        secure,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });

      await transporter.sendMail({
        from: fromHeader,
        to,
        subject,
        text,
        html,
      });

      return { sent: true, provider: "smtp" };
    } catch (err) {
      console.error("SMTP Nodemailer delivery failed:", err);
      return {
        sent: false,
        provider: "smtp",
        errorCode: "DELIVERY_FAILED",
        error: "Échec de l'envoi SMTP. Vérifiez vos identifiants SMTP.",
      };
    }
  }

  // 5. Optional Supabase Edge Function mailer
  const edgeFnName = process.env.SUPABASE_OTP_EMAIL_FUNCTION?.trim();
  if (edgeFnName) {
    try {
      const supabaseAdmin = getSupabaseAdmin();
      const { error } = await supabaseAdmin.functions.invoke(edgeFnName, {
        body: { email: to, code, expiresInMinutes, subject, text, html },
      });
      if (error) {
        console.error("Supabase Edge Function OTP email failed:", error.message);
        return {
          sent: false,
          provider: "supabase_function",
          errorCode: "DELIVERY_FAILED",
          error: "Échec de l'envoi via la fonction Supabase Edge.",
        };
      }
      return { sent: true, provider: "supabase_function" };
    } catch (err) {
      console.error("Supabase Edge Function exception:", err);
      return {
        sent: false,
        provider: "supabase_function",
        errorCode: "DELIVERY_FAILED",
        error: "Erreur lors de l'appel à la fonction Supabase Edge.",
      };
    }
  }

  return {
    sent: false,
    errorCode: "NO_MAILER_CONFIGURED",
    error:
      "Aucun service d'envoi d'e-mail configuré côté serveur (RESEND_API_KEY, SMTP_USER/SMTP_PASS, SENDGRID_API_KEY ou BREVO_API_KEY).",
  };
}
