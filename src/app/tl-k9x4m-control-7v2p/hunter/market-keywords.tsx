"use client";

import { useState } from "react";
import { Plus, RefreshCw, Sparkles, Upload } from "lucide-react";
import { Action, Editor, Outbound, ReadList, type MarketNotice, type UpdateMarket } from "./market-fields";
import {
  activeTrends, extractedTerms, keyOf, lines, monthlyRows, parseKeywordImport, trackDate,
  trendsLink, unique, upsertKeyword, type AutoTrendsResult, type Market, type MarketScope, type Monthly, type Trend,
} from "./market-model";

export type AssistantResult = {
  keywords: string[]; questions: string[]; demand: "faible" | "moyenne" | "forte" | "indéterminée"; rationale: string; notice: string;
};
export type RunAssistant = (task: () => Promise<void>) => void;
export type RequestAssistant = <T>(body: object) => Promise<T>;
type Props = { market: Market; scope: MarketScope; update: UpdateMarket; notify: MarketNotice };
type AIProps = {
  runAssistant: RunAssistant; requestAssistant: RequestAssistant; assistantBusy: boolean;
};

const verdictLabels = { strong: "Correspondance forte", doubtful: "À explorer", "off-topic": "Hors sujet" };
const mergeLines = (value: string, additions: string[]) => unique([...lines(value), ...additions]).join("\n");

export function TrendsStep({ market, scope, update, notify, runAssistant, requestAssistant, assistantBusy }: Props & AIProps) {
  const [input, setInput] = useState("");
  const [seed, setSeed] = useState("");
  const [showExcluded, setShowExcluded] = useState(false);
  const [editing, setEditing] = useState<string>();
  const [newName, setNewName] = useState("");
  const rows = activeTrends(market);
  const excluded = market.trends.filter((row) => row.verdict === "off-topic");

  function append(keywords: string[], origin?: "ai") {
    const existing = new Set(market.trends.map((row) => keyOf(row.keyword)));
    const additions = unique(keywords).filter((keyword) => keyword.length <= 250 && !existing.has(keyOf(keyword)));
    if (additions.length) {
      update((current) => ({
        ...current,
        trends: [...current.trends, ...additions
          .filter((keyword) => !current.trends.some((row) => keyOf(row.keyword) === keyOf(keyword)))
          .map((keyword): Trend => ({ id: crypto.randomUUID(), keyword, rising: "", questions: "", suggestions: "", origin }))],
      }));
    }
    notify(additions.length ? `${additions.length} mot(s)-clé(s) ajouté(s).` : "Aucun nouveau mot-clé valide.");
  }

  function patch(id: string, transform: (row: Trend) => Trend) {
    update((current) => ({ ...current, trends: current.trends.map((row) => row.id === id ? transform(row) : row) }));
  }

  function expand(row: Trend) {
    runAssistant(async () => {
      const data = await requestAssistant<AssistantResult>({ action: "expand", keyword: row.keyword });
      patch(row.id, (current) => current.keyword === row.keyword ? {
        ...current, suggestions: mergeLines(current.suggestions, data.keywords), questions: mergeLines(current.questions, data.questions),
      } : current);
      notify(data.notice || "Suggestions et questions ajoutées.");
    });
  }

  function scanTrends() {
    runAssistant(async () => {
      const data = await requestAssistant<AutoTrendsResult>({ action: "auto-trends" });
      if (data.kept.length) {
        update((current) => {
          const existing = new Set(current.trends.map((row) => keyOf(row.keyword)));
          const additions = data.kept.filter(({ keyword }) => !existing.has(keyOf(keyword)))
            .map(({ keyword, verdict }): Trend => ({
              id: crypto.randomUUID(), keyword, verdict, origin: "ai", rising: "", questions: "", suggestions: "",
            }));
          return additions.length ? { ...current, trends: [...current.trends, ...additions] } : current;
        });
      }
      notify([`${data.scanned} mot(s)-clé(s) analysé(s), ${data.kept.length} retenu(s) par Gemini.`, data.notice].filter(Boolean).join(" "));
    });
  }

  return (
    <section className="market-panel">
      <div className="market-heading">
        <h2>Google Trends Keyword · {scope.track}</h2>
        <div className="market-actions">
          <Outbound href={`https://trends.google.com/trending?geo=${scope.country}&hours=${scope.track === "24h" ? 24 : 168}`}>Trending now</Outbound>
          <Action className="market-action-primary" disabled={assistantBusy} onClick={scanTrends}>
            <Sparkles size={15} aria-hidden /> Scanner Trends Auto
          </Action>
        </div>
      </div>
      <div className="market-import-grid">
        <div className="market-flow">
          <Editor label={`Keyword (Trends ${scope.track}) · saisie ou CSV`} value={input} onChange={setInput} placeholder="Un mot-clé par ligne, ou un CSV avec en-tête Keyword" />
          <div className="market-actions">
            <Action disabled={!input.trim()} onClick={() => { append(parseKeywordImport(input)); setInput(""); }}><Plus size={15} /> Ajouter</Action>
            <label className="market-action market-upload">
              <Upload size={15} /> Importer CSV
              <input type="file" accept=".csv,text/csv" aria-label="Importer CSV" onChange={async (event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (!file) return;
                try { append(parseKeywordImport(await file.text())); } catch { notify("Impossible de lire ce fichier CSV."); }
              }} />
            </label>
          </div>
        </div>
        <div className="market-flow">
          <Editor compact label="Thème ou mot-clé de départ" value={seed} onChange={setSeed} maxLength={250} />
          <div className="market-actions">
            <Action disabled={assistantBusy || !seed.trim()} onClick={() => runAssistant(async () => {
              const data = await requestAssistant<AssistantResult>({ action: "generate", keyword: seed.trim() });
              append(data.keywords, "ai");
              if (data.notice) notify(data.notice);
            })}><Sparkles size={15} /> Générer des pistes</Action>
          </div>
        </div>
      </div>
      {excluded.length > 0 && <div className="market-flow">
        <Action aria-expanded={showExcluded} onClick={() => setShowExcluded(!showExcluded)}>Hors sujet ({excluded.length})</Action>
        {showExcluded && excluded.map((row) => <div key={row.id} className="market-actions">
          <span>{row.keyword}</span><Action onClick={() => patch(row.id, (item) => ({ ...item, verdict: "doubtful" }))}>Rétablir</Action>
        </div>)}
      </div>}
      {rows.length === 0 && <p className="market-muted">Lancez le scan automatique ou ajoutez des mots-clés à analyser.</p>}
      <div className="market-flow">
        {rows.map((row) => (
          <article className="market-record market-record-trend" key={row.id}>
            <div className="market-flow">
              <div>
                <p className="market-caption">Keyword (Trends {scope.track})</p>
                <h3>{row.keyword}</h3>
                {row.verdict && <p className="market-muted">{verdictLabels[row.verdict]}</p>}
                {row.origin && <p className="market-muted">Piste IA / Google à vérifier</p>}
              </div>
              {editing === row.id
                ? <form className="market-flow" onSubmit={(event) => {
                  event.preventDefault();
                  const keyword = newName.trim();
                  if (!keyword || market.trends.some((item) => item.id !== row.id && keyOf(item.keyword) === keyOf(keyword))) {
                    notify("Saisissez un mot-clé unique.");
                    return;
                  }
                  patch(row.id, (item) => ({ ...item, keyword, verdict: undefined }));
                  setEditing(undefined);
                }}>
                  <Editor compact label="Nouveau mot-clé" value={newName} onChange={setNewName} maxLength={250} />
                  <div className="market-actions"><Action type="submit">Valider</Action><Action onClick={() => setEditing(undefined)}>Annuler</Action></div>
                </form>
                : <Action onClick={() => { setEditing(row.id); setNewName(row.keyword); }}>Renommer</Action>}
              <div className="market-actions">
                <Outbound href={trendsLink(scope.country, row.keyword, "today 1-m")}>Trends · 30 jours</Outbound>
                <Action disabled={assistantBusy} onClick={() => expand(row)}><Sparkles size={15} /> Expand via AI + Autocomplete</Action>
              </div>
            </div>
            <div className="market-flow">
              <Editor label="Keyword After Research (Last 30 days)" value={row.rising} placeholder="mot-clé lié | +120 % (une ligne par mot-clé)" onChange={(rising) => patch(row.id, (item) => ({ ...item, rising }))} />
              {row.suggestions && <details>
                <summary>Suggestions IA + Google</summary>
                <ReadList items={lines(row.suggestions)} />
                <Action onClick={() => patch(row.id, (item) => {
                  const existing = new Set(extractedTerms(item.rising).map(keyOf));
                  return { ...item, rising: mergeLines(item.rising, lines(item.suggestions).filter((term) => !existing.has(keyOf(term)))) };
                })}>Ajouter aux mots-clés de recherche</Action>
              </details>}
            </div>
            <Editor label="Questions" value={row.questions} onChange={(questions) => patch(row.id, (item) => ({ ...item, questions }))} />
          </article>
        ))}
      </div>
    </section>
  );
}

export function MonthlyStep({ market, scope, update, notify }: Props) {
  const [input, setInput] = useState("");
  const rows = monthlyRows(market);
  function patch(row: Monthly, change: Partial<Monthly>) {
    update((current) => ({ ...current, monthly: upsertKeyword(current.monthly, { ...row, ...change }) }));
  }
  return <section className="market-panel">
    <h2>Keyword 1m · {scope.track}</h2>
    <form className="market-actions market-add" onSubmit={(event) => {
      event.preventDefault();
      const keyword = input.trim();
      if (!keyword) return;
      const row = rows.find((item) => keyOf(item.keyword) === keyOf(keyword));
      patch(row ?? { keyword, final: "", questions: "", manual: true }, { manual: true });
      setInput("");
    }}>
      <Editor compact label="Ajouter à Keyword 1m research" value={input} onChange={setInput} maxLength={250} />
      <Action type="submit" disabled={!input.trim()}><Plus size={15} /> Ajouter</Action>
      <Action onClick={() => {
        update((current) => ({ ...current, monthly: monthlyRows(current).reduce(upsertKeyword, current.monthly) }));
        notify(`${rows.length} mot(s)-clé(s) synchronisé(s).`);
      }}><RefreshCw size={15} /> Synchroniser depuis Trends</Action>
    </form>
    {rows.length === 0 && <p className="market-muted">Les mots-clés de « Keyword After Research » apparaîtront ici.</p>}
    {rows.map((row) => <article className="market-record market-record-trend" key={keyOf(row.keyword)}>
      <div className="market-flow">
        <div><p className="market-caption">Keyword 1m research</p><h3>{row.keyword}</h3></div>
        <Outbound href={trendsLink(scope.country, row.keyword, trackDate(scope.track))}>Trends · {scope.track}</Outbound>
      </div>
      <Editor label="FINALY Keyword 1m" value={row.final} onChange={(final) => patch(row, { final })} placeholder="Un mot-clé par ligne" />
      <Editor label="Questions" value={row.questions} onChange={(questions) => patch(row, { questions })} />
    </article>)}
  </section>;
}
