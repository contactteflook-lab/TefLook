"use client";

import { useEffect, useRef, useState } from "react";
import { AudioLines, Bot, ChartNoAxesCombined, Database, Filter, Library, ListTree, MapPin, Search, ShoppingBag, Sparkles } from "lucide-react";
import { exportPayloadToJson } from "@/lib/data-transfer";
import { Action } from "./market-fields";
import { CitiesStep, FilterStep } from "./market-cities";
import { MonthlyStep, TrendsStep } from "./market-keywords";
import { SemrushStep } from "./market-semrush";
import { MarketAdsStep } from "./market-ads";
import { MarketResearchDetails } from "./market-research-details";
import { ExtensionCompetitors, ExtensionSettings } from "./market-extension";
import { adDiscoveryTimeoutMs } from "./market-ad-model";
import type { AdTargetScope } from "./market-ad-targets";
import { activeTrends, countries, keyOf, parseKeywordImport, researchSectionKeys, scopeKey, type AutoTrendsResult, type MarketScope } from "./market-model";
import { mapResearchRows, researchContextKeywords, researchImportFile } from "./market-research-import";
import { classifyKeywords, mergeIntake, requestWithBackoff, runResearchStep, type RequestAssistant, type ResearchStep } from "./market-pipeline";
import { marketEndpoint, marketRequest, useMarketWorkspace } from "./use-market-workspace";
import "./market.css";

const researchSteps = [
  ["trends", "Google Trends Keyword", ChartNoAxesCombined],
  ["monthly", "Keyword 1m", ListTree],
  ["cities", "Cities Google Trends Keyword", MapPin],
  ["filter", "FILTRE", Filter],
  ["semrush", "Semrush", Search],
] as const;
const steps = [...researchSteps, ["tiktok", "TikTok Top Ads", AudioLines], ["facebook", "Facebook Library", Library]] as const;
const navigation = [...steps, ["competitors", "Produits concurrents", ShoppingBag], ["details", "Détails de recherche", ListTree]] as const;
type Step = typeof navigation[number][0];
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
  const [progress, setProgress] = useState("");
  const [retryNotice, setRetryNotice] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [detailsFile, setDetailsFile] = useState<File>();
  const detailsInput = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const job = useRef<AbortController | null>(null);
  const locked = switching || refreshing || Boolean(workspace.draft) || assistantBusy;
  const canStart = Boolean(workspace.market && canEdit && !locked && !workspace.conflict && !workspace.failure);
  const canEditMarket = canEdit && !workspace.conflict && !switching && !refreshing && !assistantBusy && !workspace.draft?.research_details;
  useEffect(() => () => job.current?.abort(), []);

  async function runAssistant(task: (signal: AbortSignal) => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    const controller = new AbortController();
    job.current = controller;
    setAssistantBusy(true);
    notify("");
    try {
      await task(controller.signal);
    } catch (failure) {
      notify(controller.signal.aborted && (failure as Error).name === "AbortError"
        ? "Recherche annulée. Les résultats traités ont été enregistrés."
        : (failure as Error).message);
    } finally {
      job.current = null;
      busy.current = false;
      setAssistantBusy(false);
      setProgress("");
      setCancelling(false);
    }
  }

  async function requestAssistant<T>(body: Parameters<RequestAssistant>[0], signal = job.current?.signal) {
    const endpoint = body.action === "discover-ads" ? "discover-ads" : "assistant";
    const send = (attemptSignal?: AbortSignal) =>
      marketRequest<T>(`${marketEndpoint}/${endpoint}`, "POST", { ...body, scope }, attemptSignal);
    if (body.action === "discover-ads") {
      // Allow time for route authorization and delivery after the sources time out.
      const timeout = AbortSignal.timeout(adDiscoveryTimeoutMs + 2_000);
      const attemptSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
      try {
        const result = await send(attemptSignal);
        attemptSignal.throwIfAborted();
        return result;
      } catch (failure) {
        attemptSignal.throwIfAborted();
        throw failure;
      }
    }
    if (!signal || body.action === "auto-trends" || body.action === "deep-trends") return send(signal);
    try {
      return await requestWithBackoff(send, signal, setRetryNotice);
    } finally {
      setRetryNotice("");
    }
  }

  function runJob(task: (signal: AbortSignal, request: RequestAssistant) => Promise<void>) {
    if (!canStart || busy.current) return;
    void runAssistant(async (signal) => {
      setProgress("Préparation…");
      await task(signal, (body) => requestAssistant(body, signal));
    });
  }

  function research(selected: readonly ResearchStep[], adScope: AdTargetScope = { mode: "top" }) {
    const initial = workspace.market;
    if (!initial) return;
    runJob(async (signal, request) => {
      const complete = selected.length === steps.length;
      let capture;
      if (complete && detailsFile) {
        if (detailsFile.size > 1_000_000) throw new Error("Le fichier de détails dépasse 1 Mo.");
        let raw: unknown;
        try {
          raw = JSON.parse((await detailsFile.text()).replace(/^\uFEFF/, ""));
        } catch {
          throw new Error("Impossible de lire le fichier de détails. Vérifiez le format JSON.");
        }
        const parsed = researchImportFile.safeParse(raw);
        if (!parsed.success) {
          const issue = parsed.error.issues[0];
          throw new Error(`Détails invalides (${issue.path.join(".") || "JSON"}). ${issue.message}`);
        }
        capture = parsed.data;
      }
      let market = initial;
      const warnings = new Set<string>();
      for (const target of selected) {
        const index = steps.findIndex(([key]) => key === target);
        setStep(target);
        market = await runResearchStep(target, market, scope, {
          signal, request, adScope, checkpoint: workspace.saveCheckpoint,
          progress: (done, total) => setProgress(`Étape ${index + 1}/${steps.length} · ${steps[index][1]} · ${done}/${total}`),
          warn: (warning) => warnings.add(warning),
        });
      }
      if (capture) {
        const keywords = capture.keywords ?? researchContextKeywords(market);
        let added = 0;
        for (const section of researchSectionKeys) {
          signal.throwIfAborted();
          const rows = capture.research_details[section];
          if (!rows?.length) continue;
          setProgress(`Import des détails · ${section} · ${added} ligne(s) ajoutée(s)`);
          added += await workspace.importResearchSection(section, mapResearchRows(section, rows, scope, keywords, "manual"));
        }
        warnings.add(`${added} ligne(s) ajoutée(s) aux détails de recherche.`);
        setDetailsFile(undefined);
        if (detailsInput.current) detailsInput.current.value = "";
        setStep("details");
      }
      signal.throwIfAborted();
      notify([complete ? "Recherche complète enregistrée dans Supabase." : "Étape enregistrée dans Supabase.", ...warnings].join(" "));
    });
  }

  const shared = workspace.market && {
    market: workspace.market, scope, update: workspace.update, notify,
    autoFill: () => { if (step !== "competitors" && step !== "details") research([step]); }, autoFillDisabled: !canStart,
  };
  const ai = { runAssistant, requestAssistant, assistantBusy };
  const candidates = workspace.market ? activeTrends(workspace.market) : [];

  function filterKeywords() {
    classify("existing");
  }

  function classify(source: "existing" | "auto-trends" | "deep-trends" | { csv: string | File }) {
    const initial = workspace.market;
    if (!initial) return;
    runJob(async (signal, request) => {
      const { entries, notice } = source === "existing" ? { entries: candidates, notice: "" } :
        typeof source === "string" ? await request<AutoTrendsResult>({ action: source }) :
          { entries: parseKeywordImport(typeof source.csv === "string" ? source.csv : await source.csv.text()).entries, notice: "" };
      let market = initial;
      let saved = initial;
      let kept = 0;
      setProgress(`Préfiltrage Gemini · 0/${entries.length}`);
      async function save() {
        if (saved === market) return;
        saved = market;
        await workspace.saveCheckpoint(market);
      }
      try {
        await classifyKeywords(entries, request, signal, async (batch, verdicts, done) => {
          if (source === "existing") {
            const results = new Map(batch.map(({ keyword }, index) => [keyOf(keyword), verdicts[index]]));
            market = { ...market, trends: market.trends.map((row) => {
              const verdict = results.get(keyOf(row.keyword));
              return verdict ? { ...row, verdict } : row;
            }) };
          } else {
            market = mergeIntake(market, batch, verdicts);
          }
          kept += verdicts.filter((verdict) => verdict !== "off-topic").length;
          setProgress(`Préfiltrage Gemini · ${done}/${entries.length}`);
          if (done % 160 === 0) await save();
        });
      } finally {
        await save();
      }
      signal.throwIfAborted();
      notify([`${entries.length} mot(s)-clé(s) analysé(s), ${kept} retenu(s) par Gemini.`, notice].filter(Boolean).join(" "));
    });
  }

  return <>
    <div className="market-panel">
      <div className="market-heading">
        <h2>Market Research · Phase 1</h2>
        <p className="market-save" role="status"><Database size={15} aria-hidden /> {
          switching ? "Changement de sélection…" : refreshing ? "Actualisation…" : workspace.conflict ? "Conflit de sauvegarde" :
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
      <div className="market-actions">
        {canEdit && <ExtensionSettings scope={scope} />}
        <Action disabled={locked || !workspace.market || Boolean(workspace.conflict)} onClick={() => {
          setRefreshing(true);
          void workspace.refresh()
            .then(() => notify("Données Hunter actualisées."))
            .catch((error: Error) => notify(error.message))
            .finally(() => setRefreshing(false));
        }}>Actualiser les données Hunter</Action>
        <Action className="market-action-primary" disabled={!canStart || !candidates.length} onClick={() => research(steps.map(([key]) => key))}>
          <Sparkles size={15} aria-hidden /> Lancer Recherche Complète (Étapes 1 → 7)
        </Action>
        <Action disabled={!canStart || !candidates.length} onClick={filterKeywords}>
          <Bot size={15} aria-hidden /> Préfiltrer les mots-clés Trends avec Gemini
        </Action>
      </div>
      {canEdit && <label className="market-field">
        <span>Détails à ajouter après les étapes 1 à 7 (JSON facultatif)</span>
        <input ref={detailsInput} type="file" accept=".json,application/json" disabled={locked}
          onChange={(event) => setDetailsFile(event.target.files?.[0])} />
      </label>}
      {!canEdit && <p className="market-muted">Accès en lecture seule.</p>}
    </div>
    {workspace.failure && <div className="market-alert" role="alert">
      {workspace.failure} <Action onClick={workspace.retry}>Réessayer</Action>
    </div>}
    {workspace.storageFailure && <p className="market-alert" role="alert">Le brouillon local est indisponible. Attendez la confirmation Supabase avant de quitter.</p>}
    {workspace.conflict && <div className="market-alert" role="alert">
      Une autre session a enregistré cette recherche. Téléchargez votre brouillon avant de reprendre la version Supabase.
      <div className="market-actions">
        <Action onClick={() => exportPayloadToJson(`hunter-${scopeKey(scope).replaceAll(":", "-")}-brouillon.json`,
          workspace.draft?.research_details ? { research_details: workspace.draft.research_details } : workspace.draft?.market)}>Télécharger mon brouillon</Action>
        <Action onClick={() => {
          if (window.confirm("Remplacer le brouillon local par la version enregistrée dans Supabase ?")) workspace.useServerVersion();
        }}>Reprendre la version Supabase</Action>
      </div>
    </div>}
    <nav aria-label="Étapes Market Research" className="market-nav">
      {navigation.map(([key, label, Icon], index) =>
        <Action key={key} aria-pressed={key === step} onClick={() => { setStep(key); notify(""); }}><Icon size={16} aria-hidden /> {index + 1}. {label}</Action>
      )}
    </nav>
    {(assistantBusy || notice) && <div className="market-actions">
      <p className="market-notice" role="status"><Sparkles size={16} aria-hidden /> {
        cancelling ? "Annulation et sauvegarde…" : assistantBusy ? retryNotice || progress || "Recherche IA en cours…" : notice
      }</p>
      {assistantBusy && <Action disabled={cancelling} onClick={() => { setCancelling(true); job.current?.abort(); }}>Annuler</Action>}
    </div>}
    {shared && (step === "tiktok" || step === "facebook"
      ? <MarketAdsStep key={step} platform={step} {...shared} autoFill={(adScope) => research([step], adScope)}
        canEdit={canEditMarket} />
      : step === "details" ? <MarketResearchDetails details={workspace.researchDetails} revision={workspace.researchRevision}
        canSave={canStart} save={workspace.saveResearchSection} />
      : <fieldset className="market-stage" disabled={!canEditMarket}>
      {step === "trends" && <TrendsStep {...shared} {...ai} intake={classify} />}
      {step === "monthly" && <MonthlyStep {...shared} />}
      {step === "cities" && <CitiesStep {...shared} />}
      {step === "filter" && <FilterStep {...shared} />}
      {step === "semrush" && <SemrushStep {...shared} {...ai} />}
      {step === "competitors" && <ExtensionCompetitors competitors={shared.market.competitors ?? []} />}
    </fieldset>)}
  </>;
}
