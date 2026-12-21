import type { Metadata } from "next";
import MarketLab from "./MarketLab";

export const metadata: Metadata = {
  title: "Market Research Module 2 | TefLook Admin",
};

export default function MarketLabPage() {
  return <MarketLab />;
}
