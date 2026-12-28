import { z } from "zod";
import type { MarketResearchRecord } from "@/app/tl-k9x4m-control-7v2p/market-lab/records";

const counts = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const timestamp = z.string().datetime({ offset: true });
const postUrl = z.string().max(300).url().refine((value) =>
  /^https:\/\/(?:www\.)?instagram\.com\/(?:p|reel|tv)\/[\w-]+\/?(?:\?.*)?$/i.test(value));
const post = z.object({
  url: postUrl,
  publishedAt: timestamp,
  format: z.enum(["reel", "carousel", "image", "video"]),
  hashtags: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
  hook: z.string().trim().max(600).optional(),
  caption: z.string().trim().max(2200).optional(),
  objections: z.string().trim().max(1200).optional(),
  views: counts.optional(),
  likes: counts.optional(),
  comments: counts.optional(),
  shares: counts.optional(),
}).strict();

export const instagramPayload = z.object({
  version: z.literal(1),
  account: z.string().trim().regex(/^@?[\w.]{1,30}$/).transform((value) => value.replace(/^@/, "").toLowerCase()),
  observedAt: timestamp,
  windowStart: timestamp,
  completeWindow: z.boolean().default(false),
  followers: counts.optional(),
  posts: z.array(post).max(100),
}).strict().superRefine((value, ctx) => {
  const from = Date.parse(value.windowStart);
  const until = Date.parse(value.observedAt);
  if (from >= until || until > Date.now() + 5 * 60_000) {
    ctx.addIssue({ code: "custom", path: ["windowStart"], message: "Période de collecte invalide." });
  }
  if (value.posts.some(({ publishedAt }) => Date.parse(publishedAt) < from || Date.parse(publishedAt) > until)) {
    ctx.addIssue({ code: "custom", path: ["posts"], message: "Publication hors période." });
  }
});

export function instagramRecords(input: z.infer<typeof instagramPayload>): MarketResearchRecord[] {
  const links = new Map(input.posts.map((item) => [`https://www.instagram.com${new URL(item.url).pathname.replace(/\/$/, "")}/`, item]));
  const duration = Date.parse(input.observedAt) - Date.parse(input.windowStart);
  const period = `${input.windowStart} → ${input.observedAt}`;
  const frequency = input.completeWindow && duration >= 7 * 86_400_000
    ? Math.round(links.size * 7 * 86_400_000 / duration * 100) / 100 : undefined;
  const account = `@${input.account}`;
  const accountMetrics = JSON.stringify({ observedPosts: links.size, completeWindow: input.completeWindow, followers: input.followers });
  const snapshot = (rawRef: string, signals: MarketResearchRecord["signals"]): MarketResearchRecord => ({
    source: "Instagram", confidence: null, fetchedAt: input.observedAt, rawRef, signals,
  });
  return [
    snapshot(`https://www.instagram.com/${input.account}/`, {
      subject: account, accounts: account, period, metrics: accountMetrics,
      ...(frequency === undefined ? {} : { frequency }),
    }),
    ...Array.from(links, ([url, entry]) => snapshot(url, {
      subject: account, accounts: [account, ...entry.hashtags].join(" "), format: entry.format, period,
      publishedAt: entry.publishedAt, hooks: entry.hook ?? "", profile: entry.caption ?? "",
      objections: entry.objections ?? "",
      metrics: JSON.stringify({ views: entry.views, likes: entry.likes, comments: entry.comments, shares: entry.shares }),
    })),
  ];
}
