import { z } from "zod";
import type { MarketResearchRecord } from "@/app/tl-k9x4m-control-7v2p/market-lab/records";

export const isoMarkets = ["MA", "FR", "US", "GB", "DE", "ES", "SA", "AE", "CN"] as const;
export const scanInput = z.object({
  query: z.string().trim().min(2).max(200),
  markets: z.array(z.enum(isoMarkets)).min(1).max(3).default(["MA"]),
  niche: z.string().trim().min(1).max(120).default("TefLook"),
});
export type ScanInput = z.infer<typeof scanInput>;
export type ConnectorStatus = "Live" | "Configured" | "Partial" | "Manual";
export type Result = {
  source: string;
  state: "live" | "cached" | "error" | "limited";
  count?: number;
  code?: string;
};
export type Run = {
  id: string;
  query: string;
  trigger: "manual" | "scheduled" | "instagram";
  status: "running" | "completed" | "partial" | "failed";
  inserted: number;
  details: Result[];
  started_at: string;
};

const opportunityText = z.object({
  summary: z.string().trim().min(1).max(1200),
  persona: z.string().trim().max(1000),
  experiment: z.string().trim().min(1).max(1000),
  missingEvidence: z.string().trim().min(1).max(1000),
});
export const opportunity = z.object({
  score: z.number().int().min(0).max(100),
  fr: opportunityText,
  ar: opportunityText,
  darija: opportunityText,
});
export type Opportunity = z.infer<typeof opportunity>;
export type Row = {
  id: string;
  record: MarketResearchRecord;
  analysis: Opportunity | null;
  updated_at: string;
};
