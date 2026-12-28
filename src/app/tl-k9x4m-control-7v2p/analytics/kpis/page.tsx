"use client";

import { Suspense, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Download, RefreshCw } from "lucide-react";
import { ADMIN_FUNNEL_ANALYTICS_PATH } from "@/lib/admin-config";
import { adminFetch } from "@/lib/admin-offline";
import {
  KPI_FILTERS, KPI_GROUPS, KPI_PERIODS, parseKpiFilters, type KpiDay, type KpiFilters, type KpiOption, type KpiReport,
} from "@/lib/analytics-kpis";
import styles from "./kpis.module.css";

const endpoint = "/api/admin/analytics/kpis";
const number = new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 1 });
const money = new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 2 });
const moroccoDate = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Africa/Casablanca", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
});
const dayLabel = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", day: "numeric", month: "short" });
const localeOptions = [{ value: "fr", label: "FR · Français" }, { value: "ar", label: "AR · العربية" }];
const deviceOptions = [{ value: "mobile", label: "Mobile" }, { value: "desktop", label: "Desktop" }];
const periodOptions = KPI_PERIODS.map(([value, label]) => ({ value, label }));
const series = [
  { key: "sessions", label: "Sessions", color: "var(--kpi-teal)" },
  { key: "orders", label: "Commandes", color: "var(--kpi-coral)" },
  { key: "gross", label: "CA brut", color: "var(--kpi-gold)" },
] as const;

function format(value: number | null, unit = "count") {
  if (value === null) return "N/A";
  if (unit === "money") return `${money.format(value)} MAD`;
  if (unit === "percent") return `${number.format(value)} %`;
  if (unit === "ratio") return `${number.format(value)}×`;
  if (unit === "duration") {
    const seconds = Math.round(value);
    return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
  }
  return number.format(value);
}

function Filter({ label, value, options, onChange, all }: {
  label: string; value: string; options: readonly KpiOption[]; onChange: (value: string) => void; all?: string;
}) {
  return (
    <label className={styles.field}>
      {label}
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {all && <option value="">{all}</option>}
        {value && !options.some((option) => option.value === value) && <option value={value}>{value}</option>}
        {options.map((option) => <option dir="auto" key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}

function Trend({ days }: { days: KpiDay[] }) {
  const [selected, setSelected] = useState("");
  const day = days.find((entry) => entry.date === selected) ?? days[days.length - 1];
  const x = (index: number) => days.length > 1 ? 12 + index * 576 / (days.length - 1) : 300;
  const selectedX = x(days.indexOf(day));
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeading}>
        <h3>Sessions, commandes et CA</h3>
        <Filter label="Jour" value={day.date} options={days.map(({ date }) => ({
          value: date, label: dayLabel.format(new Date(`${date}T12:00:00Z`)),
        }))} onChange={setSelected} />
      </div>
      <div className={styles.legend}>
        {series.map(({ key, label, color }) => (
          <span key={key}><i style={{ background: color }} />{label} <strong>{format(day[key], key === "gross" ? "money" : "count")}</strong></span>
        ))}
      </div>
      <svg className={styles.chart} viewBox="0 0 600 152" preserveAspectRatio="none" role="img" aria-label="Évolution quotidienne, échelle propre à chaque série">
        {[12, 54, 96, 138].map((y) => <line key={y} x1="12" x2="588" y1={y} y2={y} stroke="var(--border)" />)}
        <line x1={selectedX} x2={selectedX} y1="12" y2="138" stroke="var(--muted-foreground)" strokeDasharray="3 4" />
        {series.map(({ key, color }) => {
          const max = Math.max(1, ...days.map((entry) => entry[key]));
          const y = (value: number) => 138 - value / max * 126;
          return (
            <g key={key}>
              <polyline points={days.map((entry, i) => `${x(i)},${y(entry[key])}`).join(" ")} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              <circle cx={selectedX} cy={y(day[key])} r="3.5" fill={color} />
            </g>
          );
        })}
      </svg>
      <div className={styles.chartLabels}>
        <span>{dayLabel.format(new Date(days[0].date))}</span>
        <span>{dayLabel.format(new Date(days[days.length - 1].date))}</span>
      </div>
      <p className={styles.note}>Échelle propre à chaque série. Sélectionnez un jour pour lire les valeurs.</p>
    </section>
  );
}

function Ranking({ title, columns, rows }: {
  title: string; columns: string[]; rows: { key: string; label: string; values: ReactNode[] }[];
}) {
  return (
    <section className={styles.panel}>
      <h3>{title}</h3>
      {rows.length ? (
        <div className={styles.tableScroll + " admin-scroll-region"} role="region" aria-label={title} tabIndex={0}>
          <table>
            <thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
            <tbody>{rows.map(({ key, label, values }) => (
              <tr key={key}><th scope="row" dir="auto">{label}</th>{values.map((value, index) => <td key={columns[index + 1]}>{value}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      ) : <p className={styles.note}>Aucune donnée pour cette sélection.</p>}
    </section>
  );
}

function Distribution({ title, rows, total }: { title: string; rows: KpiReport["devices"]; total: number }) {
  return (
    <section className={styles.panel}>
      <h3>{title}</h3>
      <ul className={styles.distribution}>
        {rows.map(({ label, count }) => {
          const pct = total ? count * 100 / total : 0;
          return (
            <li key={label}>
              <div><span>{label}</span><strong>{format(count)} · {format(pct, "percent")}</strong></div>
              <span aria-hidden="true" className={styles.track}><i style={{ width: `${pct}%` }} /></span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Report({ report, segmented }: { report: KpiReport; segmented: boolean }) {
  return (
    <>
      <p className={styles.dates}>
        {moroccoDate.formatRange(new Date(report.current.start), new Date(report.current.end))}
        {" · Comparaison "}
        {moroccoDate.formatRange(new Date(report.previous.start), new Date(report.previous.end))}
        {" · Heure du Maroc"}
      </p>
      {KPI_GROUPS.map(({ title, metrics }, index) => (
        <section className={styles.block} key={title}>
          <h2>{title}</h2>
          <dl className={styles.cards}>
            {metrics.map(([key, label, unit]) => {
              const delta = report.deltas[key];
              return (
                <div className={styles.metric} key={key}>
                  <dt>{label}</dt>
                  <dd>{format(report.metrics[key], unit)}</dd>
                  {delta !== undefined && (
                    <dd className={styles.delta} data-direction={delta === null || delta === 0 ? "neutral" : delta > 0 ? "up" : "down"}>
                      {delta === null ? "N/A" : `${delta > 0 ? "+" : ""}${format(delta, "percent")}`}
                    </dd>
                  )}
                </div>
              );
            })}
          </dl>
          {index === 0 && <p className={styles.note}>Nouveaux selon la première visite connue. Engagement à partir de 10 s, 2 pages vues ou 1 commande. Temps calculé sur les sessions chronométrées.</p>}
          {index === 1 && <p className={styles.note}>Conversion calculée sur les sessions reliées à une commande. Clics WhatsApp comptés depuis l’ajout du suivi.</p>}
          {index === 2 && <p className={styles.note}>{segmented
            ? "Les dépenses Meta Ads ne sont pas ventilées selon ces filtres."
            : "Dépenses issues de Finance (« Meta Ads »). CPA et ROAS basés sur les commandes reliées à une session Meta payante."}</p>}
        </section>
      ))}
      <section className={styles.block}>
        <h2>Évolution et répartitions</h2>
        <Trend days={report.days} />
        <Ranking title="Top produits" columns={["Produit", "Vues", "Ajouts", "Commandes", "Conversion", "CA articles"]}
          rows={report.products.map((row) => ({
            key: row.value, label: row.label, values: [format(row.views), format(row.cartAdds), format(row.orders), format(row.conversion, "percent"), format(row.gross, "money")],
          }))} />
        <p className={styles.note}>CA articles avant remise et livraison. Le filtre Produit retient les commandes contenant cet article. Le filtre Ville utilise la ville de livraison des commandes reliées aux sessions.</p>
        <div className={styles.columns}>
          <Ranking title="Top sources" columns={["Source / Canal", "Sessions", "Commandes", "CA brut"]}
            rows={report.sources.map((row) => ({
              key: row.value, label: row.label, values: [format(row.sessions), format(row.orders), format(row.gross, "money")],
            }))} />
          <Ranking title="Top villes" columns={["Ville", "Commandes", "Confirmation", "CA brut"]}
            rows={report.cities.map((row) => ({
              key: row.value, label: row.label, values: [format(row.orders), format(row.confirmationRate, "percent"), format(row.gross, "money")],
            }))} />
          <Distribution title="Appareils" rows={report.devices} total={report.metrics.sessions ?? 0} />
          <Distribution title="Langues" rows={report.languages} total={report.metrics.sessions ?? 0} />
        </div>
      </section>
    </>
  );
}

function Dashboard() {
  const search = useSearchParams();
  const query = search.toString();
  const filters = parseKpiFilters(search);
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: KpiReport; error?: string }>();
  const [filterOptions, setFilterOptions] = useState<KpiReport["options"]>();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const requestKey = `${refresh}/${query}`;
  const isLoading = result?.key !== requestKey;
  const report = isLoading ? undefined : result.data;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await adminFetch(`${endpoint}?${query}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) {
          const details = await response.json().catch(() => null);
          throw new Error(details?.error || "Impossible de charger les KPIs.");
        }
        const data: KpiReport = await response.json();
        if (controller.signal.aborted) return;
        setResult({ key: requestKey, data });
        setFilterOptions(data.options);
      } catch (error) {
        if (!controller.signal.aborted) {
          setResult({ key: requestKey, error: error instanceof Error ? error.message : "Impossible de charger les KPIs." });
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [query, requestKey]);

  function change(key: keyof KpiFilters, value: string) {
    const params = new URLSearchParams(query);
    if (value) params.set(key, value);
    else params.delete(key);
    setExportError("");
    window.history.pushState(null, "", params.size ? `?${params.toString()}` : window.location.pathname);
  }

  async function exportCsv() {
    setExporting(true);
    setExportError("");
    try {
      const params = new URLSearchParams(query);
      params.set("format", "csv");
      const response = await adminFetch(`${endpoint}?${params}`, { cache: "no-store" });
      if (!response.ok || !response.headers.get("Content-Type")?.includes("text/csv")) throw new Error();
      const blob = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = blob;
      link.download = response.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] ?? "teflook-kpis.csv";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(blob), 1000);
    } catch {
      setExportError("Impossible d’exporter le CSV.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className={styles.dashboard} lang="fr" dir="ltr">
      <header className={styles.header}>
        <div>
          <Link href={ADMIN_FUNNEL_ANALYTICS_PATH}>Analytics / Tunnel de conversion</Link>
          <h1>KPIs &amp; Vue d’ensemble</h1>
        </div>
        <div className={styles.actions}>
          <button type="button" onClick={() => setRefresh((last) => last + 1)} disabled={isLoading}><RefreshCw size={16} aria-hidden="true" /> Actualiser</button>
          <button type="button" className={styles.export} onClick={() => void exportCsv()} disabled={!report || exporting}>
            <Download size={16} aria-hidden="true" /> {exporting ? "Export en cours…" : "Export CSV"}
          </button>
        </div>
      </header>
      <section aria-label="Filtres Analytics" className={styles.filters}>
        <div className={styles.filterGrid}>
          <Filter label="Période" value={filters.period} options={periodOptions} onChange={(value) => change("period", value)} />
          <Filter label="Langue" value={filters.locale} options={localeOptions} all="Toutes" onChange={(value) => change("locale", value)} />
          <Filter label="Appareil" value={filters.device} options={deviceOptions} all="Tous" onChange={(value) => change("device", value)} />
          <Filter label="Source / Canal" value={filters.source} options={filterOptions?.source ?? []} all="Tous" onChange={(value) => change("source", value)} />
          <Filter label="Produit" value={filters.product} options={filterOptions?.product ?? []} all="Tous" onChange={(value) => change("product", value)} />
          <Filter label="Ville" value={filters.city} options={filterOptions?.city ?? []} all="Toutes" onChange={(value) => change("city", value)} />
        </div>
        <button type="button" onClick={() => {
          setExportError("");
          window.history.pushState(null, "", window.location.pathname);
        }} disabled={!query}>Réinitialiser les filtres</button>
      </section>
      {exportError && <p role="alert" className={styles.error}>{exportError}</p>}
      <div aria-busy={isLoading}>
        {isLoading && <p role="status" className={styles.panel}>Chargement des KPIs…</p>}
        {!isLoading && result?.error && <p role="alert" className={styles.error}>{result.error}</p>}
        {report && <Report report={report} segmented={KPI_FILTERS.some((key) => Boolean(filters[key]))} />}
      </div>
    </div>
  );
}

export default function AnalyticsKpisPage() {
  return <Suspense fallback={<p role="status">Chargement des KPIs…</p>}><Dashboard /></Suspense>;
}
