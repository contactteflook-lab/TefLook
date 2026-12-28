import { CHARGE_GROUPS, type FinanceCenterReport } from "./model";
import type { ReactNode } from "react";
import styles from "./center.module.css";

export function CenterCharts({ report, locale, formatMoney }: {
  report: FinanceCenterReport;
  locale: "fr" | "ar";
  formatMoney: (amount: number) => string;
}) {
  const ar = locale === "ar";
  const dateLabel = new Intl.DateTimeFormat(ar ? "ar-MA" : "fr-MA", {
    day: "numeric", month: "short", timeZone: "UTC",
  });
  const label = (day: string) => dateLabel.format(new Date(day + "T00:00:00Z"));
  const rangeLabel = (from: string, to: string) => from === to ? label(from) : label(from) + " – " + label(to);
  const revenue = ar ? "الإيرادات" : "Revenus";
  const charges = ar ? "المصاريف" : "Charges";
  const net = ar ? "صافي الربح" : "Bénéfice net";
  const count = report.series.length;
  if (count === 0) return null;
  const scale = Math.max(1, ...report.series.flatMap((point) => [point.revenue, point.charges]));
  const netScale = Math.max(1, ...report.series.map((point) => Math.abs(point.net)));
  const labelsEvery = Math.ceil(count / 5);
  const plotWidth = Math.max(180, count * Math.max(12, Math.ceil(68 / labelsEvery)) + 36);
  const axisNumber = new Intl.NumberFormat(ar ? "ar-MA" : "fr-MA", {
    notation: "compact", maximumFractionDigits: 1,
  });
  const unit = ar ? "درهم" : "MAD";
  const first = report.series[0];
  const last = report.series[report.series.length - 1];

  return (
    <div className={styles.chartGrid}>
      <section className={styles.panel} aria-labelledby="finance-flow-title">
        <h2 id="finance-flow-title">{ar ? "الإيرادات مقابل المصاريف" : "Revenus vs charges"}</h2>
        <ul className={styles.legend}>
          <li><i className={styles.revenue} /> {revenue}</li>
          <li><i className={styles.charges} /> {charges}</li>
        </ul>
        <ChartPlot ticks={[scale, scale / 2, 0]} width={plotWidth} formatTick={axisNumber.format} unit={unit}>
          {report.series.map((point, index) => {
            const text = rangeLabel(point.from, point.to) + " · " + revenue + " " + formatMoney(point.revenue)
              + " · " + charges + " " + formatMoney(point.charges);
            return (
              <div key={point.from} className={styles.chartColumn} tabIndex={0} title={text} aria-label={text}>
                <div className={styles.barPair} aria-hidden="true">
                  <i className={styles.revenue} style={{ height: (point.revenue / scale * 100) + "%" }} />
                  <i className={styles.charges} style={{ height: (point.charges / scale * 100) + "%" }} />
                </div>
                <small aria-hidden="true">{index % labelsEvery === 0 ? label(point.from) : ""}</small>
              </div>
            );
          })}
        </ChartPlot>
      </section>

      <section className={styles.panel} aria-labelledby="finance-breakdown-title">
        <h2 id="finance-breakdown-title">{ar ? "توزيع المصاريف" : "Répartition des charges"}</h2>
        <ul className={styles.breakdown}>
          {CHARGE_GROUPS.map(([id, fr, arabic, color]) => (
            <li key={id}>
              <div><span>{ar ? arabic : fr}</span><bdi>{formatMoney(report.breakdown[id])}</bdi></div>
              <div className={styles.track} aria-hidden="true">
                <i style={{ backgroundColor: color, width: (report.charges ? report.breakdown[id] / report.charges * 100 : 0) + "%" }} />
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.panel + " " + styles.trend} aria-labelledby="finance-trend-title">
        <div className={styles.toolbar}>
          <h2 id="finance-trend-title">{ar ? "تطور صافي الربح" : "Évolution du bénéfice net"}</h2>
          <p className={styles.subtle}>{rangeLabel(first.from, last.to)}</p>
        </div>
        <ChartPlot ticks={[netScale, 0, -netScale]} width={plotWidth} formatTick={axisNumber.format} unit={unit}>
          {report.series.map((point, index) => {
            const text = rangeLabel(point.from, point.to) + " · " + net + " " + formatMoney(point.net);
            return (
              <div key={point.from} className={styles.chartColumn} tabIndex={0} title={text} aria-label={text}>
                <div className={styles.netPlot} aria-hidden="true">
                  <i className={point.net < 0 ? styles.negative : styles.positive}
                    style={{ height: (Math.abs(point.net) / netScale * 50) + "%" }} />
                </div>
                <small aria-hidden="true">{index % labelsEvery === 0 ? label(point.from) : ""}</small>
              </div>
            );
          })}
        </ChartPlot>
      </section>
    </div>
  );
}

function ChartPlot({ ticks, width, formatTick, unit, children }: {
  ticks: number[];
  width: number;
  formatTick: (value: number) => string;
  unit: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.chartFrame}>
      <div className={styles.chartAxis} aria-hidden="true">
        {ticks.map((tick) => <bdi key={tick}>{formatTick(tick)} {unit}</bdi>)}
      </div>
      <div className={styles.chartScroll + " admin-scroll-region"} role="region" aria-label="Graphique financier" tabIndex={0}>
        <div className={styles.plot} style={{ minInlineSize: width }}>{children}</div>
      </div>
    </div>
  );
}
