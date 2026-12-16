"use client";

import { useEffect, useState } from "react";
import { Bot, ChartNoAxesCombined, Database, Filter, ListTree, MapPin, Search, Sparkles } from "lucide-react";
import { exportPayloadToJson } from "@/lib/data-transfer";
import { Action } from "./market-fields";
import { CitiesStep, FilterStep } from "./market-cities";
import { MonthlyStep, TrendsStep } from "./market-keywords";
import { SemrushStep } from "./market-semrush";
import { activeTrends, countries, scopeKey, type MarketScope, type Trend } from "./market-model";
import { marketEndpoint, marketRequest, useMarketWorkspace } from "./use-market-workspace";
import "./market.css";

const steps = [
  ["trends", "Google Trends Keyword", ChartNoAxesCombined],
  ["monthly", "Keyword 1m", ListTree],
  ["cities", "Cities Google Trends Keyword", MapPin],
  ["filter", "FILTRE", Filter],
  ["semrush", "Semrush", Search],
] as const;
type Step = typeof steps[number][0];
type Preferences = { scope: MarketScope; userId: string; canEdit: boolean };

export function MarketResearch() {
  const [prefs, setPrefs] = useState<Preferences>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [switching, setSwitching] = useState(false);
  const [step, setStep] = useState<Step>("trends");
  useEffect(() => {
    let active = true;
    marketRequest<Preferences>(marketEndpoint)
      .then((data) => { if (active) setPrefs(data); })
      .catch((failure: Error) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [attempt]);

  async function select(scope: MarketScope) {
    setSwitching(true);
    setError("");
    try {
      const result = await marketRequest<Pick<Preferences, "scope">>(marketEndpoint, "PUT", { action: "preferences", scope });
      setPrefs((current) => current && { ...current, scope: result.scope });
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSwitching(false);
    }
  }

  return <div className="market-research">
    {error && <div role="alert" className="market-alert">{error} {!prefs && <Action onClick={() => {
      setError(""); setAttempt((value) => value + 1);
    }}>Réessayer</Action>}</div>}
    {!prefs && !error && <p role="status">Chargement des réglages…</p>}
    {prefs && <Workspace key={scopeKey(prefs.scope)} prefs={prefs} select={select} switching={switching} step={step} setStep={setStep} />}
  </div>;
}

function Workspace({ prefs, select, switching, step, setStep }: {
  prefs: Preferences; select: (scope: MarketScope) => void; switching: boolean; step: Step; setStep: (step: Step) => void;
}) {
  const { scope, userId, canEdit } = prefs;
  const workspace = useMarketWorkspace(scope, userId, canEdit);
  const [notice, notify] = useState("");
  const [assistantBusy, setAssistantBusy] = useState(false);
  const locked = switching || Boolean(workspace.draft) || assistantBusy;

  async function runAssistant(task: () => Promise<void>) {
    setAssistantBusy(true);
    notify("");
    try {
      await task();
    } catch (failure) {
      notify((failure as Error).message);
    } finally {
      setAssistantBusy(false);
    }
  }

  function requestAssistant<T>(body: object) {
    return marketRequest<T>(`${marketEndpoint}/assistant`, "POST", { ...body, scope });
  }

  const shared = workspace.market && { market: workspace.market, scope, update: workspace.update, notify };
  const ai = { runAssistant, requestAssistant, assistantBusy };
  const candidates = workspace.market ? activeTrends(workspace.market) : [];

  function filterKeywords() {
    void runAssistant(async () => {
      const results = new Map<string, { keyword: string; verdict: NonNullable<Trend["verdict"]> }>();
      for (let start = 0; start < candidates.length; start += 40) {
        const batch = candidates.slice(start, start + 40);
        const data = await requestAssistant<{ verdicts: NonNullable<Trend["verdict"]>[] }>({
          action: "filter", keywords: batch.map((row) => row.keyword),
        });
        batch.forEach((row, index) => results.set(row.id, { keyword: row.keyword, verdict: data.verdicts[index] ?? "doubtful" }));
      }
      workspace.update((current) => ({ ...current, trends: current.trends.map((row) => {
        const match = results.get(row.id);
        return match?.keyword === row.keyword ? { ...row, verdict: match.verdict } : row;
      }) }));
      notify(`${[...results.values()].filter((row) => row.verdict === "off-topic").length} hors sujet écarté(s). Correspondances fortes et pistes incertaines conservées.`);
    });
  }

  return <>
    <div className="market-panel">
      <div className="market-heading">
        <h2>Market Research · Phase 1</h2>
        <p className="market-save" role="status"><Database size={15} aria-hidden /> {
          switching ? "Changement de sélection…" : workspace.conflict ? "Conflit de sauvegarde" :
            workspace.failure ? "Sauvegarde indisponible" : workspace.draft ? "Enregistrement…" :
              workspace.market ? "Synchronisé avec Supabase" : "Chargement…"
        }</p>
      </div>
      <div className="market-controls">
        <label className="market-field">
          <span>Track</span>
          <select disabled={locked} value={scope.track} onChange={(event) => select({ ...scope, track: event.target.value as MarketScope["track"] })}>
            <option value="24h">Track 24h (Dernières 24h)</option>
            <option value="7j">Track 7j (7 derniers jours)</option>
          </select>
        </label>
        <label className="market-field">
          <span>Country</span>
          <select disabled={locked} value={scope.country} onChange={(event) => select({ ...scope, country: event.target.value })}>
            {countries.map(([code, name]) => <option key={code} value={code}>{name} ({code})</option>)}
          </select>
        </label>
        <label className="market-field">
          <span>Topic Mode</span>
          <select disabled={locked} value={scope.topic} onChange={(event) => select({ ...scope, topic: event.target.value as MarketScope["topic"] })}>
            <option value="teflook">TefLook</option>
            <option value="mixed">Mix E-commerce</option>
          </select>
        </label>
      </div>
      <Action disabled={!canEdit || switching || assistantBusy || Boolean(workspace.conflict) || !candidates.length} onClick={filterKeywords}>
        <Bot size={15} aria-hidden /> Préfiltrer les mots-clés Trends avec Gemini
      </Action>
      {!canEdit && <p className="market-muted">Accès en lecture seule.</p>}
    </div>
    {workspace.failure && <div className="market-alert" role="alert">
      {workspace.failure} <Action onClick={workspace.retry}>Réessayer</Action>
    </div>}
    {workspace.storageFailure && <p className="market-alert" role="alert">Le brouillon local est indisponible. Attendez la confirmation Supabase avant de quitter.</p>}
    {workspace.conflict && <div className="market-alert" role="alert">
      Une autre session a enregistré cette recherche. Téléchargez votre brouillon avant de reprendre la version Supabase.
      <div className="market-actions">
        <Action onClick={() => exportPayloadToJson(`hunter-${scopeKey(scope).replaceAll(":", "-")}-brouillon.json`, workspace.draft?.market)}>Télécharger mon brouillon</Action>
        <Action onClick={() => {
          if (window.confirm("Remplacer le brouillon local par la version enregistrée dans Supabase ?")) workspace.useServerVersion();
        }}>Reprendre la version Supabase</Action>
      </div>
    </div>}
    <nav aria-label="Étapes Market Research" className="market-nav">
      {steps.map(([key, label, Icon], index) =>
        <Action key={key} aria-pressed={key === step} onClick={() => { setStep(key); notify(""); }}><Icon size={16} aria-hidden /> {index + 1}. {label}</Action>
      )}
    </nav>
    {(assistantBusy || notice) && <p className="market-notice" role="status"><Sparkles size={16} aria-hidden /> {assistantBusy ? "Recherche IA en cours…" : notice}</p>}
    {shared && <fieldset className="market-stage" disabled={!canEdit || Boolean(workspace.conflict) || switching}>
      {step === "trends" && <TrendsStep {...shared} {...ai} />}
      {step === "monthly" && <MonthlyStep {...shared} />}
      {step === "cities" && <CitiesStep {...shared} />}
      {step === "filter" && <FilterStep {...shared} />}
      {step === "semrush" && <SemrushStep {...shared} {...ai} />}
    </fieldset>}
  </>;
}
