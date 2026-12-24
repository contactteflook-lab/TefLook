import { AdminPushNotificationSettings } from "@/components/admin/AdminPushNotificationSettings";
import { AdminAnnouncementSettings } from "@/components/admin/AdminAnnouncementSettings";
import { AdminHeroSettings } from "@/components/admin/AdminHeroSettings";
import { AdminPwaInstallSettings } from "@/components/admin/AdminPwaInstallSettings";
import { AdminSiteSettingsForm } from "@/components/admin/AdminSiteSettingsForm";

type SettingsSearchParams = { section?: string | string[] };

export default async function AdminSettingsPage({
  searchParams,
}: {
  searchParams: Promise<SettingsSearchParams>;
}) {
  const { section } = await searchParams;
  const isWhatsApp = (Array.isArray(section) ? section[0] : section) === "whatsapp";
  const whatsappAvailable = Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);

  return (
    <div className="space-y-4 md:space-y-5 lg:space-y-6">
      <div className="pb-4 border-b border-border">
        <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground">
          {isWhatsApp ? "WhatsApp & Notifications" : "Paramètres généraux"}
        </h1>
      </div>

      <div className="admin-settings-cards grid grid-cols-1 items-start gap-3 md:gap-4 lg:grid-cols-2">
        <AdminSiteSettingsForm
          key={isWhatsApp ? "whatsapp" : "general"}
          section={isWhatsApp ? "whatsapp" : "general"}
        />
        {isWhatsApp ? (
          <div className="space-y-4">
            {!whatsappAvailable && (
              <p role="alert" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-foreground">
                L’envoi de messages WhatsApp depuis la console est indisponible. Contactez l’assistance pour l’activer.
              </p>
            )}
            <AdminPushNotificationSettings />
          </div>
        ) : (
          <AdminPwaInstallSettings />
        )}
      </div>
      {!isWhatsApp && <AdminAnnouncementSettings />}
      {!isWhatsApp && <AdminAnnouncementSettings placement="product" />}
      {!isWhatsApp && <AdminHeroSettings />}
    </div>
  );
}
