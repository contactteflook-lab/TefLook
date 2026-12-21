"use client";

import { useState } from "react";
import { Plus, RefreshCw, Sparkles, Upload } from "lucide-react";
import { Action, Editor, Outbound, ReadList, StepHeading, useMarketPage, type AutoFillProps, type MarketNotice, type UpdateMarket } from "./market-fields";
import { MarketTable, noMarketMatches, useMarketSearch, type MarketColumn } from "./market-grid";
import {
  activeTrends, extractedTerms, keyOf, lines, monthlyRows, parseKeywordImport, trackDate,
  trendsLink, unique, upsertKeyword, type Market, type MarketScope, type Monthly, type Trend,
} from "./market-model";
import type { RequestAssistant } from "./market-pipeline";

export type AssistantResult = {
  keywords: string[]; questions: string[]; demand: "faible" | "moyenne" | "forte" | "indéterminée"; rationale: string; notice: string;
};
export type RunAssistant = (task: () => Promise<void>) => void;
type Props = { market: Market; scope: MarketScope; update: UpdateMarket; notify: MarketNotice } & AutoFillProps;
type AIProps = {
  runAssistant: RunAssistant; requestAssistant: RequestAssistant; assistantBusy: boolean;
};

const verdictLabels = { strong: "Correspondance forte", doubtful: "À explorer", "off-topic": "Hors sujet" };
const mergeLines = (value: string, additions: string[]) => unique([...lines(value), ...additions]).join("\n");
const monthlyColumns: MarketColumn<Monthly>[] = [
  { label: "Keyword 1m research", value: (row) => row.keyword },
  { label: "FINALY Keyword 1m", value: (row) => row.final },
  { label: "Questions", value: (row) => row.questions },
  { label: "Actions" },
];

export function TrendsStep({
  market, scope, update, notify, runAssistant, requestAssistant, assistantBusy, intake, ...heading
}: Props & AIProps & { intake: (source: "auto-trends" | "deep-trends" | { csv: string | File }) => void }) {
  const [input, setInput] = useState("");
  const [seed, setSeed] = useState("");
  const [showExcluded, setShowExcluded] = useState(false);
  const [editing, setEditing] = useState<string>();
  const [newName, setNewName] = useState("");
  const rows = activeTrends(market);
  const excluded = market.trends.filter((row) => row.verdict === "off-topic");
  const columns: MarketColumn<Trend>[] = [
    { label: `Keyword (Trends ${scope.track})`, value: (row) => row.keyword },
    { label: "Statut et source", value: (row) => [row.verdict ? verdictLabels[row.verdict] : "", row.origin ? "Piste IA / Google à vérifier" : ""] },
    { label: "Search volume", value: (row) => row.intake?.volume },
    { label: "Started", value: (row) => row.intake?.started },
    { label: "Breakdown", value: (row) => row.intake?.breakdown },
    { label: "Keyword After Research (Last 30 days)", value: (row) => row.rising },
    { label: "Suggestions IA + Google", value: (row) => row.suggestions },
    { label: "Questions", value: (row) => row.questions },
    { label: "Actions" },
  ];
  const search = useMarketSearch(columns);
  const visible = rows.filter(search.matches);
  const visibleExcluded = excluded.filter(search.matches);
  const page = useMarketPage(visible);
  const excludedPage = useMarketPage(visibleExcluded);
  const [deep, setDeep] = useState(false);

  function append(keywords: string[], origin?: "ai") {
    const existing = new Set(market.trends.map((row) => keyOf(row.keyword)));
    const additions = unique(keywords).filter((keyword) => keyword.length <= 250 && !existing.has(keyOf(keyword)));
    if (additions.length) {
      update((current) => {
        const keys = new Set(current.trends.map(({ keyword }) => keyOf(keyword)));
        return { ...current, trends: [...current.trends, ...additions
          .filter((keyword) => !keys.has(keyOf(keyword)))
          .map((keyword): Trend => ({ id: crypto.randomUUID(), keyword, rising: "", questions: "", suggestions: "", origin }))] };
      });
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

  return (
    <section className="market-panel">
      <StepHeading title={`Google Trends Keyword · ${scope.track}`} {...heading} />
      <div className="market-actions">
        <Outbound href={`https://trends.google.com/trending?geo=${scope.country}&hours=${scope.track === "24h" ? 24 : 168}`}>Trending now</Outbound>
        <label className="market-actions market-muted"><input type="checkbox" checked={deep} onChange={(event) => setDeep(event.target.checked)} /> Scan profond SerpApi (1 crédit)</label>
        <Action className="market-action-primary" disabled={heading.autoFillDisabled} onClick={() => intake(deep ? "deep-trends" : "auto-trends")}>
          <Sparkles size={15} aria-hidden /> Scanner Trends Auto{deep ? " · SerpApi" : " · 0 crédit SerpApi"}
        </Action>
      </div>
      <div className="market-import-grid">
        <div className="market-flow" onPaste={(event) => {
          if (heading.autoFillDisabled || !(event.target instanceof HTMLTextAreaElement)) return;
          const csv = event.clipboardData.getData("text");
          if (!parseKeywordImport(csv).csv) return;
          event.preventDefault();
          intake({ csv });
        }}>
          <Editor label={`Keyword (Trends ${scope.track}) · saisie ou CSV`} value={input} onChange={setInput}
            maxLength={null} placeholder="Un mot-clé par ligne, ou un export CSV Google Trends" />
          <div className="market-actions">
            <Action disabled={!input.trim() || heading.autoFillDisabled} onClick={() => {
              const parsed = parseKeywordImport(input);
              if (parsed.csv) intake({ csv: input });
              else append(parsed.entries.map(({ keyword }) => keyword));
              setInput("");
            }}><Plus size={15} /> Ajouter</Action>
            <label className="market-action market-upload">
              <Upload size={15} /> Importer CSV
              <input type="file" accept=".csv,text/csv" aria-label="Importer CSV" disabled={heading.autoFillDisabled} onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) intake({ csv: file });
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
      {search.controls(() => { page.reset(); excludedPage.reset(); })}
      <MarketTable title="Google Trends Keyword" columns={columns}
        empty={!rows.length ? "Lancez le scan automatique ou ajoutez des mots-clés à analyser." : !visible.length ? noMarketMatches : undefined}>
        <tbody>{page.rows.map((row) => (
          <tr key={row.id}>
            <th scope="row">{row.keyword}</th>
            <td>
              {row.verdict && <p className="market-muted">{verdictLabels[row.verdict]}</p>}
              {row.origin && <p className="market-muted">Piste IA / Google à vérifier</p>}
            </td>
            <td>{row.intake?.volume}</td>
            <td>{row.intake?.started}</td>
            <td><ReadList items={row.intake?.breakdown ?? []} /></td>
            <td><Editor label="Keyword After Research (Last 30 days)" value={row.rising} placeholder="mot-clé lié | +120 % (une ligne par mot-clé)" onChange={(rising) => patch(row.id, (item) => ({ ...item, rising }))} /></td>
            <td>{row.suggestions && <div className="market-flow">
              <ReadList items={lines(row.suggestions)} />
              <Action onClick={() => patch(row.id, (item) => {
                const existing = new Set(extractedTerms(item.rising).map(keyOf));
                return { ...item, rising: mergeLines(item.rising, lines(item.suggestions).filter((term) => !existing.has(keyOf(term)))) };
              })}>Ajouter aux mots-clés de recherche</Action>
            </div>}</td>
            <td><Editor label="Questions" value={row.questions} onChange={(questions) => patch(row.id, (item) => ({ ...item, questions }))} /></td>
            <td><div className="market-flow">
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
            </div></td>
          </tr>
        ))}</tbody>
      </MarketTable>
      {page.controls}
      {excluded.length > 0 && <div className="market-flow">
        <Action aria-expanded={showExcluded} onClick={() => setShowExcluded(!showExcluded)}>Hors sujet ({excluded.length})</Action>
        {showExcluded && <MarketTable title="Mots-clés hors sujet" columns={[columns[0], { label: "Actions" }]}
          empty={!visibleExcluded.length ? noMarketMatches : undefined}>
          <tbody>{excludedPage.rows.map((row) => <tr key={row.id}>
            <th scope="row">{row.keyword}</th>
            <td><Action onClick={() => patch(row.id, (item) => ({ ...item, verdict: "doubtful" }))}>Rétablir</Action></td>
          </tr>)}</tbody>
        </MarketTable>}
        {showExcluded && excludedPage.controls}
      </div>}
    </section>
  );
}

export function MonthlyStep({ market, scope, update, notify, ...heading }: Props) {
  const [input, setInput] = useState("");
  const rows = monthlyRows(market);
  const search = useMarketSearch(monthlyColumns);
  const visible = rows.filter(search.matches);
  const page = useMarketPage(visible);
  function patch(row: Monthly, change: Partial<Monthly>) {
    update((current) => ({ ...current, monthly: upsertKeyword(current.monthly, { ...row, ...change }) }));
  }
  return <section className="market-panel">
    <StepHeading title={`Keyword 1m · ${scope.track}`} {...heading} />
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
    {search.controls(page.reset)}
    <MarketTable title="Keyword 1m" columns={monthlyColumns}
      empty={!rows.length ? "Les mots-clés de « Keyword After Research » apparaîtront ici." : !visible.length ? noMarketMatches : undefined}>
      <tbody>{page.rows.map((row) => <tr key={keyOf(row.keyword)}>
        <th scope="row">{row.keyword}</th>
        <td><Editor label="FINALY Keyword 1m" value={row.final} onChange={(final) => patch(row, { final })} placeholder="Un mot-clé par ligne" /></td>
        <td><Editor label="Questions" value={row.questions} onChange={(questions) => patch(row, { questions })} /></td>
        <td><Outbound href={trendsLink(scope.country, row.keyword, trackDate(scope.track))}>Trends · {scope.track}</Outbound></td>
      </tr>)}</tbody>
    </MarketTable>
    {page.controls}
  </section>;
}
