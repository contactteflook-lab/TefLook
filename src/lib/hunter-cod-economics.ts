type CodInputs = {
  landedCost: number;
  shipping: number;
  refusalRate: number;
  cpa: number;
  sellingPrice: number;
};

export function computeCodEconomics({ landedCost, shipping, refusalRate, cpa, sellingPrice }: CodInputs) {
  const deliveredShare = 1 - refusalRate / 100;
  const revenuePerDispatch = deliveredShare * sellingPrice;
  const contributionBeforeAds = deliveredShare * (sellingPrice - landedCost) - shipping;
  const profitPerDispatch = contributionBeforeAds - cpa;
  return {
    profitPerDelivery: deliveredShare > 0 ? profitPerDispatch / deliveredShare : null,
    marginPercent: revenuePerDispatch > 0 ? 100 * profitPerDispatch / revenuePerDispatch : null,
    maxCpa: Math.max(0, contributionBeforeAds),
    profitableBeforeAds: contributionBeforeAds > 0,
    breakEvenRoas: contributionBeforeAds > 0 ? revenuePerDispatch / contributionBeforeAds : null,
  };
}
