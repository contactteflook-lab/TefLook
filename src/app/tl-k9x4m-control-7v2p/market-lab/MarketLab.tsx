"use client";

import { useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { Columns3, Download, Plus, Search, Upload } from "lucide-react";
import RecordForm from "./RecordForm";
import { getMargin, type MarketResearchRecord } from "./records";
import { markets, niches, sectionDefinition, sectionIds, type SectionId } from "./sections";
import { exportRecords, importRecords } from "./transfer";
import styles from "./market-lab.module.css";

type Row = { id: number; record: MarketResearchRecord };
type Column = { key: string; label: string; read: (row: MarketResearchRecord) => string };
const numberFormat = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const displayDate = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "UTC" });
const metadataColumns: Column[] = [
  { key: "source", label: "Source", read: (row) => row.source },
  { key: "confidence", label: "Confiance", read: (row) => row.confidence === null ? "" : `${numberFormat.format(row.confidence)} %` },
  { key: "fetchedAt", label: "Collecte (UTC)", read: (row) => row.fetchedAt ? displayDate.format(new Date(row.fetchedAt)) : "" },
  { key: "rawRef", label: "Référence", read: (row) => row.rawRef ?? "" },
];

const searchable = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export default function MarketLab() {
  const [section, setSection] = useState<SectionId>("china");
  const [workspace, setWorkspace] = useState<Partial<Record<SectionId, Row[]>>>({});
  const counter = useRef(0);

  function append(id: SectionId, records: MarketResearchRecord[]) {
    const rows = records.map((record) => ({ id: ++counter.current, record }));
    setWorkspace((current) => ({ ...current, [id]: [...(current[id] ?? []), ...rows] }));
  }

  function replace(id: SectionId, rowId: number, record: MarketResearchRecord | null) {
    setWorkspace((current) => {
      const rows = current[id] ?? [];
      return {
        ...current,
        [id]: record ? rows.map((row) => row.id === rowId ? { id: rowId, record } : row)
          : rows.filter((row) => row.id !== rowId),
      };
    });
  }

  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = sectionIds.length - 1;
    const rtl = event.currentTarget.matches(":dir(rtl)");
    const previous = index === 0 ? last : index - 1;
    const nextIndex = index === last ? 0 : index + 1;
    const destination = {
      ArrowLeft: rtl ? nextIndex : previous,
      ArrowRight: rtl ? previous : nextIndex,
      Home: 0,
      End: last,
    }[event.key];
    if (destination === undefined) return;
    event.preventDefault();
    const next = sectionIds[destination];
    setSection(next);
    document.getElementById(`market-tab-${next}`)?.focus();
  }

  return (
    <div className={styles.lab}>
      <header className={styles.header}>
        <h1 id="market-lab-title">Market Research Module 2</h1>
        <p>Relevés en mémoire dans cet onglet du navigateur. Exportez vos données pour les conserver après rechargement.</p>
      </header>
      <div className={styles.tabs} role="tablist" aria-label="Blocs de recherche">
        {sectionIds.map((id, index) => (
          <button key={id} id={`market-tab-${id}`} type="button" role="tab" aria-selected={id === section}
            aria-controls="market-lab-panel" tabIndex={id === section ? 0 : -1}
            onClick={() => setSection(id)} onKeyDown={(event) => navigateTabs(event, index)}>
            {sectionDefinition[id].tab}
          </button>
        ))}
      </div>
      <section className={styles.panel} id="market-lab-panel" role="tabpanel" tabIndex={0} aria-labelledby={`market-tab-${section}`}>
        <SectionWorkspace key={section} section={section} rows={workspace[section] ?? []}
          onAppend={(records) => append(section, records)} onReplace={(id, record) => replace(section, id, record)} />
      </section>
    </div>
  );
}

function SectionWorkspace({ section, rows, onAppend, onReplace }: {
  section: SectionId;
  rows: Row[];
  onAppend: (records: MarketResearchRecord[]) => void;
  onReplace: (id: number, record: MarketResearchRecord | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [searchField, setSearchField] = useState("");
  const [hidden, setHidden] = useState<string[]>([]);
  const [scope, setScope] = useState("");
  const [customNiche, setCustomNiche] = useState("");
  const [marginTarget, setMarginTarget] = useState(25);
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const [importing, setImporting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const sectionInfo = sectionDefinition[section];
  const sourcing = section === "sourcing";
  const verifier = section === "verifier";
  const china = section === "china";
  const scopeKey = china ? "niche" : "market";
  const columns: Column[] = sectionInfo.fields.map(({ key, label }) => ({
    key, label, read: (row) => {
      const signal = row.signals[key];
      return typeof signal === "number" ? numberFormat.format(signal) : signal ?? "";
    },
  }));
  if (sourcing) {
    columns.push(
      { key: "net", label: "Marge nette (MAD)", read: (row) => numberFormat.format(getMargin(row)?.net ?? 0) },
      { key: "rate", label: "Marge nette (%)", read: (row) => numberFormat.format(getMargin(row)?.rate ?? 0) },
      { key: "verdict", label: "Verdict comparatif", read: (row) => {
        const margin = getMargin(row);
        if (!margin) return "";
        if (margin.net < 0) return "À perte";
        return margin.rate >= marginTarget ? "Objectif atteint" : "Sous l’objectif";
      } },
    );
  }
  columns.push(...metadataColumns.filter(({ key }) => !verifier || key !== "rawRef"));

  const visibleColumns = columns.filter(({ key }) => !hidden.includes(key));
  const term = searchable(query.trim());
  const customTerm = searchable(customNiche.trim());
  const filtered = rows.filter(({ record }) => {
    if (scope && record.signals[scopeKey] !== scope) return false;
    if (china && scope === "Custom" && customTerm &&
        !searchable(String(record.signals.customNiche ?? "")).includes(customTerm)) return false;
    return !term || visibleColumns.some((column) =>
      (!searchField || searchField === column.key) && searchable(column.read(record)).includes(term));
  });
  if (sourcing) filtered.sort((a, b) => (getMargin(b.record)?.rate ?? 0) - (getMargin(a.record)?.rate ?? 0));
  const activeRecord = rows.find(({ id }) => id === editing)?.record;

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    setImporting(true);
    try {
      const records = await importRecords(section, file);
      onAppend(records);
      setNotice({ text: `${records.length} relevé(s) ajouté(s).` });
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : "Import impossible.", error: true });
    } finally {
      setImporting(false);
    }
  }

  function save(record: MarketResearchRecord) {
    if (typeof editing === "number") onReplace(editing, record);
    else onAppend([record]);
    setEditing(null);
    setNotice({ text: "Relevé enregistré pour cette session." });
  }

  function toggleColumn(key: string) {
    if (visibleColumns.length === 1 && visibleColumns[0].key === key) return;
    if (searchField === key) setSearchField("");
    setHidden((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key]);
  }

  return (
    <>
      <header className={styles.panelHeader}>
        <div>
          <h2>{sectionInfo.title}</h2>
          <p>{sectionInfo.description}</p>
        </div>
        <div className={styles.source}>
          <span className={styles.badge}>Partial / Manual</span>
          <p>{sectionInfo.sources}</p>
        </div>
      </header>
      <div className={styles.toolbar}>
        <input ref={fileInput} type="file" accept=".json,.csv" hidden onChange={importFile} aria-label="Fichier JSON ou CSV local" />
        <div className={styles.actions}>
          <button type="button" className={styles.primary} onClick={() => setEditing("new")} disabled={editing !== null}>
            <Plus size={15} aria-hidden="true" /> {verifier ? "Qualifier une URL" : "Ajouter un relevé"}
          </button>
          <button type="button" className={styles.button} onClick={() => fileInput.current?.click()} disabled={importing}>
            <Upload size={15} aria-hidden="true" /> {importing ? "Lecture…" : "Importer JSON/CSV"}
          </button>
          <button type="button" className={styles.button} disabled={!rows.length}
            onClick={() => exportRecords(section, rows.map(({ record }) => record), "json")}>
            <Download size={15} aria-hidden="true" /> Export JSON
          </button>
          <button type="button" className={styles.button} onClick={() => exportRecords(section, rows.map(({ record }) => record), "csv")}>
            <Download size={15} aria-hidden="true" /> {rows.length ? "Export CSV" : "Modèle CSV"}
          </button>
        </div>
        {notice && <p className={notice.error ? styles.error : styles.notice} role={notice.error ? "alert" : "status"}>{notice.text}</p>}
      </div>
      {editing !== null && (
        <RecordForm key={editing} section={section} record={activeRecord} onSave={save} onCancel={() => setEditing(null)}
          preset={{ [scopeKey]: scope, customNiche }} />
      )}
      <div className={styles.filters}>
        {(china || section === "spy") && (
          <label>{china ? "Niche" : "Marché"}
            <select value={scope} onChange={(event) => setScope(event.target.value)}>
              <option value="">{china ? "Toutes les niches" : "Tous les marchés"}</option>
              {(china ? niches : markets).map((option) => <option key={option}>{option}</option>)}
            </select>
          </label>
        )}
        {china && scope === "Custom" && (
          <label>Niche personnalisée
            <input value={customNiche} onChange={(event) => setCustomNiche(event.target.value)} />
          </label>
        )}
        {sourcing && (
          <label>Marge cible (%)
            <input type="number" min={0} max={100} value={marginTarget}
              onChange={(event) => setMarginTarget(Math.min(100, Math.max(0, Number(event.target.value))))} />
          </label>
        )}
        <label className={styles.search}>Recherche
          <span>
            <Search size={15} aria-hidden="true" />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher un relevé" />
          </span>
        </label>
        <label className={styles.searchColumn}>Colonne de recherche
          <select value={searchField} onChange={(event) => setSearchField(event.target.value)}>
            <option value="">Toutes les colonnes visibles</option>
            {visibleColumns.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <details className={styles.columnPicker}>
          <summary className={styles.button}><Columns3 size={15} aria-hidden="true" /> Colonnes</summary>
          <div>
            {columns.map(({ key, label }) => (
              <label key={key}>
                <input type="checkbox" checked={!hidden.includes(key)} onChange={() => toggleColumn(key)}
                  disabled={visibleColumns.length === 1 && visibleColumns[0].key === key} />
                {label}
              </label>
            ))}
          </div>
        </details>
      </div>
      <p className={styles.count} role="status">
        {filtered.length} / {rows.length} relevé(s){sourcing ? " · Tri par taux de marge décroissant" : ""}
      </p>
      <div className={styles.sheet + " admin-scroll-region"} role="region" aria-label={`Tableur — ${sectionInfo.title}`} tabIndex={0}>
        <table className={styles.table}>
          <thead>
            <tr>
              {visibleColumns.map(({ key, label }) => (
                <th key={key} scope="col" aria-sort={sourcing && key === "rate" ? "descending" : undefined}>{label}</th>
              ))}
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <tr><td className={styles.empty} colSpan={visibleColumns.length + 1}>
                <p>{rows.length ? "Aucun relevé ne correspond aux filtres." : "Ajoutez un relevé ou importez un fichier local."}</p>
              </td></tr>
            )}
            {filtered.map(({ id, record }) => (
              <tr key={id}>
                {visibleColumns.map((column) => {
                  const value = column.read(record);
                  return (
                    <td key={column.key}>
                      {verifier && column.key === "url" ? (
                        <a href={value} target="_blank" rel="noopener noreferrer">{value}</a>
                      ) : value || "—"}
                    </td>
                  );
                })}
                <td>
                  <div className={styles.rowActions}>
                    <button type="button" disabled={editing !== null} onClick={() => setEditing(id)}>Modifier</button>
                    <button type="button" disabled={editing === id} onClick={() => onReplace(id, null)}>Retirer</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
