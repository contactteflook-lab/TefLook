"use client";

import { useEffect, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { ArrowLeft, Calculator, Package, Save, Target, Truck } from "lucide-react";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { ADMIN_FINANCE_PATH } from "@/lib/admin-config";
import { adminFetch } from "@/lib/admin-offline";
import { cn } from "@/lib/utils";
import {
  amount, COD_DEFAULTS, FINANCE_DATA_PATH, landedCost, mad, nonNegative, percent, simulateCod,
  type PricingProduct,
} from "../model";
import {
  fieldGrid, inputStyle, MetricCard, Metrics, NumericField, panel, primaryButton,
  secondaryButton, SectionTitle,
} from "../ui";

const TABS = [
  { id: "sourcing", label: "Sourcing & Landed Cost", icon: Package },
  { id: "cod", label: "Simulateur COD Maroc", icon: Calculator },
] as const;
type Tab = (typeof TABS)[number]["id"];

const SOURCING_DEFAULTS = {
  width: "", length: "", height: "", weight: "", supplier: "", exchange: "",
  shipping: "", duty: "", packing: "",
};

const DIMENSIONS = [
  ["width", "Largeur (cm)"],
  ["length", "Longueur (cm)"],
  ["height", "Hauteur (cm)"],
  ["weight", "Poids réel (kg)"],
] as const;

const COD_FIELDS: { key: keyof typeof COD_DEFAULTS; label: string; max?: number; step?: string }[] = [
  { key: "leads", label: "Commandes / Leads", step: "1" },
  { key: "confirmationRate", label: "Taux de confirmation (%)", max: 100 },
  { key: "deliveryRate", label: "Taux de livraison (%)", max: 100 },
  { key: "price", label: "Prix de vente / AOV (MAD)" },
  { key: "cogs", label: "Coût produit COGS (MAD)" },
  { key: "cpl", label: "CPL / coût pub par commande (MAD)" },
  { key: "deliveryFee", label: "Frais livraison livrée (MAD)" },
  { key: "returnFee", label: "Frais retour (MAD)" },
  { key: "confirmationFee", label: "Confirmation / Call center (MAD)" },
  { key: "packing", label: "Packaging (MAD)" },
];

function ProductSelect({ products, selected, onChange, custom }: {
  products: PricingProduct[]; selected: string; onChange: (id: string) => void; custom: string;
}) {
  return <label className="block min-w-0 text-xs font-medium text-muted-foreground">
    Produit TefLook
    <select className={inputStyle} value={selected} onChange={(event) => onChange(event.target.value)}>
      <option value="">{custom}</option>
      {products.map((product) => <option key={product.id} value={product.id}>{product.title}</option>)}
    </select>
  </label>;
}

export default function PricingPage() {
  const { permissions, isSuperAdmin } = useAdminPermissions();
  const canSave = isSuperAdmin || permissions.products.edit;
  const [tab, setTab] = useState<Tab>("sourcing");
  const [products, setProducts] = useState<PricingProduct[]>([]);
  const [catalogError, setCatalogError] = useState("");
  const [sourcingId, setSourcingId] = useState("");
  const [codId, setCodId] = useState("");
  const [currency, setCurrency] = useState<"MAD" | "USD">("MAD");
  const [sourcing, setSourcing] = useState(SOURCING_DEFAULTS);
  const [cod, setCod] = useState<Record<keyof typeof COD_DEFAULTS, number | string>>(COD_DEFAULTS);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function loadProducts() {
      try {
        const response = await adminFetch(`${FINANCE_DATA_PATH}?view=catalog`, { signal: controller.signal, cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Catalogue indisponible.");
        if (!controller.signal.aborted) setProducts(data.products);
      } catch {
        if (!controller.signal.aborted) setCatalogError("Catalogue indisponible. La saisie manuelle reste disponible.");
      }
    }
    void loadProducts();
    return () => controller.abort();
  }, []);

  const product = products.find((item) => item.id === sourcingId);
  const codProduct = products.find((item) => item.id === codId);
  const exchange = currency === "MAD" ? 1 : nonNegative(sourcing.exchange);
  const estimate = landedCost({
    width: nonNegative(sourcing.width), length: nonNegative(sourcing.length),
    height: nonNegative(sourcing.height), weight: nonNegative(sourcing.weight),
    supplier: nonNegative(sourcing.supplier), exchange, shipping: nonNegative(sourcing.shipping),
    duty: nonNegative(sourcing.duty), packing: nonNegative(sourcing.packing),
  });
  const isEstimateReady = exchange > 0;
  const storedCost = Math.round((estimate.total + Number.EPSILON) * 100) / 100;
  const canStoreEstimate = isEstimateReady && sourcing.supplier !== "" && storedCost > 0 && storedCost <= 99_999_999.99;
  const result = simulateCod({
    leads: Math.floor(nonNegative(cod.leads)), confirmationRate: nonNegative(cod.confirmationRate),
    deliveryRate: nonNegative(cod.deliveryRate), price: nonNegative(cod.price), cogs: nonNegative(cod.cogs),
    cpl: nonNegative(cod.cpl), deliveryFee: nonNegative(cod.deliveryFee), returnFee: nonNegative(cod.returnFee),
    confirmationFee: nonNegative(cod.confirmationFee), packing: nonNegative(cod.packing),
  });

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>) {
    const currentIndex = TABS.findIndex((item) => item.id === tab);
    const nextIndex = { ArrowLeft: 1 - currentIndex, ArrowRight: 1 - currentIndex, Home: 0, End: 1 }[event.key];
    if (nextIndex === undefined) return;
    event.preventDefault();
    const next = TABS[nextIndex].id;
    setTab(next);
    document.getElementById(`pricing-tab-${next}`)?.focus();
  }

  function updateSourcing(key: keyof typeof SOURCING_DEFAULTS, value: string) {
    setSourcing((current) => ({ ...current, [key]: value }));
    setSaveMessage(null);
  }

  function selectCodProduct(id: string) {
    setCodId(id);
    const match = products.find((item) => item.id === id);
    if (match) setCod((current) => ({ ...current, price: match.price, cogs: match.cost }));
  }

  async function saveCost() {
    if (!canSave || !product || !canStoreEstimate || saving) return;
    const id = product.id;
    setSaving(true);
    setSaveMessage(null);
    try {
      const response = await adminFetch("/api/products", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, costPrice: storedCost }),
      });
      const data = await response.json();
      const saved = data.products?.find((item: { id: string }) => item.id === id);
      if (!response.ok || !saved) throw new Error(data.error || "Impossible d’enregistrer le COGS.");
      setProducts((current) => current.map((item) => item.id === id ? { ...item, cost: saved.costPrice } : item));
      if (codId === id) {
        setCod((current) => nonNegative(current.cogs) === product.cost
          ? { ...current, cogs: saved.costPrice }
          : current);
      }
      setSaveMessage({ text: `COGS enregistré pour ${product.title} · ${mad(saved.costPrice)}` });
    } catch (error) {
      setSaveMessage({ text: error instanceof Error ? error.message : "Échec de l’enregistrement.", error: true });
    } finally {
      setSaving(false);
    }
  }

  return <div data-cod-finance className="space-y-4 md:space-y-6">
    <header className="space-y-2">
      <Link href={ADMIN_FINANCE_PATH} className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft size={15} aria-hidden="true" /> Trésorerie & Revenus COD
      </Link>
      <h1>Pricing & Simulateur COD</h1>
      <p className="text-sm text-muted-foreground">Coût d’importation et rentabilité au Maroc pour les produits TefLook sans écran, 3–14 ans.</p>
    </header>

    <div role="tablist" aria-label="Outils de pricing" className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-muted p-1 sm:w-fit">
      {TABS.map(({ id, icon: Icon, label }) => (
        <button type="button" role="tab" aria-selected={tab === id} aria-controls={`pricing-panel-${id}`}
          key={id} id={`pricing-tab-${id}`} tabIndex={tab === id ? 0 : -1} onKeyDown={onTabKey}
          onClick={() => setTab(id)} className={cn(
            "flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-lg px-2 py-2 text-center text-xs font-semibold focus-visible:outline-2 focus-visible:outline-ring sm:px-4 sm:text-sm",
            tab === id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}>
          <Icon size={16} className="shrink-0" aria-hidden="true" /> {label}
        </button>
      ))}
    </div>

    {catalogError && <p role="status" className="text-sm text-muted-foreground">{catalogError}</p>}
    <div hidden={tab !== "sourcing"} role="tabpanel" id="pricing-panel-sourcing" aria-labelledby="pricing-tab-sourcing">
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2 lg:gap-6">
        <section className={cn(panel, "space-y-4")}>
          <SectionTitle icon={Package}>Sourcing & Landed Cost</SectionTitle>
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <ProductSelect products={products} selected={sourcingId} custom="Estimation sans produit"
              onChange={(id) => { setSourcingId(id); setSaveMessage(null); }} />
            {product && <p className="text-xs text-muted-foreground">COGS actuel · {product.cost > 0 ? mad(product.cost) : "À renseigner"}</p>}
            <div className={fieldGrid}>
              {DIMENSIONS.map(([key, label]) => (
                <NumericField key={key} label={label} value={sourcing[key]} onChange={(value) => updateSourcing(key, value)} />
              ))}
              <label className="block min-w-0 text-xs font-medium text-muted-foreground">
                Devise fournisseur
                <select className={inputStyle} value={currency} onChange={(event) => {
                  setCurrency(event.target.value === "USD" ? "USD" : "MAD");
                  setSaveMessage(null);
                }}>
                  <option>MAD</option><option>USD</option>
                </select>
              </label>
              <NumericField label={`Prix fournisseur (${currency})`} value={sourcing.supplier} onChange={(value) => updateSourcing("supplier", value)} />
              {currency === "USD" && <NumericField label="Taux (1 USD en MAD)" step="0.0001" value={sourcing.exchange} onChange={(value) => updateSourcing("exchange", value)} />}
              <NumericField label="Shipping / kg (MAD)" value={sourcing.shipping} onChange={(value) => updateSourcing("shipping", value)} />
              <NumericField label="Taxe / Douane (%)" value={sourcing.duty} onChange={(value) => updateSourcing("duty", value)} />
              <NumericField label="Packaging & Fiche Pilier TefLook (MAD)" value={sourcing.packing} onChange={(value) => updateSourcing("packing", value)} />
            </div>
          </fieldset>
        </section>

        <section className={cn(panel, "space-y-4")}>
          <SectionTitle icon={Truck}>Coût de revient</SectionTitle>
          <Metrics rows={[
            { label: "Poids volumique (L × l × H ÷ 5 000)", value: `${amount(estimate.volumetric)} kg` },
            { label: "Poids facturé", value: `${amount(estimate.billable)} kg` },
            { label: "Prix fournisseur / unité", value: mad(isEstimateReady ? estimate.supplier : null) },
            { label: "Shipping / unité", value: mad(estimate.shipping) },
            { label: "Taxe / unité", value: mad(isEstimateReady ? estimate.duty : null) },
            { label: "Packaging / unité", value: mad(nonNegative(sourcing.packing)) },
          ]} />
          <dl>
            <MetricCard label="Coût de revient total / unité" value={mad(isEstimateReady ? estimate.total : null)}>
              {isEstimateReady
                ? `Fourchette au demi-dirham · ${amount(estimate.low)} à ${mad(estimate.high)}`
                : "Renseignez le taux USD → MAD."}
            </MetricCard>
          </dl>
          <p className="text-xs text-muted-foreground">La taxe estimée s’applique au prix fournisseur converti et au transport. Le COGS est enregistré au centime.</p>
          {canSave && <button className={primaryButton} type="button" disabled={!product || !canStoreEstimate || saving}
            onClick={() => void saveCost()}>
            <Save size={16} className="shrink-0" aria-hidden="true" />
            {saving ? "Enregistrement…" : "Enregistrer ce COGS sur le produit"}
          </button>}
          {saveMessage && <p role={saveMessage.error ? "alert" : "status"} className={cn("text-sm", saveMessage.error && "text-destructive")}>{saveMessage.text}</p>}
        </section>
      </div>
    </div>

    <div hidden={tab !== "cod"} role="tabpanel" id="pricing-panel-cod" aria-labelledby="pricing-tab-cod">
      <div className="space-y-4 md:space-y-6">
        <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2 lg:gap-6">
          <section className={cn(panel, "space-y-4")}>
            <SectionTitle icon={Calculator}>Paramètres de simulation</SectionTitle>
            <ProductSelect products={products} selected={codId} custom="Saisie personnalisée" onChange={selectCodProduct} />
            {codProduct?.cost === 0 && <p className="text-xs text-muted-foreground">COGS catalogue à renseigner. Saisissez le coût produit avant de lire la marge.</p>}
            <div className={fieldGrid}>
              {COD_FIELDS.map(({ key, label, max, step }) => (
                <NumericField key={key} label={label} value={cod[key]} max={max} step={step}
                  onChange={(value) => setCod((current) => ({ ...current, [key]: value }))} />
              ))}
            </div>
            <p className="text-xs text-muted-foreground">WhatsApp TefLook en 1 clic · 0 MAD par lead. Publicité et confirmation par lead, packaging par colis expédié.</p>
          </section>

          <section className={cn(panel, "space-y-3")}>
            <SectionTitle icon={Package}>Par colis livré</SectionTitle>
            <Metrics rows={[
              { label: "Coût produit", value: mad(result.unitProduct) },
              { label: "Livraison + retours amortis", value: mad(result.unitCourier) },
              { label: "Pubs par colis livré", value: mad(result.unitAds) },
              { label: "Confirmation / colis livré", value: mad(result.unitConfirmation) },
              { label: "Packaging / colis livré", value: mad(result.unitPackaging) },
              { label: "Total charges / colis", value: mad(result.unitCharges), emphasis: true },
            ]} />
            <dl className={fieldGrid}>
              <MetricCard label="Profit net / colis livré" value={mad(result.unitNet)} />
              <MetricCard label="Marge nette (PM)" value={percent(result.margin)} />
            </dl>
            {result.delivered === 0 && <p className="text-xs text-muted-foreground">Les coûts unitaires nécessitent au moins un colis livré dans la projection.</p>}
          </section>
        </div>

        <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2 lg:gap-6">
          <section className={cn(panel, "space-y-3")}>
            <SectionTitle icon={Truck}>Lot total (simulation)</SectionTitle>
            <Metrics rows={[
              { label: "Confirmées", value: amount(result.confirmed) },
              { label: "Livrées", value: amount(result.delivered) },
              { label: "Retours", value: amount(result.returned) },
              { label: "CA encaissé total", value: mad(result.revenue) },
              { label: "Total charges", value: mad(result.charges) },
              { label: "Profit net total", value: mad(result.net), emphasis: true },
              { label: "ROI", value: percent(result.roi), emphasis: true },
            ]} />
            <p className="text-xs text-muted-foreground">Les volumes sont des valeurs attendues et peuvent être fractionnaires. ROI = profit net ÷ charges.</p>
          </section>

          <section className={cn(panel, "space-y-3")}>
            <SectionTitle icon={Target}>Seuils de rentabilité</SectionTitle>
            <Metrics rows={[
              { label: "Max CPL rentable", value: result.maxCpl >= 0 ? mad(result.maxCpl) : "Non atteignable" },
              { label: "Taux de livraison minimum", value: result.minimumDelivery !== null && result.minimumDelivery <= 100
                ? percent(result.minimumDelivery)
                : "Non atteignable" },
            ]} />
            <div className="space-y-2 rounded-xl border border-border bg-muted/40 p-3">
              <h3 className="text-sm font-semibold">Conseil Pricing TefLook</h3>
              {result.suggestedPrice === null
                ? <p className="text-sm text-muted-foreground">Une projection de livraisons est nécessaire pour calculer un prix cible.</p>
                : <>
                  <p className="text-sm text-muted-foreground">
                    Pour viser au moins 30 % de marge nette, le prix calculé est de {mad(result.targetPrice)}. Palier conseillé <strong className="text-foreground">{mad(result.suggestedPrice)}</strong>.
                  </p>
                  <button type="button" className={secondaryButton}
                    onClick={() => setCod((current) => ({ ...current, price: result.suggestedPrice ?? current.price }))}>
                    Utiliser {mad(result.suggestedPrice)}
                  </button>
                </>}
            </div>
          </section>
        </div>
      </div>
    </div>
  </div>;
}
