"use client";

import { useState } from "react";
import { Calculator, ClipboardCheck } from "lucide-react";
import { computeCodEconomics } from "@/lib/hunter-cod-economics";
import type { HunterFiltrageRow } from "@/lib/hunter-types";
import { RADAR_PILLARS } from "@/lib/market-radar";
import { cn } from "@/lib/utils";

const inputClass = "h-9 w-full rounded-lg border border-border bg-background px-2 text-sm";
const cardClass = "space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5";
const criteria = [
  { id: "age", label: "Adapté à une tranche des 5–15 ans", weight: 25 },
  { id: "screenFree", label: "Activité principale sans écran", weight: 25 },
  ...Object.entries(RADAR_PILLARS).map(([id, pillar]) => ({ id, label: pillar.label, weight: 50 / 6 })),
];

const numberFormat = new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const format = (value: number | null, unit: string) => value === null ? "—" : `${numberFormat.format(value)} ${unit}`;

function FitScore({ ratings, onRate }: { ratings: Record<string, string>; onRate: (id: string, value: string) => void }) {
  const count = Object.values(ratings).filter(Boolean).length;
  const score = Math.round(criteria.reduce((total, criterion) =>
    total + Number(ratings[criterion.id] || 0) / 2 * criterion.weight, 0));
  const requiredFit = [ratings.age, ratings.screenFree];
  const fit = requiredFit.includes("0") ? "Âge ou usage sans écran incompatible"
    : requiredFit.every((rating) => rating === "2") ? "Âge et usage sans écran confirmés"
    : "Âge et usage sans écran à confirmer";

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-bold"><ClipboardCheck size={18} className="text-brand-teal" /> TefLook Fit Evaluator</h3>
        <output aria-live="polite" className="rounded-lg bg-teal-500/10 px-2.5 py-1 text-sm font-bold tabular-nums">
          {count ? score : "—"} / 100
        </output>
      </div>
      <p className="text-xs text-muted-foreground">Évaluez le produit à partir de son usage réel. Âge et sans écran valent 25 points chacun. Les six piliers se partagent 50 points.</p>
      <div className="grid gap-2.5 sm:grid-cols-2">
        {criteria.map(({ id, label }) => (
          <label key={id} className="grid gap-1.5 text-xs font-medium">
            <span>{label}</span>
            <select value={ratings[id] || ""} className={inputClass}
              onChange={(event) => onRate(id, event.target.value)}>
              <option value="">À évaluer</option>
              <option value="0">0 · Aucun</option>
              <option value="1">1 · Partiel</option>
              <option value="2">2 · Confirmé</option>
            </select>
          </label>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{count}/{criteria.length} critères évalués · {fit}</p>
    </>
  );
}

const moneyFields = [
  { name: "landedCost", label: "Coût rendu (DH)" },
  { name: "shipping", label: "Expédition par colis (DH)" },
  { name: "refusalRate", label: "Retours / refus (%)" },
  { name: "cpa", label: "CPA Meta / TikTok (DH)" },
  { name: "sellingPrice", label: "Prix de vente (DH)" },
] as const;

function CodSimulator({ initialCost }: { initialCost?: number }) {
  const [values, setValues] = useState({
    landedCost: initialCost !== undefined && initialCost > 0 ? String(initialCost) : "60",
    shipping: "35",
    refusalRate: "20",
    cpa: "40",
    sellingPrice: "199",
  });
  const inputs = {
    landedCost: Number(values.landedCost),
    shipping: Number(values.shipping),
    refusalRate: Number(values.refusalRate),
    cpa: Number(values.cpa),
    sellingPrice: Number(values.sellingPrice),
  };
  const valid = Object.values(values).every(Boolean)
    && Object.values(inputs).every((value) => Number.isFinite(value) && value >= 0)
    && inputs.refusalRate <= 100;
  const results = valid ? computeCodEconomics(inputs) : null;
  const metrics = [
    { label: "Bénéfice net / commande livrée", value: results?.profitPerDelivery ?? null, unit: "DH" },
    { label: "Marge nette", value: results?.marginPercent ?? null, unit: "%" },
    { label: "CPA maximal / commande expédiée", value: results?.maxCpa ?? null, unit: "DH" },
    { label: "ROAS au seuil de rentabilité", value: results?.breakEvenRoas ?? null, unit: "×" },
  ];

  return (
    <>
      <h3 className="flex items-center gap-2 font-bold"><Calculator size={18} className="shrink-0 text-brand-teal" /> Simulateur COD Maroc</h3>
      <p className="text-xs text-muted-foreground">Les valeurs préremplies sont des exemples, sauf le coût rendu lorsqu’il provient du candidat. Appliquez le CPA à chaque commande expédiée.</p>
      <div className="grid gap-2.5 sm:grid-cols-2">
        {moneyFields.map(({ name, label }) => (
          <label key={name} className="grid gap-1.5 text-xs font-medium">
            <span>{label}</span>
            <input type="number" inputMode="decimal" min="0" max={name === "refusalRate" ? 100 : undefined}
              step="0.01" className={inputClass} value={values[name]}
              onChange={(event) => setValues({ ...values, [name]: event.target.value })} />
          </label>
        ))}
      </div>
      <dl aria-live="polite" className="grid grid-cols-2 gap-2">
        {metrics.map(({ label, value, unit }) => (
          <div key={label} className="rounded-lg border border-border bg-muted/40 p-2.5">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className={cn("mt-1 text-base font-bold tabular-nums", value !== null && value < 0 && "text-rose-700 dark:text-rose-300")}>
              {format(value, unit)}
            </dd>
          </div>
        ))}
      </dl>
      {!valid && <p className="text-xs text-muted-foreground">Renseignez tous les montants avec des valeurs positives ou nulles et un taux de 0 à 100 %.</p>}
      {results && inputs.refusalRate === 100 && <p className="text-xs text-muted-foreground">Aucune commande livrée à 100 % de retours ou refus.</p>}
      {results && inputs.refusalRate < 100 && !results.profitableBeforeAds && <p className="text-xs text-rose-700 dark:text-rose-300">Aucune marge publicitaire disponible avant le CPA.</p>}
      <p className="text-xs text-muted-foreground">L’expédition est facturée sur chaque tentative. Le stock refusé ou retourné est récupérable. Incluez les frais transporteur moyens de retour dans le coût d’expédition. Le ROAS utilise le chiffre d’affaires encaissé.</p>
    </>
  );
}

export function HunterEvaluation({ candidates }: { candidates: HunterFiltrageRow[] }) {
  const [candidateId, setCandidateId] = useState("");
  const candidate = candidates.find(({ id }) => id === candidateId);
  const [ratingsByCandidate, setRatingsByCandidate] = useState<Record<string, Record<string, string>>>({});
  const ratingKey = candidate?.id || "free";

  return (
    <details className="border-b border-border bg-muted/25 px-4 py-3">
      <summary className="cursor-pointer text-sm font-semibold">Évaluer un produit · Fit TefLook et rentabilité COD</summary>
      <div className="mt-4 space-y-3">
        <label className="grid max-w-lg gap-1.5 text-xs font-medium">
          Candidat du Filtrage Système
          <select className={inputClass} value={candidate?.id || ""} onChange={(event) => setCandidateId(event.target.value)}>
            <option value="">Évaluation libre</option>
            {candidates.map(({ id, product_name }) => <option key={id} value={id}>{product_name || "Produit sans nom"}</option>)}
          </select>
        </label>
        {candidate?.benefit_of_product && <p className="text-sm text-muted-foreground" dir="auto">{candidate.benefit_of_product}</p>}
        <div className="grid gap-3 xl:grid-cols-2">
          <section className={cardClass}>
            <FitScore ratings={ratingsByCandidate[ratingKey] ?? {}} onRate={(id, value) =>
              setRatingsByCandidate((previous) => ({
                ...previous, [ratingKey]: { ...previous[ratingKey], [id]: value },
              }))
            } />
          </section>
          <section className={cardClass}><CodSimulator key={candidate?.id} initialCost={candidate?.product_cost_estimation} /></section>
        </div>
      </div>
    </details>
  );
}
