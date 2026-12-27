This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## AI Data Bridge

1. Apply `supabase/ai_bridge.sql` to the storefront Supabase project after its existing migrations.
2. Set `AI_BRIDGE_SECRET` to a long, randomly generated token in the TefLook server environment. Use the same token in the AI Experts Hub server environment.
3. Open `/admin/ai-access` or **Paramètres → Accès IA** as a super admin. Enable the scopes you approve and select **Preview Snapshot JSON** to inspect the response.
4. From the Hub server, call `GET /api/ai-bridge/snapshot` on TefLook over HTTPS with `Authorization: Bearer <token>`.

All scopes start disabled. The response is `{}` until a scope is enabled, and disabled scopes are omitted. Orders and traffic use rolling 7-day and 30-day windows. COD confirmation counts confirmed, preparing, shipped and delivered orders against all COD orders. Delivery compares delivered orders against shipped, delivered and returned orders. AOV uses delivered orders. Product metrics rank catalog items by delivered line revenue over 30 days, with margin estimated from current catalog costs before order-level discounts and shipping.

## WhatsApp COD and support

1. Apply `supabase/whatsapp_system.sql` to the storefront Supabase project after the existing migrations, then run `supabase/migrations/20261213020000_whatsapp_inbox_analysis.sql` if WhatsApp was just provisioned. For an existing WhatsApp installation, apply the numbered migration before deploying the Inbox changes. Configure the service-role key, WhatsApp settings, Gemini key, and cron secret from `.env.example`.
2. In Meta WhatsApp Manager, approve French (`fr`) and Arabic (`ar`) utility templates for confirmation and reminder. Each template needs an image header, four positional body variables in order (products with quantities, total with DH, city, address), and quick replies at indices 0, 1, and 2 for confirm, modify, and cancel. Approve the shipped template under the same name in both languages, with one positional body variable for the order reference.
3. Set `WHATSAPP_PUBLIC_ORIGIN` to the public HTTPS storefront and allow any additional public product image hosts with `WHATSAPP_IMAGE_HOSTS`. Subscribe the Meta app to the WhatsApp `messages` webhook at `/api/webhooks/whatsapp` and use the configured verify token. POST requests are authenticated with the Meta app secret.
4. Use the every-minute Vercel cron on a plan that supports it, or schedule the same endpoint externally with `Authorization: Bearer <CRON_SECRET>`. The 90- and 150-minute thresholds start when Meta accepts the first template.
5. Use the existing **Support WhatsApp** staff permissions to grant inbox viewing and editing. Agents with edit permission can take over and reply within the 24-hour WhatsApp customer-service window.

Gemini handles contact corrections and quantity changes to existing order lines. The server recalculates shipping and totals and verifies stock. New products, variant changes, and price adjustments are routed to an advisor.

## Android admin notifications

1. Apply `supabase/migrations/20261213050000_create_admin_fcm_tokens.sql` and set `SUPABASE_SERVICE_ROLE_KEY` and `FIREBASE_SERVICE_ACCOUNT_JSON` in the Next.js server environment. Use the full service-account JSON for the Firebase project that registers the Android app, with permission to send FCM HTTP v1 messages.
2. In the Android wrapper, request notification permission and obtain the Firebase registration token. In the admin WebView, call `window.teflookAdminFcm.registerToken(token)` once the bridge is available. Listen for `teflook:admin-fcm-ready` on `window` to pass a token received before sign-in, and call the same method on token refresh. The method returns a promise that rejects if registration fails.
3. On a notification tap, pass `data.url` from the Android launch intent or Capacitor push action to `window.teflookAdminFcm.openNotification(url)`. For a cold launch, hold the URL until the bridge is ready. The method returns whether the admin shell accepted the link.
4. For background sounds, bundle `public/sounds/order-cha-ching.wav` and `public/sounds/notification-soft.wav` in the wrapper's `android/app/src/main/res/raw/` as `order_cha_ching.wav` and `notification_soft.wav`. Create Android notification channels `teflook_admin_orders_v1` and `teflook_admin_alerts_v1` with their respective sound resources before registering for push.
5. In the foreground, pass the data from Capacitor's `pushNotificationReceived` event to `window.teflookAdminFcm?.receiveNotification(notification.data)`. Keep native foreground sound disabled when using this handler so that the WebView can deduplicate the push against live admin events.

The token API accepts `POST` and `DELETE` with JSON `{ "token": "…" }` and uses the admin session cookie. Web Push settings continue to control browser subscriptions. Android delivery uses the registered device and the staff account's permissions.

## Import des détails de recherche Hunter

Dans l’administration Hunter, sélectionnez un track et un pays, joignez un fichier JSON facultatif, puis cliquez sur **Lancer Recherche Complète (Étapes 1 → 7)**. Les lignes sont ajoutées après la septième étape, une section par sauvegarde. Voici un exemple de fichier.

```json
{
  "keywords": ["gourde enfant"],
  "research_details": {
    "tiktokTopProduct": [{"product": "Gourde enfant", "likes": 1200}],
    "tiktokKeyword": [{"trendingKeyword": "gourde enfant"}],
    "winCountriesTracking": [{"country": "Japan", "niche": "Accessoires enfants"}],
    "competitor": [{"competitor": "Exemple", "productName": "Gourde enfant"}],
    "finaly": [{"notedProduct": "Gourde isotherme"}],
    "systemFiltering": [{"productName": "Gourde enfant", "testCase": "Not yet"}]
  }
}
```

Chaque section est facultative et accepte jusqu’à 100 lignes. Une ligne doit renseigner au moins une colonne du tableau Hunter. Les champs image acceptent les liens HTTPS `i.ibb.co` et `ibb.co`. Le pays et le track viennent de la sélection Hunter. Le pays remplit aussi `region` dans les tableaux TikTok lorsque ce champ est vide. Les mots-clés proviennent de la recherche en cours si `keywords` est omis. Une ligne peut préciser ses propres termes via `researchKeywords`.

L’extension Chrome peut ajouter `research_details` et `keywords` à un envoi existant vers `POST /api/admin/hunter/extension-import`. Pour un envoi dédié, utilisez le même JSON avec `"target": "research_details"` et les champs `track`, `country`, `topic`. Utilisez l’en-tête habituel `x-teflook-ext-key`. La file `GET /api/admin/hunter/extension-queue?target=research_details&track=24h&country=MA&topic=teflook` fournit les mots-clés et la `revision` à joindre au POST pour détecter une modification concurrente. En cas de conflit 409, relisez la file avant de renvoyer. La réponse POST indique les ajouts par tableau dans `researchImported`.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
