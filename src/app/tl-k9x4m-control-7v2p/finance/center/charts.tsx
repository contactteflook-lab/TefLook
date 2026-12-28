import { CHARGE_GROUPS, type FinanceCenterReport } from "./model";
import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type PointerEventHandler, type ReactNode, type RefObject } from "react";
import styles from "./center.module.css";

type BarDetails = { label: string; metric?: string; value: string; share?: string };
type ActiveBar = BarDetails & { id: string; trigger: HTMLButtonElement; mode: "hover" | "focus" | "pinned" };

export function CenterCharts({ report, locale }: {
  report: FinanceCenterReport;
  locale: "fr" | "ar";
}) {
  const [active, setActive] = useState<ActiveBar | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!active) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !active.trigger.contains(event.target) && !tooltipRef.current?.contains(event.target)) {
        setActive(null);
      }
    };
    const dismissWithEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActive(null);
    };
    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("keydown", dismissWithEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside, true);
      document.removeEventListener("keydown", dismissWithEscape);
    };
  }, [active]);

  function barProps(id: string, details: BarDetails, className: string) {
    return {
      type: "button",
      className: styles.barTrigger + " " + className,
      "aria-label": [details.label, details.metric, details.value, details.share].filter(Boolean).join(" · "),
      "data-active": active?.id === id || undefined,
      onPointerEnter: ({ currentTarget: trigger, pointerType }) => {
        if (pointerType === "mouse") {
          setActive((current) => current?.trigger === trigger ? current : { ...details, id, trigger, mode: "hover" });
        }
      },
      onPointerLeave: ({ currentTarget: trigger, relatedTarget }) => {
        if (relatedTarget instanceof Node && tooltipRef.current?.contains(relatedTarget)) return;
        setActive((current) => current?.trigger === trigger && current.mode === "hover" ? null : current);
      },
      onFocus: ({ currentTarget: trigger }) => {
        if (trigger.matches(":focus-visible")) setActive({ ...details, id, trigger, mode: "focus" });
      },
      onBlur: ({ currentTarget: trigger }) => {
        setActive((current) => current?.trigger === trigger && current.mode === "focus" ? null : current);
      },
      onClick: ({ currentTarget: trigger }) => {
        setActive((current) => current?.trigger === trigger && current.mode === "pinned"
          ? null
          : { ...details, id, trigger, mode: "pinned" });
      },
    } satisfies ButtonHTMLAttributes<HTMLButtonElement> & { "data-active": boolean | undefined };
  }

  const ar = locale === "ar";
  const numberLocale = ar ? "ar-MA" : "fr-MA";
  const dateLabel = new Intl.DateTimeFormat(numberLocale, {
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
  const axisNumber = new Intl.NumberFormat(numberLocale, {
    notation: "compact", maximumFractionDigits: 1,
  });
  const shareNumber = new Intl.NumberFormat(numberLocale, { style: "percent", maximumFractionDigits: 1 });
  const money = new Intl.NumberFormat(ar ? numberLocale : "fr-FR", { style: "currency", currency: "MAD" });
  const barValue = (amount: number) => Number.isFinite(amount) ? money.format(amount) : "—";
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
        <ChartPlot ticks={[scale, scale / 2, 0]} width={Math.max(plotWidth, count * 50)} formatTick={axisNumber.format}
          unit={unit} labelledBy="finance-flow-title">
          {report.series.map((point, index) => {
            const period = rangeLabel(point.from, point.to);
            return (
              <div key={point.from} className={styles.chartColumn}>
                <div className={styles.barPair}>
                  <button {...barProps("revenue-" + point.from, { label: period, metric: revenue, value: barValue(point.revenue) }, styles.pairedBar)}>
                    <i aria-hidden="true" className={styles.revenue} style={{ height: (point.revenue / scale * 100) + "%" }} />
                  </button>
                  <button {...barProps("charges-" + point.from, { label: period, metric: charges, value: barValue(point.charges) }, styles.pairedBar)}>
                    <i aria-hidden="true" className={styles.charges} style={{ height: (point.charges / scale * 100) + "%" }} />
                  </button>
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
          {CHARGE_GROUPS.map(([id, fr, arabic, color]) => {
            const amount = report.breakdown[id];
            const label = ar ? arabic : fr;
            const value = barValue(amount);
            const share = Number.isFinite(report.charges) && report.charges !== 0 && Number.isFinite(amount)
              ? amount / report.charges
              : null;
            return (
              <li key={id}>
                <div><span>{label}</span><bdi>{value}</bdi></div>
                <button {...barProps(id, { label, value, share: share === null ? undefined : shareNumber.format(share) }, styles.trackButton)}>
                  <span className={styles.track} aria-hidden="true">
                    <i style={{ backgroundColor: color, width: ((share ?? 0) * 100) + "%" }} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className={styles.panel + " " + styles.trend} aria-labelledby="finance-trend-title">
        <div className={styles.toolbar}>
          <h2 id="finance-trend-title">{ar ? "تطور صافي الربح" : "Évolution du bénéfice net"}</h2>
          <p className={styles.subtle}>{rangeLabel(first.from, last.to)}</p>
        </div>
        <ChartPlot ticks={[netScale, 0, -netScale]} width={Math.max(plotWidth, count * 26)} formatTick={axisNumber.format}
          unit={unit} labelledBy="finance-trend-title">
          {report.series.map((point, index) => {
            const period = rangeLabel(point.from, point.to);
            return (
              <div key={point.from} className={styles.chartColumn}>
                <button {...barProps("net-" + point.from, { label: period, metric: net, value: barValue(point.net) }, styles.netPlot)}>
                  <i aria-hidden="true" className={point.net < 0 ? styles.negative : styles.positive}
                    style={{ height: (Math.abs(point.net) / netScale * 50) + "%" }} />
                </button>
                <small aria-hidden="true">{index % labelsEvery === 0 ? label(point.from) : ""}</small>
              </div>
            );
          })}
        </ChartPlot>
      </section>
      {active && <ChartTooltip active={active} tooltipRef={tooltipRef} onPointerLeave={(event) => {
        if (event.relatedTarget instanceof Node && active.trigger.contains(event.relatedTarget)) return;
        setActive((current) => current === active && current.mode === "hover" ? null : current);
      }} />}
    </div>
  );
}

function ChartTooltip({ active, tooltipRef, onPointerLeave }: {
  active: ActiveBar;
  tooltipRef: RefObject<HTMLDivElement | null>;
  onPointerLeave: PointerEventHandler<HTMLDivElement>;
}) {
  const { trigger } = active;
  useLayoutEffect(() => {
    const tooltip = tooltipRef.current;
    if (!tooltip) return;
    if (typeof tooltip.showPopover === "function" && !tooltip.matches(":popover-open")) tooltip.showPopover();

    const bar = trigger.firstElementChild ?? trigger;
    const scrollRegion = trigger.closest("." + styles.chartScroll);
    const viewport = window.visualViewport;
    const position = () => {
      const padding = 8;
      const viewportLeft = viewport?.offsetLeft ?? 0;
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportWidth = viewport?.width ?? document.documentElement.clientWidth;
      const viewportHeight = viewport?.height ?? document.documentElement.clientHeight;
      const minX = viewportLeft + padding;
      const minY = viewportTop + padding;
      const maxX = viewportLeft + viewportWidth - padding;
      const maxY = viewportTop + viewportHeight - padding;
      tooltip.style.maxWidth = Math.min(288, viewportWidth - padding * 2) + "px";
      tooltip.style.maxHeight = viewportHeight - padding * 2 + "px";

      const bounds = bar.getBoundingClientRect();
      const scrollBounds = scrollRegion?.getBoundingClientRect();
      const visibleLeft = Math.max(bounds.left, viewportLeft, scrollBounds?.left ?? 0);
      const visibleRight = Math.min(bounds.right, viewportLeft + viewportWidth, scrollBounds?.right ?? Infinity);
      const isVisible = visibleLeft < visibleRight && bounds.bottom >= viewportTop && bounds.top <= viewportTop + viewportHeight;
      tooltip.style.visibility = isVisible ? "visible" : "hidden";
      if (!isVisible) return;

      const { width, height } = tooltip.getBoundingClientRect();
      const left = (visibleLeft + visibleRight - width) / 2;
      const above = bounds.top - height;
      const top = above >= minY || bounds.bottom + height > maxY ? above : bounds.bottom;
      tooltip.style.left = Math.max(minX, Math.min(left, maxX - width)) + "px";
      tooltip.style.top = Math.max(minY, Math.min(top, maxY - height)) + "px";
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(trigger);
    observer.observe(tooltip);
    if (scrollRegion) observer.observe(scrollRegion);
    window.addEventListener("scroll", position, { capture: true, passive: true });
    window.addEventListener("resize", position);
    viewport?.addEventListener("scroll", position);
    viewport?.addEventListener("resize", position);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", position);
      viewport?.removeEventListener("scroll", position);
      viewport?.removeEventListener("resize", position);
    };
  }, [trigger, tooltipRef]);

  return (
    <div ref={tooltipRef} popover="manual" className={styles.chartTooltip}
      data-hoverable={active.mode === "hover" || undefined} onPointerLeave={onPointerLeave} aria-hidden="true">
      <div className={styles.chartTooltipContent}>
        <strong><bdi>{active.label}</bdi></strong>
        {active.metric && <span>{active.metric}</span>}
        <bdi className={styles.chartTooltipValue}>{active.value}</bdi>
        {active.share && <bdi>{active.share}</bdi>}
      </div>
    </div>
  );
}

function ChartPlot({ ticks, width, formatTick, unit, labelledBy, children }: {
  ticks: number[];
  width: number;
  formatTick: (value: number) => string;
  unit: string;
  labelledBy: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.chartFrame}>
      <div className={styles.chartAxis} aria-hidden="true">
        {ticks.map((tick) => <bdi key={tick}>{formatTick(tick)} {unit}</bdi>)}
      </div>
      <div className={styles.chartScroll + " admin-scroll-region"} role="region" aria-labelledby={labelledBy} tabIndex={0}>
        <div className={styles.plot} style={{ minInlineSize: width }}>{children}</div>
      </div>
    </div>
  );
}
