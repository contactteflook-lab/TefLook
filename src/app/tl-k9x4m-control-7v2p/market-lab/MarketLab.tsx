"use client";

import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { Columns3, Download, Search, Upload } from "lucide-react";
import { ADMIN_CUSTOMER_PERSONA_PATH, ADMIN_HUNTER_PATH } from "@/lib/admin-config";
import { useTefLookLanguage } from "@/lib/teflook-language";
import type { ConnectorStatus, Row, Run } from "@/lib/market-lab/contracts";
import { post, request } from "./client-api";
import RecordForm from "./RecordForm";
import Operations from "./Operations";
import { getMargin, isHttpUrl, type MarketResearchRecord } from "./records";
import { markets, niches, sectionDefinition, sectionIds, type SectionId } from "./sections";
import { exportRecords, importRecords } from "./transfer";
import { arabicSection, fieldLabel, message, optionLabel, type Translate } from "./locale";
import styles from "./market-lab.module.css";

const api = "/api/admin/market-lab";
type Connector = { status: ConnectorStatus; scan: boolean; active: string[]; unavailable: string[] };
type Connectors = Partial<Record<SectionId, Connector>>;
type Workspace = {
  rows: Row[]; next: string | null; canEdit: boolean; history: Run[]; connectors: Connectors; ai: boolean;
};
type Column = { key: string; label: string; read: (row: Row) => string | number | null; format?: (value: string | number) => string };
type Notice = { text: string; error?: boolean };

function errorText(t: Translate, error: unknown) {
  if (error instanceof Error) return t(error.message, "تعذّر تنفيذ العملية. تحقّق من البيانات والاتصال.");
  const problem = error as { code?: string; detail?: string } | null;
  return message(t, problem?.code, problem?.detail);
}

const searchable = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const numberFormat = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });

export default function MarketLab() {
  const { locale, direction } = useTefLookLanguage();
  const [section, setSection] = useState<SectionId>("china");
  const [connectors, setConnectors] = useState<Connectors>({});
  const t: Translate = (fr, ar) => locale === "ar" ? ar : fr;

  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = sectionIds.length - 1;
    const previous = index === 0 ? last : index - 1;
    const next = index === last ? 0 : index + 1;
    const destination = {
      ArrowLeft: direction === "rtl" ? next : previous,
      ArrowRight: direction === "rtl" ? previous : next,
      Home: 0,
      End: last,
    }[event.key];
    if (destination === undefined) return;
    event.preventDefault();
    const id = sectionIds[destination];
    setSection(id);
    document.getElementById(`market-tab-${id}`)?.focus();
  }

  return (
    <div className={styles.lab} lang={locale} dir={direction}>
      <header className={styles.header}><h1>Market Research Module 2</h1></header>
      <div className={styles.tabs} role="tablist" aria-label={t("Blocs de recherche", "أقسام البحث")}>
        {sectionIds.map((id, index) => (
          <button key={id} id={`market-tab-${id}`} type="button" role="tab" aria-selected={id === section}
            aria-controls="market-lab-panel" tabIndex={id === section ? 0 : -1}
            onClick={() => setSection(id)} onKeyDown={(event) => navigateTabs(event, index)}>
            {t(sectionDefinition[id].tab, arabicSection[id][0])}
            {connectors[id] && <small className={styles.badge}>{connectors[id]?.status}</small>}
          </button>
        ))}
      </div>
      <section className={styles.panel} id="market-lab-panel" role="tabpanel" tabIndex={0} aria-labelledby={`market-tab-${section}`}>
        <SectionWorkspace key={section} section={section} t={t} onConnectors={setConnectors} />
      </section>
    </div>
  );
}

function createColumns(section: SectionId, t: Translate, marginTarget: number): Column[] {
  const columns: Column[] = sectionDefinition[section].fields.map(({ key, label }) => ({
    key, label: fieldLabel(t, key, label), read: ({ record }) => record.signals[key] ?? null,
    format: (value) => typeof value === "number" ? numberFormat.format(value) : optionLabel(t, value),
  }));
  if (section === "sourcing") {
    columns.push(
      { key: "net", label: t("Marge nette (MAD)", "صافي الهامش (درهم)"), read: ({ record }) => getMargin(record)?.net ?? null },
      { key: "rate", label: t("Marge nette (%)", "صافي الهامش (%)"), read: ({ record }) => getMargin(record)?.rate ?? null },
      { key: "verdict", label: t("Verdict comparatif", "نتيجة المقارنة"), read: ({ record }) => {
        const margin = getMargin(record);
        if (!margin) return null;
        if (margin.net < 0) return t("À perte", "خسارة");
        return margin.rate >= marginTarget ? t("Objectif atteint", "تحقق الهدف") : t("Sous l’objectif", "دون الهدف");
      } },
    );
  }
  columns.push(
    { key: "score", label: t("Score Gemini /100", "تقييم Gemini من 100"), read: (row) => row.analysis?.score ?? null },
    { key: "source", label: t("Source", "المصدر"), read: ({ record }) => record.source },
    { key: "confidence", label: t("Confiance (%)", "الثقة (%)"), read: ({ record }) => record.confidence },
    { key: "fetchedAt", label: t("Collecte (UTC)", "وقت الرصد (UTC)"), read: ({ record }) => record.fetchedAt },
    { key: "rawRef", label: t("Référence", "المرجع"), read: ({ record }) => record.rawRef },
  );
  return columns;
}

function cellText(column: Column, row: Row) {
  const value = column.read(row);
  return value === null ? "" : column.format?.(value) ?? String(value);
}

function sectionTitle(section: SectionId, t: Translate) {
  return t(sectionDefinition[section].title, arabicSection[section][0]);
}

function rowTitle({ record }: Row) {
  return String(record.signals.subject ?? record.signals.url ?? record.source);
}

function SectionWorkspace({ section, t, onConnectors }: { section: SectionId; t: Translate; onConnectors: (value: Connectors) => void }) {
  const [workspace, setWorkspace] = useState<Workspace>();
  const [revision, setRevision] = useState(0);
  const [refreshing, setRefreshing] = useState(true);
  const [readError, setReadError] = useState<unknown>();
  const [query, setQuery] = useState("");
  const [searchField, setSearchField] = useState("");
  const [hidden, setHidden] = useState<string[]>([]);
  const [scope, setScope] = useState("");
  const [customNiche, setCustomNiche] = useState("");
  const [marginTarget, setMarginTarget] = useState(25);
  const [rowLimit, setRowLimit] = useState(50);
  const [sort, setSort] = useState({ key: section === "sourcing" ? "rate" : "score", descending: true });
  const [selection, setSelection] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>();
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const base = `${api}?section=${section}`;

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    async function load() {
      try {
        const page = await request<Workspace>(base, options);
        const rows = [...page.rows];
        let cursor = page.next;
        while (cursor) {
          const next = await request<Pick<Workspace, "rows" | "next">>(`${base}&after=${cursor}`, options);
          rows.push(...next.rows);
          cursor = next.next;
        }
        if (controller.signal.aborted) return;
        setWorkspace({ ...page, rows });
        onConnectors(page.connectors);
      } catch (error) {
        if (!controller.signal.aborted) setReadError(error);
      } finally {
        if (!controller.signal.aborted) setRefreshing(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [base, onConnectors, revision]);

  function reload() {
    setReadError(undefined);
    setRefreshing(true);
    setRevision((value) => value + 1);
  }

  const rows = workspace?.rows ?? [];
  const canEdit = Boolean(workspace?.canEdit) && !refreshing && !readError;
  const china = section === "china";
  const sourcing = section === "sourcing";
  const verifier = section === "verifier";
  const scopeKey = china ? "niche" : "market";
  const connector = workspace?.connectors[section];
  const columns = createColumns(section, t, marginTarget);
  const visible = columns.filter(({ key }) => !hidden.includes(key));
  const sortColumn = columns.find(({ key }) => key === sort.key);
  const term = searchable(query.trim());
  const filtered = rows.filter((row) => {
    const { signals } = row.record;
    if (scope && signals[scopeKey] !== scope) return false;
    if (china && scope === "Custom" && !searchable(String(signals.customNiche ?? "")).includes(searchable(customNiche))) return false;
    return !term || visible.some((column) => (!searchField || column.key === searchField) && searchable(cellText(column, row)).includes(term));
  }).sort((a, b) => {
    if (!sortColumn) return 0;
    const first = sortColumn.read(a);
    const second = sortColumn.read(b);
    if (first === null || second === null) return Number(first === null) - Number(second === null) || b.updated_at.localeCompare(a.updated_at);
    const result = typeof first === "number" && typeof second === "number" ? first - second : String(first).localeCompare(String(second));
    return (sort.descending ? -result : result) || b.updated_at.localeCompare(a.updated_at);
  });
  const picked = selection.flatMap((id) => rows.find((row) => row.id === id) ?? []);
  const activeRecord = rows.find(({ id }) => id === editing);
  const activeOpportunity = rows.find(({ id }) => id === focused);

  async function act(operation: () => Promise<string>, refresh = true) {
    setBusy(true);
    setNotice(undefined);
    try {
      const text = await operation();
      if (refresh) reload();
      if (text) setNotice({ text });
    } catch (error) {
      setNotice({ text: errorText(t, error), error: true });
    } finally {
      setBusy(false);
    }
  }

  async function importBatch(records: MarketResearchRecord[]) {
    const result = await post<{ inserted: number; duplicates: number }>(base, { action: "import", records });
    return t(`${result.inserted} enregistré(s) · ${result.duplicates} doublon(s) ignoré(s).`,
      `حُفظ ${result.inserted} من السجلات، وتم تجاوز ${result.duplicates} من السجلات المكررة.`);
  }

  function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file) void act(async () => importBatch(await importRecords(section, file)));
  }

  function save(record: MarketResearchRecord) {
    void act(async () => {
      const text = activeRecord
        ? await post(base, { action: "edit", id: activeRecord.id, updated_at: activeRecord.updated_at, record }).then(() => t("Relevé enregistré.", "حُفظ السجل."))
        : await importBatch([record]);
      setEditing(null);
      return text;
    });
  }

  function remove(row: Row) {
    if (!window.confirm(t("Supprimer ce relevé de Supabase Research ?", "هل تريد حذف هذا السجل من قاعدة بيانات الأبحاث؟"))) return;
    void act(async () => {
      await post(base, { action: "delete", id: row.id, updated_at: row.updated_at });
      setSelection((previous) => previous.filter((id) => id !== row.id));
      return t("Relevé supprimé.", "حُذف السجل.");
    });
  }

  function send(row: Row, destination: "hunter" | "persona") {
    void act(async () => {
      if (destination === "hunter") {
        const result = await post<{ duplicate: boolean }>("/api/hunter", { action: "import_market_lab", id: row.id });
        return result.duplicate ? t("Relevé déjà présent dans Product Hunter.", "السجل موجود مسبقًا في Product Hunter.")
          : t("Relevé envoyé à Product Hunter (Filtrage Système).", "أُرسل السجل إلى Product Hunter.");
      }
      const analysis = row.analysis?.fr;
      const content = [
        row.record.source, row.record.rawRef, row.record.fetchedAt,
        ...Object.entries(row.record.signals).map(([key, value]) => `${columns.find((item) => item.key === key)?.label ?? key} · ${value}`),
        analysis && `Gemini · ${analysis.summary}\n${analysis.persona}\n${analysis.experiment}\n${analysis.missingEvidence}`,
      ].filter(Boolean).join("\n");
      await request("/api/admin/customer-persona", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
          action: "createRawData", id: row.id, details: {
            title: rowTitle(row).slice(0, 160), source_channel: section === "persona" ? "Instagram" : "Autre",
            content: content.slice(0, 8000), linked_persona_id: null, tags: ["Market Research Module 2"],
          },
        }),
      });
      return t("Relevé envoyé aux données brutes de Customer Persona.", "أُرسل السجل إلى البيانات الأولية في Customer Persona.");
    }, false);
  }

  function showAnalysis(row: Row) {
    setFocused(row.id);
    if (!row.analysis) void act(async () => {
      await post(`${api}/analysis?section=${section}`, { id: row.id });
      return t("Fiche Gemini disponible.", "بطاقة Gemini جاهزة.");
    });
  }

  return (
    <>
      <header className={styles.panelHeader}>
        <div>
          <h2>{sectionTitle(section, t)}</h2>
          <p>{t(sectionDefinition[section].description, arabicSection[section][1])}</p>
        </div>
        {connector && <div className={styles.source}>
          <span className={styles.badge}>{connector.status}</span>
          {connector.active.length > 0 && <p>{t("Configurés", "الموصّلات المهيأة")} · {connector.active.join(" · ")}</p>}
          {connector.unavailable.length > 0 && <p>{t("Non disponibles", "المصادر غير المتاحة")} · {connector.unavailable.join(" · ")}</p>}
        </div>}
      </header>
      <div className={styles.toolbar}>
        <input ref={fileInput} type="file" accept=".json,.csv" hidden onChange={importFile} aria-label={t("Fichier JSON ou CSV", "ملف JSON أو CSV")} />
        <div className={styles.actions}>
          <button className={styles.primary} onClick={() => setEditing("new")} disabled={!canEdit || busy || editing !== null}>
            {verifier ? t("Qualifier une URL", "تحقق من رابط") : t("Ajouter un relevé", "أضف سجلًا")}
          </button>
          <button className={styles.button} onClick={() => fileInput.current?.click()} disabled={!canEdit || busy}>
            <Upload size={15} aria-hidden="true" /> {t("Importer JSON/CSV", "استيراد JSON/CSV")}
          </button>
          {(["json", "csv"] as const).map((format) => (
            <button key={format} className={styles.button} disabled={!rows.length || refreshing}
              onClick={() => exportRecords(section, rows.map(({ record }) => record), format)}>
              <Download size={15} aria-hidden="true" /> {t("Export", "تصدير")} {format.toUpperCase()}
            </button>
          ))}
          <button className={styles.button} onClick={() => exportRecords(section, [], "csv")}>{t("Modèle CSV", "قالب CSV")}</button>
          <button className={styles.button} onClick={reload} disabled={refreshing || busy}>{t("Actualiser", "تحديث")}</button>
        </div>
      </div>
      <Operations section={section} t={t} busy={busy || !canEdit} scan={Boolean(connector?.scan)}
        act={act} history={workspace?.history ?? []} ready={Boolean(workspace)} api={api} />
      {notice && <p className={notice.error ? styles.error : styles.notice} role={notice.error ? "alert" : "status"}>{notice.text}</p>}
      {refreshing && <p className={styles.count} role="status">{t("Chargement des relevés…", "جارٍ تحميل السجلات…")}</p>}
      {readError != null && <p className={styles.error} role="alert">{errorText(t, readError)}</p>}
      {workspace && !workspace.canEdit && <p className={styles.count}>{t("Lecture seule.", "للقراءة فقط.")}</p>}
      {editing !== null && <RecordForm key={editing} section={section} record={activeRecord?.record} t={t} busy={busy || !canEdit}
        preset={{ [scopeKey]: scope, customNiche }} onSave={save} onCancel={() => setEditing(null)} />}
      <div className={styles.filters}>
        {(china || section === "spy") && <label>{china ? t("Niche", "المجال") : t("Marché", "السوق")}
          <select value={scope} onChange={(event) => setScope(event.target.value)}>
            <option value="">{t("Tout", "الكل")}</option>
            {(china ? niches : markets).map((option) => <option key={option} value={option}>{optionLabel(t, option)}</option>)}
          </select>
        </label>}
        {china && scope === "Custom" && <label>{t("Niche personnalisée", "مجال مخصص")}
          <input value={customNiche} onChange={(event) => setCustomNiche(event.target.value)} />
        </label>}
        {sourcing && <label>{t("Marge cible (%)", "الهامش المستهدف (%)")}
          <input type="number" min={0} max={100} value={marginTarget} onChange={(event) => setMarginTarget(Math.min(100, Math.max(0, Number(event.target.value))))} />
        </label>}
        <label className={styles.search}>{t("Recherche", "بحث")}
          <span><Search size={15} aria-hidden="true" /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} /></span>
        </label>
        <label className={styles.searchColumn}>{t("Colonne de recherche", "عمود البحث")}
          <select value={searchField} onChange={(event) => setSearchField(event.target.value)}>
            <option value="">{t("Toutes les colonnes visibles", "كل الأعمدة الظاهرة")}</option>
            {visible.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label>{t("Trier par", "ترتيب حسب")}
          <select value={`${sort.key}:${sort.descending ? "desc" : "asc"}`} onChange={(event) => {
            const [key, direction] = event.target.value.split(":");
            setSort({ key, descending: direction === "desc" });
          }}>
            {columns.flatMap(({ key, label }) => ["asc", "desc"].map((direction) => (
              <option key={`${key}:${direction}`} value={`${key}:${direction}`}>{label} {direction === "asc" ? "↑" : "↓"}</option>
            )))}
          </select>
        </label>
        <details className={styles.columnPicker}>
          <summary className={styles.button}><Columns3 size={15} aria-hidden="true" /> {t("Colonnes", "الأعمدة")}</summary>
          <div>
            {columns.map(({ key, label }) => <label key={key}>
              <input type="checkbox" checked={!hidden.includes(key)} disabled={visible.length === 1 && visible[0].key === key}
                onChange={() => {
                  if (searchField === key) setSearchField("");
                  setHidden((list) => list.includes(key) ? list.filter((item) => item !== key) : [...list, key]);
                }} /> {label}
            </label>)}
          </div>
        </details>
      </div>
      <p className={styles.count} role="status">
        {t(`${filtered.length} / ${rows.length} relevés · ${picked.length}/2 comparés`, `${filtered.length} / ${rows.length} من السجلات · ${picked.length}/2 للمقارنة`)}
      </p>
      {picked.length > 0 && <section className={styles.form} aria-label={t("Comparaison", "المقارنة")}>
        <h3>{t("Comparaison", "المقارنة")}</h3>
        <div className={styles.comparison}>
          {picked.map((row) => <div key={row.id}>
            <h4>{rowTitle(row)}</h4>
            <button className={styles.button} onClick={() => setSelection((list) => list.filter((id) => id !== row.id))}>
              {t("Retirer de la comparaison", "إزالة من المقارنة")}
            </button>
          </div>)}
          {visible.flatMap((column) => picked.map((row) => <div key={`${column.key}:${row.id}`}>
            <strong>{column.label}</strong><div>{cellText(column, row) || "—"}</div>
          </div>))}
        </div>
      </section>}
      {activeOpportunity?.analysis && <OpportunityCard key={activeOpportunity.id} row={activeOpportunity} t={t} close={() => setFocused(null)} />}
      <div className={styles.sheet + " admin-scroll-region"} role="region" aria-label={sectionTitle(section, t)} tabIndex={0}>
        <table className={styles.table}>
          <thead><tr>
            {visible.map(({ key, label }) => <th key={key} scope="col" aria-sort={sort.key === key ? sort.descending ? "descending" : "ascending" : undefined}>
              <button type="button" onClick={() => setSort({ key, descending: sort.key === key ? !sort.descending : true })}>
                {label} {sort.key === key ? sort.descending ? "↓" : "↑" : "↕"}
              </button>
            </th>)}
            <th scope="col">{t("Actions", "الإجراءات")}</th>
          </tr></thead>
          <tbody>
            {!filtered.length && <tr><td className={styles.empty} colSpan={visible.length + 1}><p>
              {refreshing ? t("Chargement…", "جارٍ التحميل…")
                : readError != null ? t("Relevés indisponibles.", "السجلات غير متاحة.")
                  : rows.length ? t("Aucun résultat pour ces filtres.", "لا نتائج لهذه الفلاتر.")
                    : t("Aucun relevé. Ajoutez un relevé, importez un fichier ou lancez un scan si une source est configurée.", "لا توجد سجلات. أضف سجلًا أو استورد ملفًا أو شغّل المسح إذا كان هناك مصدر مهيّأ.")}
            </p></td></tr>}
            {filtered.slice(0, rowLimit).map((row) => <tr key={row.id}>
              {visible.map((column) => {
                const value = cellText(column, row);
                return <td key={column.key} data-label={column.label} data-empty={!value || undefined}>{["url", "rawRef"].includes(column.key) && isHttpUrl(value)
                  ? <a href={value} target="_blank" rel="noopener noreferrer" dir="ltr">{value}</a> : value || "—"}</td>;
              })}
              <td><div className={styles.rowActions}>
                <label><input type="checkbox" checked={selection.includes(row.id)}
                  disabled={picked.length >= 2 && !selection.includes(row.id)}
                  onChange={() => setSelection(picked.some(({ id }) => id === row.id)
                    ? picked.filter(({ id }) => id !== row.id).map(({ id }) => id) : [...picked.map(({ id }) => id), row.id])} />
                  {t("Comparer", "قارن")}
                </label>
                <button disabled={busy || !canEdit || editing !== null} onClick={() => setEditing(row.id)}>{t("Modifier", "تعديل")}</button>
                <button disabled={busy || !canEdit || editing === row.id} onClick={() => remove(row)}>{t("Supprimer", "حذف")}</button>
                <button disabled={busy || (!row.analysis && (!workspace?.ai || !canEdit))}
                  onClick={() => showAnalysis(row)}>{row.analysis ? t("Voir la fiche", "عرض البطاقة") : t("Analyser avec Gemini", "تحليل عبر Gemini")}</button>
                <button disabled={busy || !canEdit} onClick={() => send(row, "hunter")}>{t("Envoyer à Product Hunter", "أرسل إلى Product Hunter")}</button>
                <button disabled={busy || !canEdit} onClick={() => send(row, "persona")}>{t("Envoyer à Customer Persona", "أرسل إلى Customer Persona")}</button>
              </div></td>
            </tr>)}
          </tbody>
        </table>
      </div>
      {filtered.length > rowLimit && <button className={styles.button} onClick={() => setRowLimit((limit) => limit + 50)}>
        {t("Afficher 50 relevés de plus", "عرض 50 سجلًا إضافيًا")}
      </button>}
      <div className={styles.destinations}>
        <a href={ADMIN_HUNTER_PATH}>Product Hunter</a>
        <a href={ADMIN_CUSTOMER_PERSONA_PATH}>Customer Persona</a>
        {workspace && !workspace.ai && <span>{message(t, "ai_unconfigured")}</span>}
      </div>
    </>
  );
}

function OpportunityCard({ row, t, close }: { row: Row; t: Translate; close: () => void }) {
  const [language, setLanguage] = useState<"fr" | "ar" | "darija">(t("fr", "ar") as "fr" | "ar");
  const card = row.analysis?.[language];
  if (!card) return null;
  return <article className={styles.form} aria-label={t("Fiche opportunité Gemini", "بطاقة فرصة من Gemini")}>
    <h3>{rowTitle(row)} · Gemini {row.analysis?.score}/100</h3>
    <div className={styles.actions}>
      <label>{t("Langue de la fiche", "لغة البطاقة")}
        <select value={language} onChange={(event) => setLanguage(event.target.value as typeof language)}>
          <option value="fr">Français</option><option value="ar">العربية</option><option value="darija">الدارجة المغربية</option>
        </select>
      </label>
      <button type="button" className={styles.button} onClick={close}>{t("Fermer", "إغلاق")}</button>
    </div>
    <dl dir={language === "fr" ? "ltr" : "rtl"} lang={language === "darija" ? "ary" : language} className={styles.fiche}>
      {([
        [t("Synthèse", "الخلاصة"), card.summary],
        [t("Hypothèse de persona", "فرضية عن الجمهور"), card.persona],
        [t("Test proposé", "التجربة المقترحة"), card.experiment],
        [t("Preuves manquantes", "الأدلة الناقصة"), card.missingEvidence],
      ] as const).filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  </article>;
}
