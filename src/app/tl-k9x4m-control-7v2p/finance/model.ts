import { ADMIN_FINANCE_PATH } from "@/lib/admin-config";
import { CHILD_STORE_CATEGORIES } from "@/lib/teflook-categories";

export const FINANCE_PRICING_PATH = `${ADMIN_FINANCE_PATH}/pricing`;
export const FINANCE_DATA_PATH = `${ADMIN_FINANCE_PATH}/data`;
export const DEFAULT_COURIER = { delivery: 35, returned: 15 };

export const PERIODS = [
  ["today", "Aujourd’hui"],
  ["7d", "7 jours"],
  ["month", "Ce mois"],
  ["year", "Cette année"],
  ["all", "Tout"],
] as const;
export type Period = (typeof PERIODS)[number][0];

export const PILLARS = CHILD_STORE_CATEGORIES.map(({ value, titleFr }) => ({
  id: value,
  title: {
    independence: "Autonomie & compétences",
    confidence: "Confiance & compétences",
    criticalThinking: "Pensée critique & résolution de problèmes",
  }[value as "independence" | "confidence" | "criticalThinking"] ?? titleFr,
}));

export const EXPENSE_TYPES = [
  { label: "Meta Ads", category: "ads" },
  { label: "TikTok Ads", category: "ads" },
  { label: "Packaging / Inserts TefLook", category: "packaging" },
  { label: "Stock / Sourcing hors COGS", category: "other" },
  { label: "Livraison (facture transporteur)", category: "shipping" },
  { label: "Logiciels & SaaS", category: "software" },
  { label: "Autres frais", category: "other" },
] as const;

export interface Expense {
  id: string;
  title: string;
  category: (typeof EXPENSE_TYPES)[number]["category"];
  amount: number;
  expense_date: string;
  notes: string | null;
}

export interface PricingProduct {
  id: string;
  title: string;
  price: number;
  cost: number;
}

export interface FinanceRow {
  id: string;
  title: string;
  units: number;
  revenue: number;
  cogs: number;
  courier: number;
  overhead: number;
}

export interface FinanceReport {
  gross: number;
  collected: number;
  orders: number;
  delivered: number;
  returned: number;
  cogs: number;
  deliveryFees: number;
  returnFees: number;
  recordedDeliveryFees: boolean;
  manual: number;
  missingCosts: string[];
  expensesAvailable: boolean;
  expenses: Expense[];
  products: FinanceRow[];
  pillars: FinanceRow[];
}

const formatAmount = new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 2 });
const formatRate = new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 1 });
const casablanca = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Casablanca",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export const mad = (value: number | null) => value === null ? "—" : `${formatAmount.format(value)} MAD`;
export const amount = (value: number) => formatAmount.format(value);
export const percent = (value: number | null) => value === null ? "—" : `${formatRate.format(value)} %`;
export const ratio = (numerator: number, denominator: number) =>
  denominator > 0 ? 100 * numerator / denominator : null;
export const profit = (row: FinanceRow) => row.revenue - row.cogs - row.courier - row.overhead;
export const casablancaDay = (date = new Date()) => casablanca.format(date);
export const nonNegative = (raw: unknown) => {
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : 0;
};

export function landedCost(input: {
  width: number; length: number; height: number; weight: number;
  supplier: number; exchange: number; shipping: number; duty: number; packing: number;
}) {
  const volumetric = input.width * input.length * input.height / 5000;
  const billable = Math.max(input.weight, volumetric);
  const supplier = input.supplier * input.exchange;
  const shipping = billable * input.shipping;
  const duty = (supplier + shipping) * input.duty / 100;
  const total = supplier + shipping + duty + input.packing;
  return {
    volumetric, billable, supplier, shipping, duty, total,
    low: Math.floor(total * 2) / 2,
    high: Math.ceil(total * 2) / 2,
  };
}

export const COD_DEFAULTS = {
  leads: 100, confirmationRate: 80, deliveryRate: 75, price: 199, cogs: 50,
  cpl: 15, deliveryFee: DEFAULT_COURIER.delivery, returnFee: DEFAULT_COURIER.returned,
  confirmationFee: 0, packing: 0,
};

export function simulateCod(input: typeof COD_DEFAULTS) {
  const confirmRate = input.confirmationRate / 100;
  const deliveredRate = input.deliveryRate / 100;
  const confirmed = input.leads * confirmRate;
  const delivered = confirmed * deliveredRate;
  const returned = confirmed - delivered;
  const revenue = delivered * input.price;
  const product = delivered * input.cogs;
  const courier = delivered * input.deliveryFee + returned * input.returnFee;
  const ads = input.leads * input.cpl;
  const confirmation = input.leads * input.confirmationFee;
  const packaging = confirmed * input.packing;
  const charges = product + courier + ads + confirmation + packaging;
  const net = revenue - charges;
  const maxCpl = confirmRate * (
    deliveredRate * (input.price - input.cogs - input.deliveryFee)
    - (1 - deliveredRate) * input.returnFee - input.packing
  ) - input.confirmationFee;
  const deliveryContribution = input.price - input.cogs - input.deliveryFee + input.returnFee;
  const minimumDelivery = confirmRate > 0 && deliveryContribution > 0
    ? (input.cpl + input.confirmationFee + confirmRate * (input.packing + input.returnFee))
      / (confirmRate * deliveryContribution) * 100
    : null;
  const unit = (value: number) => delivered > 0 ? value / delivered : null;
  const targetPrice = delivered > 0 ? charges / delivered / 0.7 : null;
  const standardPrices = [149, 179, 199, 249, 299, 349, 399, 449, 499];
  const suggestedPrice = targetPrice === null ? null
    : standardPrices.find((price) => price >= targetPrice) ?? Math.ceil((targetPrice + 1) / 50) * 50 - 1;

  return {
    confirmed, delivered, returned, revenue, charges, net, maxCpl, minimumDelivery, targetPrice,
    suggestedPrice, margin: ratio(net, revenue), roi: ratio(net, charges),
    unitProduct: unit(product), unitCourier: unit(courier), unitAds: unit(ads),
    unitConfirmation: unit(confirmation), unitPackaging: unit(packaging),
    unitCharges: unit(charges), unitNet: unit(net),
  };
}
