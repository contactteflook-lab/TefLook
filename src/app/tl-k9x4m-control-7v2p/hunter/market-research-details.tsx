"use client";

import { useId, useState, type FormEvent } from "react";
import { Download, Plus, Upload } from "lucide-react";
import { webUrl } from "./market-ad-model";
import { Action, useMarketPage } from "./market-fields";
import { keyOf, researchColumns, researchImageUrl, researchObjectiveGroups, researchRowSchemas, researchSectionKeys,
  type ResearchDetails, type ResearchField, type ResearchRow, type ResearchSection, type ResearchSectionKey } from "./market-model";
import { parseResearchCsv, researchCsv } from "./market-research-csv";
import { appendResearchRows, invalidResearchImage } from "./market-research-import";

const titles: Record<ResearchSectionKey, string> = {
  tiktokTopProduct: "TikTok Top Product",
  tiktokKeyword: "TikTok Keyword",
  winCountriesTracking: "Suivi des pays gagnants",
  competitor: "Concurrents",
  finaly: "Finaly",
  systemFiltering: "System Filtering",
};

const legacyLabels: Record<string, string> = {
  CN: "Chine (CN)", JP: "Japon (JP)", KR: "Corée du Sud (KR)", IN: "Inde (IN)",
  duplicationCount: "Nombre de duplications", teflookFit3To14: "Adapté à TefLook (3 à 14 ans)",
  codFit: "Adapté au paiement à la livraison (COD)",
};

type DetailsProps = {
  details?: ResearchDetails | null;
  revision: number;
  canSave: boolean;
  save: (details: ResearchSection, expectedRevision: number) => boolean;
};

export function MarketResearchDetails(props: DetailsProps) {
  const [section, setSection] = useState<ResearchSectionKey>("tiktokTopProduct");
  const id = useId();

  return <section className="market-panel" aria-labelledby={id}>
    <h2 id={id}>Détails de recherche</h2>
    <div className="market-nav" role="group" aria-label="Tableaux de recherche">
      {researchSectionKeys.map((key) => <Action key={key} aria-pressed={section === key}
        onClick={() => setSection(key)}>{titles[key]}</Action>)}
    </div>
    <ResearchGrid key={section} section={section} {...props} />
  </section>;
}

function textOf(value: ResearchRow[string]) {
  return Array.isArray(value) ? value.join(" + ") : value ?? "";
}

function ResearchImage({ href }: { href: string }) {
  const [failed, setFailed] = useState(false);
  return <a href={href} target="_blank" rel="noreferrer">
    {failed ? "Aperçu indisponible · ouvrir le lien" :
      // eslint-disable-next-line @next/next/no-img-element -- The browser loads external images directly.
      <img src={href} alt="Aperçu du produit" width={72} height={72} loading="lazy" referrerPolicy="no-referrer"
        onError={() => setFailed(true)} />}
  </a>;
}

function ResearchCell({ field, value }: { field: ResearchField; value: ResearchRow[string] }) {
  const text = textOf(value);
  if (!text) return <span className="market-muted">—</span>;
  if (field.kind === "imgbb" || field.kind === "image") {
    const url = researchImageUrl(text, field.kind === "imgbb");
    if (url?.hostname === "ibb.co") return <a href={url.href} target="_blank" rel="noreferrer">Ouvrir sur ImgBB</a>;
    return url ? <ResearchImage key={url.href} href={url.href} /> : <span>Image indisponible</span>;
  }
  const url = field.kind === "link" ? webUrl(text) : undefined;
  return url ? <a href={url.href} target="_blank" rel="noreferrer">{text}</a> : text;
}

function RowEditor({ columns, initial, canSave, onSave, onCancel }: {
  columns: [string, ResearchField][];
  initial?: ResearchRow;
  canSave: boolean;
  onSave: (data: FormData) => void;
  onCancel: () => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSave) onSave(new FormData(event.currentTarget));
  }

  return <form className="market-record" onSubmit={submit}>
    <h3>{initial ? "Modifier la ligne" : "Ajouter une ligne"}</h3>
    <fieldset className="market-stage market-research-fields" disabled={!canSave}>
      {columns.map(([key, field]) => {
        const value = initial?.[key];
        if (field.kind === "multi") {
          return <fieldset key={key} className="market-stage market-research-options">
            <legend>{key}</legend>
            {field.options?.map((option) => <label key={option}>
              <input name={key} type="checkbox" value={option} defaultChecked={Array.isArray(value) && value.includes(option)} />
              {option}
            </label>)}
          </fieldset>;
        }
        return <label key={key} className="market-field">
          <span>{key}</span>
          {field.kind === "select" || field.kind === "country" ? <select name={key} defaultValue={textOf(value)}>
            <option value="">—</option>
            {field.kind === "country" && typeof value === "string" && value && !field.options?.includes(value) &&
              <option>{value}</option>}
            {field.options?.map((option) => <option key={option}>{option}</option>)}
          </select> : field.kind === "notes" ? <textarea name={key} defaultValue={textOf(value)} rows={3} maxLength={40_000} /> :
            <input name={key} defaultValue={textOf(value)} maxLength={field.kind === "link" || field.kind === "image" || field.kind === "imgbb" ? 4096 : 40_000}
              placeholder={field.kind === "imgbb" || field.kind === "image" ? "https://i.ibb.co/…" : undefined} />}
        </label>;
      })}
    </fieldset>
    <div className="market-actions">
      <Action className="market-action-primary" type="submit" disabled={!canSave}>Enregistrer la ligne</Action>
      <Action onClick={onCancel}>Annuler</Action>
    </div>
  </form>;
}

type LegacyValue = string | Record<string, string | number | boolean | undefined>;

function LegacyDetails({ value }: { value?: LegacyValue }) {
  if (!value) return null;
  const entries = typeof value === "string" ? [] : Object.entries(value).filter(([, item]) => item !== "" && item !== undefined);
  if (typeof value !== "string" && !entries.length) return null;
  return <details className="market-record">
    <summary>Notes de l’ancien format</summary>
    {typeof value === "string" ? <p className="market-research-legacy">{value}</p> :
      <dl className="market-research-legacy">{entries.map(([key, item]) => <div key={key}>
        <dt>{legacyLabels[key] ?? key}</dt><dd>{typeof item === "boolean" ? item ? "Oui" : "Non" : item}</dd>
      </div>)}</dl>}
  </details>;
}

const emptyRows: ResearchRow[] = [];
const collator = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });
const groups = Object.entries(researchObjectiveGroups);
const csvMaxBytes = 2 * 1024 * 1024;

function sortNumber(value: string) {
  const match = value.replace(/\s/g, "").match(/^([+-]?\d+(?:[.,]\d+)?)([%kmb])?$/i);
  if (!match) return NaN;
  const scale = { k: 1_000, m: 1_000_000, b: 1_000_000_000 };
  const suffix = match[2]?.toLowerCase();
  const factor = suffix === "k" || suffix === "m" || suffix === "b" ? scale[suffix] : 1;
  return Number(match[1].replace(",", ".")) * factor;
}

function compareCells(a: string, b: string, field: ResearchField) {
  if (field.kind === "number") {
    const left = sortNumber(a);
    const right = sortNumber(b);
    if (Number.isFinite(left) && Number.isFinite(right)) return left - right;
    if (Number.isFinite(left) !== Number.isFinite(right)) return Number.isFinite(left) ? -1 : 1;
  }
  return collator.compare(a, b);
}

function ResearchGrid({ section, details, revision, canSave, save }: DetailsProps & { section: ResearchSectionKey }) {
  const filterId = useId();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [group, setGroup] = useState("");
  const [sort, setSort] = useState<{ key: string; direction: 1 | -1 }>();
  const [editor, setEditor] = useState<{ index: number; revision: number; initial?: ResearchRow }>();
  const [importing, setImporting] = useState(false);
  const [status, setStatus] = useState<{ text: string; error?: boolean }>();
  const value = details?.[section];
  const rows = Array.isArray(value) ? value : emptyRows;
  const columns: [string, ResearchField][] = Object.entries(researchColumns[section]);
  const editingAllowed = canSave && !importing;
  const editorIsCurrent = editor?.revision === revision;
  const legacy = Array.isArray(value) ? details?.legacy?.[section] : value;
  const terms = keyOf(query);
  const groupObjectives: readonly string[] | undefined = groups.find(([name]) => name === group)?.[1];
  const visible = rows.map((row, index) => ({ row, index })).filter(({ row }) =>
    (!terms || columns.some(([key]) => keyOf(textOf(row[key])).includes(terms))) &&
    (!groupObjectives || groupObjectives.some((option) => row.objective?.includes(option))) &&
    Object.entries(selected).every(([key, options]) => {
      const value = row[key];
      return !options.length || (Array.isArray(value) ? options.every((option) => value.includes(option)) : options.includes(value ?? ""));
    }));
  const sortField = columns.find(([key]) => key === sort?.key)?.[1];
  if (sort && sortField) visible.sort(({ row: a }, { row: b }) => {
    const left = textOf(a[sort.key]);
    const right = textOf(b[sort.key]);
    if (!left || !right) return Number(!left) - Number(!right);
    return sort.direction * compareCells(left, right, sortField);
  });
  const page = useMarketPage(visible, "lignes");

  function commit(next: ResearchRow[], expectedRevision: number, message?: string) {
    if (!save({ [section]: next }, expectedRevision)) {
      setStatus({ error: true, text: "Le tableau a changé ou une sauvegarde est en cours. Réessayez à partir de la version affichée." });
      return false;
    }
    setStatus(message ? { text: message } : undefined);
    return true;
  }

  function saveRow(form: FormData) {
    if (!editor) return;
    const row = Object.fromEntries(columns.flatMap(([key, field]) => {
      const value = field.kind === "multi" ? form.getAll(key).map(String) : String(form.get(key) ?? "");
      return (Array.isArray(value) ? value.length > 0 : Boolean(value.trim())) ? [[key, value]] : [];
    }));
    if (!Object.keys(row).length) {
      setStatus({ error: true, text: "Renseignez au moins une cellule." });
      return;
    }
    const result = researchRowSchemas[section].safeParse([row]);
    if (!result.success) {
      const issue = result.error.issues[0];
      setStatus({ error: true, text: issue.path[1] + " : " + issue.message });
      return;
    }
    const edited: ResearchRow = { ...result.data[0], source: "manual" };
    const invalid = invalidResearchImage(section, edited, editor.initial ? [editor.initial] : []);
    if (invalid) {
      setStatus({ error: true, text: invalid + " : URL HTTPS ImgBB attendue." });
      return;
    }
    const next = editor.index === -1 ? appendResearchRows(section, rows, [edited]) :
      rows.map((item, index) => index === editor.index ? {
        ...edited, source: item.source ?? edited.source,
        researchCountry: item.researchCountry, researchTrack: item.researchTrack, researchKeywords: item.researchKeywords,
      } : item);
    if (next === rows || appendResearchRows(section, [], next).length < next.length) {
      setStatus({ error: true, text: "Une ligne identique figure déjà dans ce tableau." });
      return;
    }
    if (commit(next, editor.revision)) setEditor(undefined);
  }

  async function importCsv(file: File) {
    setImporting(true);
    setStatus(undefined);
    try {
      if (file.size > csvMaxBytes) throw new Error("Le fichier CSV dépasse 2 Mio.");
      const imported = parseResearchCsv(section, await file.text());
      if (!imported.length) throw new Error("Le fichier CSV ne contient aucune ligne à ajouter.");
      const next = appendResearchRows(section, rows, imported);
      if (next === rows) {
        setStatus({ text: "Toutes les lignes de ce CSV figurent déjà dans le tableau." });
        return;
      }
      commit(next, revision, (next.length - rows.length) + " ligne(s) ajoutée(s).");
    } catch (error) {
      setStatus({ error: true, text: (error as Error).message });
    } finally {
      setImporting(false);
    }
  }

  function exportCsv() {
    const url = URL.createObjectURL(new Blob([researchCsv(section, rows)], { type: "text/csv;charset=utf-8;" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = section + ".csv";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function setFilter(key: string, values: string[]) {
    setSelected((current) => ({ ...current, [key]: values }));
    page.reset();
  }

  return <div className="market-flow">
    <div className="market-heading">
      <h3>{titles[section]}</h3>
      <div className="market-actions">
        <Action className="market-action-primary" disabled={!editingAllowed || Boolean(editor)} onClick={() => {
          setStatus(undefined);
          setEditor({ index: -1, revision });
        }}><Plus size={16} aria-hidden /> Ajouter une ligne</Action>
        <fieldset className="market-stage" disabled={!editingAllowed || Boolean(editor)}>
          <label className="market-action market-upload">
            <Upload size={16} aria-hidden /> Importer et ajouter (CSV)
            <input type="file" accept=".csv,text/csv" onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void importCsv(file);
            }} />
          </label>
        </fieldset>
        <Action onClick={exportCsv}><Download size={16} aria-hidden /> Exporter le tableau (CSV)</Action>
      </div>
    </div>
    <LegacyDetails value={legacy} />
    {editor && <RowEditor key={editor.index} columns={columns} initial={editor.initial}
      canSave={editingAllowed && editorIsCurrent} onSave={saveRow}
      onCancel={() => { setEditor(undefined); setStatus(undefined); }} />}
    {editor && !editorIsCurrent && <p role="alert" className="market-alert">La révision a changé. Annulez puis rouvrez la ligne.</p>}
    {status && <p role={status.error ? "alert" : "status"} className={status.error ? "market-alert" : "market-notice"}>{status.text}</p>}
    <div className="market-actions market-add" role="group" aria-label="Filtres du tableau">
      <label className="market-field">
        <span>Rechercher dans les cellules</span>
        <input type="search" value={query} onChange={(event) => { setQuery(event.target.value); page.reset(); }} />
      </label>
      {section === "tiktokTopProduct" && <label className="market-field">
        <span>Groupe d’objectifs</span>
        <select value={group} onChange={(event) => { setGroup(event.target.value); page.reset(); }}>
          <option value="">Tous</option>
          {groups.map(([name]) => <option key={name}>{name}</option>)}
        </select>
      </label>}
      {columns.map(([key, field]) => {
        if (field.kind === "multi") {
          const active = selected[key] ?? [];
          return <details className="market-research-filter" key={key}>
            <summary className="market-action">{key}{active.length > 0 && " (" + active.length + ")"}</summary>
            <fieldset className="market-stage market-research-options" aria-label={"Filtrer " + key}>
              {field.options?.map((option) => <label key={option}>
                <input type="checkbox" checked={active.includes(option)} onChange={(event) =>
                  setFilter(key, event.target.checked ? [...active, option] : active.filter((value) => value !== option))} />
                {option}
              </label>)}
            </fieldset>
          </details>;
        }
        if (field.kind !== "select") return null;
        return <label key={key} className="market-field">
          <span>{key}</span>
          <select value={selected[key]?.[0] ?? ""} onChange={(event) =>
            setFilter(key, event.target.value ? [event.target.value] : [])}>
            <option value="">Tous</option>
            {field.options?.map((option) => <option key={option}>{option}</option>)}
          </select>
        </label>;
      })}
    </div>
    <p className="market-muted" role="status" id={filterId}>{visible.length} / {rows.length} lignes</p>
    <div className="admin-scroll-region market-research-scroll" role="region" aria-label={"Tableau " + titles[section]} tabIndex={0}>
      <table className="market-research-table" aria-describedby={filterId}>
        <thead><tr>
          <th scope="col">Ligne</th>
          <th scope="col">Source et confiance</th>
          <th scope="col">Actions</th>
          {columns.map(([key]) => <th key={key} scope="col"
            aria-sort={sort?.key === key ? sort.direction === 1 ? "ascending" : "descending" : undefined}>
            <button type="button" onClick={() => {
              setSort({ key, direction: sort?.key === key && sort.direction === 1 ? -1 : 1 });
              page.reset();
            }}>{key} <span aria-hidden>{sort?.key === key ? sort.direction === 1 ? "↑" : "↓" : "↕"}</span></button>
          </th>)}
        </tr></thead>
        <tbody>
          {page.rows.map(({ row, index }) => <tr key={index}>
            <th scope="row">{index + 1}</th>
            <td>
              <strong>{row.source === "extension" ? "Extension Chrome" : row.source === "csv" ? "Import CSV" :
                row.source === "manual" ? "Manuel" : "Source inconnue"}</strong>
              <div className="market-muted">À vérifier</div>
              {row.researchCountry && <div>{textOf(row.researchCountry)} · {textOf(row.researchTrack)}</div>}
              {Array.isArray(row.researchKeywords) && row.researchKeywords.length > 0 && <details>
                <summary>Mots-clés du contexte</summary>{row.researchKeywords.join(", ")}
              </details>}
            </td>
            <td><div className="market-actions">
              <Action disabled={!editingAllowed || Boolean(editor)} aria-label={"Modifier la ligne " + (index + 1)}
                onClick={() => { setStatus(undefined); setEditor({ index, revision, initial: row }); }}>Modifier</Action>
              <Action disabled={!editingAllowed || Boolean(editor)} aria-label={"Supprimer la ligne " + (index + 1)} onClick={() => {
                if (window.confirm("Supprimer la ligne " + (index + 1) + " ?")) commit(rows.filter((_, i) => i !== index), revision);
              }}>Supprimer</Action>
            </div></td>
            {columns.map(([key, field]) => <td key={key}><ResearchCell field={field} value={row[key]} /></td>)}
          </tr>)}
          {!visible.length && <tr><td colSpan={columns.length + 3}>{rows.length ? "Aucune ligne ne correspond aux filtres." : "Aucune ligne enregistrée."}</td></tr>}
        </tbody>
      </table>
    </div>
    {page.controls}
  </div>;
}
