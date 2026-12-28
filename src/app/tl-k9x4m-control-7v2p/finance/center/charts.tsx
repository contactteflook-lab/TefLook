import { CHART_METRICS, type ChartMetric, type FinanceCenterReport } from "./model";
import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type PointerEventHandler, type ReactNode, type RefObject } from "react";
import styles from "./center.module.css";

type BarDetails = { label: string; metric?: string; value: string; share?: string };
type ActiveBar = BarDetails & { id: string; trigger: HTMLButtonElement; mode: "hover" | "focus" | "pinned" };

export function CenterCharts({ report, locale, shown }: {
  report: FinanceCenterReport;
  locale: "fr" | "ar";
  shown: ChartMetric[];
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
  const dateLabel = new Intl.DateTimeFormat(numberLocale, { day: "numeric", month: "short", timeZone: "UTC" });
  const label = (day: string) => dateLabel.format(new Date(day + "T00:00:00Z"));
  const rangeLabel = (from: string, to: string) => from === to ? label(from) : label(from) + " – " + label(to);
  const axisNumber = new Intl.NumberFormat(numberLocale, { notation: "compact", maximumFractionDigits: 1 });
  const shareNumber = new Intl.NumberFormat(numberLocale, { style: "percent", maximumFractionDigits: 1 });
  const money = new Intl.NumberFormat(numberLocale, { style: "currency", currency: "MAD" });
  const unit = ar ? "درهم" : "MAD";
  const count = report.series.length;
  const labelsEvery = Math.ceil(count / 5);
  const width = Math.max(180, count * Math.max(16, Math.ceil(68 / labelsEvery)));
  const x = (index: number) => 100 * (index + 0.5) / count;
  const palette = ["#2E6F65", "#E7B84B", "#4C8F8B", "#8C6E58", "#758581"];

  function linePlot(labelledBy: string, lines: { name: string; color: string; values: number[] }[]) {
    const values = lines.flatMap((line) => line.values);
    const low = Math.min(0, ...values);
    const high = Math.max(low === 0 ? 1 : 0, ...values);
    const y = (value: number) => 4 + 92 * (high - value) / (high - low);
    return (
      <ChartPlot ticks={[high, (low + high) / 2, low]} width={width} formatTick={axisNumber.format}
        unit={unit} labelledBy={labelledBy}>
        <svg className={styles.linePlot} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <line x1="0" x2="100" y1={y(0)} y2={y(0)} stroke="var(--border)" vectorEffect="non-scaling-stroke" />
          {lines.map(({ name, color, values }) => (
            <polyline key={name} points={values.map((value, index) => x(index) + "," + y(value)).join(" ")}
              fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        {report.series.map((point, index) => (
          <div key={point.from} className={styles.chartColumn}>
            <button {...barProps(labelledBy + point.from, {
              label: rangeLabel(point.from, point.to),
              value: lines.map(({ name, values }) => name + " · " + money.format(values[index])).join(" / "),
            }, styles.linePoint)}>
              {lines.map(({ name, color, values }) => (
                <i key={name} aria-hidden="true" style={{ top: y(values[index]) + "%", background: color }} />
              ))}
            </button>
            <small aria-hidden="true">{index % labelsEvery === 0 ? label(point.from) : ""}</small>
          </div>
        ))}
      </ChartPlot>
    );
  }

  let balance = 0;
  const cashFlow = report.series.map(({ net }) => {
    balance += Math.round(net * 100);
    return balance / 100;
  });
  const trend = CHART_METRICS.filter(([key]) => shown.includes(key)).map(([key, fr, arabic, color]) => ({
    name: ar ? arabic : fr, color, values: report.series.map((point) => point[key]),
  }));

  return (
    <div className={styles.chartGrid} data-rtl={ar || undefined}>
      <section className={styles.panel} aria-labelledby="finance-flow-title">
        <div className={styles.toolbar}>
          <h2 id="finance-flow-title">{ar ? "مسار التدفق النقدي" : "Trajectoire de trésorerie"}</h2>
          <strong><bdi>{money.format(report.net)}</bdi></strong>
        </div>
        <p className={styles.subtle}>{ar ? "الإيرادات ناقص المصاريف، تراكميًا" : "Cumul des revenus moins les charges"}</p>
        {linePlot("finance-flow-title", [{
          name: ar ? "صافي التدفق التراكمي" : "Flux net cumulé", color: "#2E6F65", values: cashFlow,
        }])}
      </section>

      <section className={styles.panel} aria-labelledby="finance-breakdown-title">
        <div className={styles.toolbar}>
          <h2 id="finance-breakdown-title">{ar ? "توزيع المصاريف" : "Répartition des charges"}</h2>
          <strong><bdi>{money.format(report.charges)}</bdi></strong>
        </div>
        {report.charges === 0 ? <p className={styles.subtle}>{ar ? "لا توجد مصاريف لهذا الاختيار." : "Aucune charge pour cette sélection."}</p> :
          <ul className={styles.breakdown}>
            {report.breakdown.filter(({ amount }) => amount > 0).map(({ id, name, name_ar, amount }, index) => {
              const label = ar ? name_ar || name : name;
              const value = money.format(amount);
              const share = amount / report.charges;
              return (
                <li key={id}>
                  <div><bdi>{label}</bdi><bdi>{value}</bdi></div>
                  <button {...barProps(id, { label, value, share: shareNumber.format(share) }, styles.trackButton)}>
                    <span className={styles.track} aria-hidden="true">
                      <i style={{ backgroundColor: palette[index % palette.length], width: (share * 100) + "%" }} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>}
      </section>

      <section className={styles.panel + " " + styles.trend} aria-labelledby="finance-trend-title">
        <div className={styles.toolbar}>
          <h2 id="finance-trend-title">{ar ? "تطور صافي الربح" : "Évolution du bénéfice net"}</h2>
          <p className={styles.subtle}>{rangeLabel(report.range.date_from, report.range.date_to)}</p>
        </div>
        {trend.length ? (
          <>
            <ul className={styles.legend}>
              {trend.map(({ name, color }) => <li key={name}><i style={{ backgroundColor: color }} /> {name}</li>)}
            </ul>
            {linePlot("finance-trend-title", trend)}
          </>
        ) : <p className={styles.subtle}>{ar ? "اختر مؤشرًا لعرض المنحنى." : "Sélectionnez un indicateur pour afficher sa courbe."}</p>}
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

    const bar = trigger.classList.contains(styles.linePoint) ? trigger : trigger.firstElementChild ?? trigger;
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
        {ticks.map((tick, index) => <bdi key={index}>{formatTick(tick)} {unit}</bdi>)}
      </div>
      <div className={styles.chartScroll + " admin-scroll-region"} role="region" aria-labelledby={labelledBy} tabIndex={0}>
        <div className={styles.plot} style={{ minInlineSize: width }}>{children}</div>
      </div>
    </div>
  );
}
