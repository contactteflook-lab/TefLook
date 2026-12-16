import type { NextRequest } from "next/server";
import { POST as verify } from "@/app/tl-k9x4m-control-7v2p/hunter/market-data/verify-ad/route";

export const runtime = "nodejs";

export function POST(request: NextRequest) {
  return verify(request);
}
