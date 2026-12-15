import { AdminPushNotificationSettings } from "@/components/admin/AdminPushNotificationSettings";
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

  return (
    <div className="space-y-5 lg:space-y-6">
      <div className="pb-4 border-b border-border">
        <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground">
          {isWhatsApp ? "WhatsApp & Notifications" : "Paramètres généraux"}
        </h1>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <AdminSiteSettingsForm
          key={isWhatsApp ? "whatsapp" : "general"}
          section={isWhatsApp ? "whatsapp" : "general"}
        />
        {isWhatsApp ? (
          <div className="space-y-4">
            <WhatsAppCloudSettings />
            <AdminPushNotificationSettings />
          </div>
        ) : (
          <AdminPwaInstallSettings />
        )}
      </div>
    </div>
  );
}

function WhatsAppCloudSettings() {
  const groups = [
    {
      label: "Connexion à l’API",
      configured: Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
    },
    {
      label: "Confirmation (FR)",
      configured: Boolean(process.env.WHATSAPP_TEMPLATE_FR),
    },
    {
      label: "Confirmation (AR)",
      configured: Boolean(process.env.WHATSAPP_TEMPLATE_AR),
    },
    {
      label: "Rappel (FR)",
      configured: Boolean(process.env.WHATSAPP_TEMPLATE_REMINDER_FR),
    },
    {
      label: "Rappel (AR)",
      configured: Boolean(process.env.WHATSAPP_TEMPLATE_REMINDER_AR),
    },
    {
      label: "Expédition",
      configured: Boolean(process.env.WHATSAPP_TEMPLATE_SHIPPED),
    },
  ];

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-6">
      <h2 className="font-display text-lg font-bold text-foreground">WhatsApp Cloud API et modèles</h2>
      <p className="text-sm text-muted-foreground">
        Les identifiants et les modèles approuvés dans Meta se règlent dans les variables du déploiement.
      </p>
      <dl className="divide-y divide-border text-sm">
        {groups.map(({ label, configured }) => (
          <div key={label} className="flex justify-between gap-3 py-2">
            <dt>{label}</dt>
            <dd className="text-muted-foreground">{configured ? "Configuré" : "À configurer"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
