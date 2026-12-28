"use client";

import { useEffect, useRef, useState } from "react";
import { AudioLines, Bot, ChartNoAxesCombined, Database, Filter, Library, ListTree, MapPin, Search, ShoppingBag, Sparkles } from "lucide-react";
import { exportPayloadToJson } from "@/lib/data-transfer";
import { useLanguageStore } from "@/lib/teflook-language";
import { Action } from "./market-fields";
import { MarketLibrary, type OpenResearch } from "./MarketLibrary";
import { CitiesStep, FilterStep } from "./market-cities";
import { MonthlyStep, TrendsStep } from "./market-keywords";
import { SemrushStep } from "./market-semrush";
import { MarketAdsStep } from "./market-ads";
import { MarketResearchDetails } from "./market-research-details";
import { ExtensionCompetitors, ExtensionSettings } from "./market-extension";
import { adDiscoveryTimeoutMs } from "./market-ad-model";
import type { AdTargetScope } from "./market-ad-targets";
import { activeTrends, countries, keyOf, parseKeywordImport, researchSectionKeys, scopeKey, type AutoTrendsResult, type MarketScope, type Snapshot } from "./market-model";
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
const arabicSteps = ["كلمات Google Trends", "كلمات الشهر", "كلمات Google Trends حسب المدينة", "التصفية",
  "Semrush", "أفضل إعلانات TikTok", "مكتبة Facebook", "المنتجات المنافسة", "تفاصيل البحث"];

export function MarketResearch() {
  const ar = useLanguageStore((state) => state.locale) === "ar";
  const [view, setView] = useState<OpenResearch | "legacy">();
  const [step, setStep] = useState<Step>("trends");
  const back = () => setView(undefined);
  return <div className="market-research" lang={ar ? "ar" : "fr"} dir={ar ? "rtl" : "ltr"}>
    <div hidden={Boolean(view)}>
      <MarketLibrary ar={ar} visible={!view} onOpen={(research) => { setStep("trends"); setView(research); }}
        onLegacy={() => setView("legacy")} />
    </div>
    {view === "legacy" ? <LegacyWorkspace ar={ar} back={back} /> : view && <Workspace
      key={view.session.id} prefs={{ scope: view.session, userId: view.userId, canEdit: view.canEdit && !view.session.archived_at }}
      named={view} step={step} setStep={setStep} ar={ar} back={back} />}
  </div>;
}

function LegacyWorkspace({ ar, back }: { ar: boolean; back: () => void }) {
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

  return <>
    {!prefs && <Action onClick={back}>{ar ? "العودة إلى المكتبة" : "Retour à la bibliothèque"}</Action>}
    {error && <div role="alert" className="market-alert">{error} {!prefs && <Action onClick={() => {
      setError(""); setAttempt((value) => value + 1);
    }}>Réessayer</Action>}</div>}
    {!prefs && !error && <p role="status">Chargement des réglages…</p>}
    {prefs && <Workspace key={scopeKey(prefs.scope)} prefs={prefs} select={select} switching={switching} step={step} setStep={setStep} ar={ar} back={back} />}
  </>;
}

function Workspace({ prefs, select, switching = false, step, setStep, named, ar, back }: {
  prefs: Preferences; select?: (scope: MarketScope) => void; switching?: boolean; step: Step; setStep: (step: Step) => void;
  named?: OpenResearch; ar: boolean; back: () => void;
}) {
  const { userId, canEdit } = prefs;
  const { track, country, topic } = prefs.scope;
  const scope: MarketScope = { track, country, topic };
  const workspace = useMarketWorkspace(scope, userId, canEdit, named?.session.id, named?.local);
  const t = (fr: string, arabic: string) => ar ? arabic : fr;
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
      notify([complete ? t("Recherche complète enregistrée.", "تم حفظ البحث الكامل.")
        : t("Étape enregistrée.", "تم حفظ المرحلة."), ...warnings].join(" "));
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

  function importCompetitors() {
    const market = workspace.market;
    if (!market) return;
    runJob(async (signal) => {
      const { market: captured } = await marketRequest<Snapshot>(
        `${marketEndpoint}?${new URLSearchParams(scope)}`, "GET", undefined, signal);
      const incoming = captured.competitors ?? [];
      if (!incoming.length) {
        notify(t("Aucun produit capturé pour cette sélection.", "لا توجد منتجات ملتقطة لهذه الإعدادات."));
        return;
      }
      const competitors = new Map((market.competitors ?? []).map((item) => [item.websiteUrl, item]));
      for (const item of incoming) competitors.set(item.websiteUrl, item);
      signal.throwIfAborted();
      await workspace.saveCheckpoint({ ...market, competitors: [...competitors.values()] });
      notify(t("Captures Chrome importées dans cette recherche.", "تم استيراد لقطات Chrome إلى هذا البحث."));
    });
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
      <Action disabled={switching || refreshing || assistantBusy || workspace.saving
        || Boolean(workspace.draft && (workspace.storageFailure || (!workspace.failure && !workspace.conflict)))}
        onClick={back}>{t("Retour à la bibliothèque", "العودة إلى المكتبة")}</Action>
      <div className="market-heading">
        <h2>{named ? <bdi>{named.session.name}</bdi> : t("Market Research · Phase 1", "أبحاث السوق · المرحلة الأولى")}</h2>
        <p className="market-save" role="status"><Database size={15} aria-hidden /> {
          switching ? t("Changement de sélection…", "جارٍ تغيير الإعدادات…") :
            refreshing ? t("Actualisation…", "جارٍ التحديث…") :
            workspace.conflict ? t("Conflit de sauvegarde", "تعارض في الحفظ") :
            workspace.failure ? t("Sauvegarde indisponible", "الحفظ غير متاح") :
            workspace.draft ? t("Enregistrement…", "جارٍ الحفظ…") :
            !workspace.market ? t("Chargement…", "جارٍ التحميل…") :
            named?.local ? t("Enregistré sur cet appareil", "محفوظ على هذا الجهاز") :
            t("Synchronisé avec Supabase", "تمت المزامنة مع Supabase")
        }</p>
      </div>
      <div className="market-controls">
        <label className="market-field">
          <span>{t("Track", "المسار")}</span>
          <select disabled={locked || !select} value={track} onChange={(event) => select?.({ ...scope, track: event.target.value as MarketScope["track"] })}>
            <option value="24h">{t("Dernières 24 heures", "آخر 24 ساعة")}</option>
            <option value="7j">{t("7 derniers jours", "آخر 7 أيام")}</option>
          </select>
        </label>
        <label className="market-field">
          <span>{t("Pays", "البلد")}</span>
          <select disabled={locked || !select} value={country} onChange={(event) => select?.({ ...scope, country: event.target.value })}>
            {!countries.some(([code]) => code === country) && <option value={country}>{country}</option>}
            {countries.map(([code, name]) => <option key={code} value={code}>{ar ? new Intl.DisplayNames(["ar"], { type: "region" }).of(code) : name} ({code})</option>)}
          </select>
        </label>
        <label className="market-field">
          <span>{t("Mode thématique", "وضع الموضوع")}</span>
          <select disabled={locked || !select} value={topic} onChange={(event) => select?.({ ...scope, topic: event.target.value as MarketScope["topic"] })}>
            <option value="teflook">TefLook</option>
            <option value="mixed">{t("Mix e-commerce", "تجارة إلكترونية متنوعة")}</option>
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
        }}>{t("Actualiser les données Hunter", "تحديث بيانات Hunter")}</Action>
        <Action className="market-action-primary" disabled={!canStart || !candidates.length} onClick={() => research(steps.map(([key]) => key))}>
          <Sparkles size={15} aria-hidden /> {t("Lancer la recherche complète (étapes 1 à 7)", "تشغيل البحث الكامل (المراحل 1 إلى 7)")}
        </Action>
        <Action disabled={!canStart || !candidates.length} onClick={filterKeywords}>
          <Bot size={15} aria-hidden /> {t("Préfiltrer les mots-clés Trends avec Gemini", "تصفية كلمات Trends مبدئيًا باستخدام Gemini")}
        </Action>
      </div>
      {canEdit && <label className="market-field">
        <span>{t("Détails à ajouter après les étapes 1 à 7 (JSON facultatif)", "تفاصيل تُضاف بعد المراحل 1 إلى 7 (ملف JSON اختياري)")}</span>
        <input ref={detailsInput} type="file" accept=".json,application/json" disabled={locked}
          onChange={(event) => setDetailsFile(event.target.files?.[0])} />
      </label>}
      {!canEdit && <p className="market-muted">{named?.session.archived_at
        ? t("Recherche archivée. Restaurez-la dans la bibliothèque pour la modifier.", "البحث مؤرشف. استعده من المكتبة لتعديله.")
        : t("Accès en lecture seule.", "الوصول للقراءة فقط.")}</p>}
    </div>
    {workspace.failure && <div className="market-alert" role="alert">
      {workspace.failure} <Action onClick={workspace.retry}>{t("Réessayer", "إعادة المحاولة")}</Action>
    </div>}
    {workspace.storageFailure && <p className="market-alert" role="alert">{t(
      "Le brouillon local est indisponible. Attendez la confirmation de sauvegarde avant de quitter.",
      "المسودة المحلية غير متاحة. انتظر تأكيد الحفظ قبل المغادرة.")}</p>}
    {workspace.conflict && <div className="market-alert" role="alert">
      {t("Un autre onglet ou utilisateur a enregistré cette recherche. Téléchargez votre brouillon avant de reprendre la version enregistrée.",
        "حُفظ البحث من تبويب أو مستخدم آخر. نزّل مسودتك قبل استعادة النسخة المحفوظة.")}
      <div className="market-actions">
        <Action onClick={() => exportPayloadToJson(`hunter-${scopeKey(scope).replaceAll(":", "-")}-brouillon.json`,
          workspace.draft?.research_details ? { research_details: workspace.draft.research_details } : workspace.draft?.market)}>{t("Télécharger mon brouillon", "تنزيل مسودتي")}</Action>
        <Action onClick={() => {
          if (window.confirm(t("Remplacer le brouillon local par la version enregistrée ?", "استبدال المسودة المحلية بالنسخة المحفوظة؟"))) workspace.useServerVersion();
        }}>{t("Reprendre la version enregistrée", "استعادة النسخة المحفوظة")}</Action>
      </div>
    </div>}
    <nav aria-label={t("Étapes Market Research", "مراحل أبحاث السوق")} className="market-nav">
      {navigation.map(([key, label, Icon], index) =>
        <Action key={key} aria-pressed={key === step} onClick={() => { setStep(key); notify(""); }}><Icon size={16} aria-hidden /> {index + 1}. {ar ? arabicSteps[index] : label}</Action>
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
      {step === "competitors" && <>
        {named && canEdit && <Action disabled={!canStart} onClick={importCompetitors}>
          {t("Importer les captures Chrome de cette sélection", "استيراد لقطات Chrome لهذه الإعدادات")}
        </Action>}
        <ExtensionCompetitors competitors={shared.market.competitors ?? []} />
      </>}
    </fieldset>)}
  </>;
}
