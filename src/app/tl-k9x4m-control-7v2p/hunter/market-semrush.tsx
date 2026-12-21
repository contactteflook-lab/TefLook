"use client";

import { useEffect, useRef, useState } from "react";
import { ClipboardPaste, Sparkles, X } from "lucide-react";
import { Action, Editor, Outbound, ReadList, StepHeading, useMarketPage, type AutoFillProps, type MarketNotice, type UpdateMarket } from "./market-fields";
import { MarketTable, noMarketMatches, useMarketSearch, type MarketColumn } from "./market-grid";
import { filterRows, keyOf, lines, semrushLabels, upsertKeyword, type Market, type MarketScope, type Metrics } from "./market-model";
import type { AssistantResult, RunAssistant } from "./market-keywords";
import type { RequestAssistant } from "./market-pipeline";
import { parseSemrushPaste } from "./semrush-paste";

const columns = Object.entries(semrushLabels) as [keyof Metrics, string][];

function SemrushPaste({ keyword, onClose, onApply }: { keyword: string; onClose: () => void; onApply: (metrics: Metrics) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const parsed = parseSemrushPaste(text);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return <dialog ref={dialog} onCancel={onClose} aria-labelledby="semrush-paste-heading" className="market-dialog">
    <div className="market-flow">
      <div className="market-heading">
        <h2 id="semrush-paste-heading">Coller depuis Semrush</h2>
        <Action aria-label="Fermer" onClick={onClose}><X size={17} /></Action>
      </div>
      <p>{keyword}</p>
      <Editor label="Texte copié depuis Keyword Overview" value={text} onChange={setText} />
      {text.trim() && <div className="market-flow" aria-live="polite">
        {columns.filter(([key]) => parsed[key]).map(([key, label]) =>
          <div key={key}><p className="market-caption">{label}</p><ReadList items={lines(parsed[key] ?? "")} /></div>)}
        {!Object.keys(parsed).length && <p className="market-muted">Aucun champ reconnu. Incluez les intitulés Semrush avec leurs valeurs.</p>}
      </div>}
      <div className="market-actions">
        <Action disabled={!Object.keys(parsed).length} onClick={() => onApply(parsed)}>Appliquer les champs reconnus</Action>
        <Action onClick={onClose}>Annuler</Action>
      </div>
    </div>
  </dialog>;
}

export function SemrushStep({ market, scope, update, notify, runAssistant, requestAssistant, assistantBusy, ...heading }: {
  market: Market; scope: MarketScope; update: UpdateMarket; notify: MarketNotice;
  runAssistant: RunAssistant; requestAssistant: RequestAssistant; assistantBusy: boolean;
} & AutoFillProps) {
  const [pasting, setPasting] = useState<string>();
  const rows = filterRows(market);
  const keywords = new Set(rows.map(({ keyword }) => keyOf(keyword)));
  for (const { keyword } of market.semrush) {
    if (!keywords.has(keyOf(keyword))) rows.push({ keyword, cities: [], questions: [], products: [] });
  }
  const metricsByKeyword = new Map(market.semrush.map((row) => [keyOf(row.keyword), row]));
  const tableRows = rows.map(({ keyword }) => ({ keyword, entry: metricsByKeyword.get(keyOf(keyword)) }));
  const headers: MarketColumn<typeof tableRows[number]>[] = [
    { label: "Keyword Overview", value: (row) => row.keyword },
    { label: "Country", value: () => scope.country },
    { label: "Actions" },
    ...columns.map(([key, label]): MarketColumn<typeof tableRows[number]> => ({ label, value: (row) => row.entry?.metrics[key] })),
    { label: "Estimation qualitative IA / Google", value: ({ entry }) => entry?.estimate ? [entry.estimate.demand, entry.estimate.rationale] : undefined },
    { label: "Variations proposées", value: ({ entry }) => entry?.estimate?.keywords },
    { label: "Questions proposées", value: ({ entry }) => entry?.estimate?.questions },
  ];
  const search = useMarketSearch(headers);
  const visible = tableRows.filter(search.matches);
  const page = useMarketPage(visible);
  function patch(keyword: string, change: (row: Market["semrush"][number]) => Market["semrush"][number]) {
    update((current) => ({
      ...current,
      semrush: upsertKeyword(current.semrush, change(current.semrush.find((row) => keyOf(row.keyword) === keyOf(keyword)) ?? { keyword, metrics: {} })),
    }));
  }
  return <section className="market-panel">
    <StepHeading title={`Semrush - ${scope.track}`} {...heading} />
    {search.controls(page.reset)}
    <MarketTable title="Semrush" columns={headers}
      empty={!rows.length ? "Les mots-clés de FILTRE apparaîtront ici." : !visible.length ? noMarketMatches : undefined}>
      <tbody>{page.rows.map(({ keyword, entry }) => <tr key={keyOf(keyword)}>
        <th scope="row">{keyword}</th>
        <td>{scope.country}</td>
        <td><div className="market-flow">
            <Outbound href={`https://www.semrush.com/analytics/keywordoverview/?q=${encodeURIComponent(keyword)}&db=${scope.country.toLowerCase()}`}>Ouvrir Semrush</Outbound>
            <Action onClick={() => setPasting(keyword)}><ClipboardPaste size={15} /> Coller depuis Semrush</Action>
            <Action disabled={assistantBusy} onClick={() => runAssistant(async () => {
              const result = await requestAssistant<AssistantResult>({ action: "estimate", keyword });
              patch(keyword, (current) => ({ ...current, estimate: {
                demand: result.demand, rationale: result.rationale, keywords: result.keywords, questions: result.questions,
              } }));
              notify(result.notice || "Estimation qualitative ajoutée.");
            })}><Sparkles size={15} /> AI + Google Estimate</Action>
        </div></td>
        {columns.map(([key, label]) => <td key={key}><Editor label={label} value={entry?.metrics[key] ?? ""}
          compact={key !== "keywords" && key !== "questionKeywords"}
          placeholder={key === "variations" ? "84.7K / Total: 162.1K" : key === "questions" ? "3.0K / Total: 1.7K" : undefined}
          onChange={(value) => patch(keyword, (current) => ({ ...current, metrics: { ...current.metrics, [key]: value } }))} /></td>)}
        <td>{entry?.estimate && <><strong>{entry.estimate.demand}</strong><p>{entry.estimate.rationale}</p></>}</td>
        <td>{entry?.estimate && <><span className="market-muted">{entry.estimate.keywords.length}</span><ReadList items={entry.estimate.keywords} /></>}</td>
        <td>{entry?.estimate && <><span className="market-muted">{entry.estimate.questions.length}</span><ReadList items={entry.estimate.questions} /></>}</td>
      </tr>)}</tbody>
    </MarketTable>
    {page.controls}
    {pasting && <SemrushPaste keyword={pasting} onClose={() => setPasting(undefined)} onApply={(metrics) => {
      patch(pasting, (current) => ({ ...current, metrics: { ...current.metrics, ...metrics } }));
      setPasting(undefined);
      notify("Champs Semrush importés.");
    }} />}
  </section>;
}
