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

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
