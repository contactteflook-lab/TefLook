"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowDownLeft, ArrowUpRight, ChartNoAxesCombined, Download, Plus, Wallet } from "lucide-react";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { useTefLookLanguage } from "@/lib/teflook-language";
import { casablancaDay } from "../model";
import {
  CENTER_PERIODS, CHARGE_TYPES, CHART_METRICS, centerRange, validDay,
  type CenterPeriod, type ChargeFilter, type ChartMetric, type DateRange, type FinanceCenterData, type Transaction,
} from "./model";
import { TransactionDialog, Transactions, downloadCsv, type TransactionAction } from "./transactions";
import { buildFinanceCenter } from "./report";
import { loadLedger } from "./ledger";
import { CenterCharts } from "./charts";
import styles from "./center.module.css";

type State = { key: string; data: FinanceCenterData } | { key: string; error: string };

export default function FinanceCenterPage() {
  const { locale, direction } = useTefLookLanguage();
  const ar = locale === "ar";
  const t = (fr: string, arabic: string) => ar ? arabic : fr;
  const { permissions, isSuperAdmin } = useAdminPermissions();
  const canEdit = isSuperAdmin || permissions.orders.edit || permissions.funnel_analytics.edit;
  const [period, setPeriod] = useState<CenterPeriod>("30d");
  const [range, setRange] = useState(() => centerRange("30d"));
  const [custom, setCustom] = useState(range);
  const [tab, setTab] = useState<"overview" | "transactions">("overview");
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<State | null>(null);
  const [dateError, setDateError] = useState(false);
  const [action, setAction] = useState<{ transaction: TransactionAction; data: FinanceCenterData } | null>(null);
  const [notice, setNotice] = useState("");
  const [chargeFilter, setChargeFilter] = useState<ChargeFilter>("both");
  const [shown, setShown] = useState<ChartMetric[]>(() => CHART_METRICS.map(([metric]) => metric));
  const key = range.date_from + "/" + range.date_to + "#" + revision;
  const current = state?.key === key ? state : null;
  const ledger = current && "data" in current ? current.data : null;
  const report = ledger ? buildFinanceCenter(range, ledger, tab === "overview" ? chargeFilter : "both") : null;
  const money = new Intl.NumberFormat(ar ? "ar-MA" : "fr-MA", { style: "currency", currency: "MAD" });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const formatMoney = (amount: number | null) => amount === null ? "—" : money.format(amount);
  const date = new Intl.DateTimeFormat(ar ? "ar-MA" : "fr-MA", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });
  const formatDate = (day: string) => date.format(new Date(day + "T00:00:00Z"));

  useEffect(() => {
    const controller = new AbortController();
    loadLedger(range, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ key, data });
      }).catch((error) => {
        if (!controller.signal.aborted) setState({ key, error: error instanceof Error ? error.message : "" });
      });
    return () => controller.abort();
  }, [key, range]);

  function changePeriod(next: CenterPeriod) {
    setPeriod(next);
    setDateError(false);
    setNotice("");
    if (next === "custom") setCustom(range);
    else setRange(centerRange(next));
  }

  function applyCustom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validDay(custom.date_from) || !validDay(custom.date_to) || custom.date_from > custom.date_to) {
      setDateError(true);
      return;
    }
    setDateError(false);
    setNotice("");
    setRange(custom);
  }

  function openTransaction(kind: "edit" | "delete", entry: Transaction) {
    if (!ledger) return;
    setNotice("");
    setAction({ transaction: { kind, entry }, data: ledger });
  }

  return (
    <div lang={locale} dir={direction} className={styles.center}>
      <header className={styles.hero}>
        <div>
          <h1>{t("Finance Center", "المركز المالي")}</h1>
          <p>{t("Revenus des commandes, charges et rentabilité en MAD", "إيرادات الطلبات والمصاريف والربحية بالدرهم المغربي")}</p>
        </div>
      </header>

      <section aria-labelledby="finance-period" className={styles.panel}>
        <div className={styles.periodHeading}>
          <h2 id="finance-period">{t("Période", "الفترة")}</h2>
          <p className={styles.subtle}><bdi>{formatDate(range.date_from)}</bdi> {t("au", "إلى")} <bdi>{formatDate(range.date_to)}</bdi></p>
        </div>
        <div role="group" aria-label={t("Filtres de date", "تصفية حسب التاريخ")} className={styles.controls}>
          {CENTER_PERIODS.map(([value, fr, arabic]) => (
            <button type="button" key={value} aria-pressed={period === value} className={styles.control}
              title={value === "season" ? t("Trimestre civil en cours", "الربع الميلادي الحالي") : undefined}
              onClick={() => changePeriod(value)}>{t(fr, arabic)}</button>
          ))}
        </div>
        {period === "custom" && (
          <form className={styles.custom} onSubmit={applyCustom}>
            <label>{t("Du", "من")} <input type="date" name="date_from" required value={custom.date_from}
              max={custom.date_to || undefined} onChange={(event) => setCustom({ ...custom, date_from: event.target.value })} /></label>
            <label>{t("Au", "إلى")} <input type="date" name="date_to" required value={custom.date_to}
              min={custom.date_from || undefined} onChange={(event) => setCustom({ ...custom, date_to: event.target.value })} /></label>
            <button type="submit" className={styles.primary}>{t("Appliquer", "تطبيق")}</button>
            {dateError && <p role="alert">{t("Vérifiez les dates sélectionnées.", "تحقق من التواريخ المحددة.")}</p>}
          </form>
        )}
      </section>

      <div className={styles.viewBar}>
        <nav className={styles.tabs} aria-label={t("Vues financières", "العروض المالية")}>
          <button type="button" aria-pressed={tab === "overview"} onClick={() => setTab("overview")}>{t("Aperçu", "نظرة عامة")}</button>
          <button type="button" aria-pressed={tab === "transactions"} onClick={() => setTab("transactions")}>{t("Transactions", "المعاملات")}</button>
        </nav>
        {tab === "transactions" && report && (
          <div className={styles.controls}>
            <button type="button" className={styles.control} onClick={() => downloadCsv(report, locale)}>
              <Download size={16} aria-hidden="true" /> {t("Exporter CSV", "تصدير CSV")}
            </button>
            {canEdit && ledger && <button type="button" className={styles.primary} onClick={() => {
              setNotice("");
              setAction({ transaction: { kind: "add" }, data: ledger });
            }}>
              <Plus size={16} aria-hidden="true" /> {t("Ajouter une transaction", "إضافة معاملة")}
            </button>}
          </div>
        )}
      </div>

      {ledger?.localScope && <p role="status" className={styles.panel}>{t("Mode local. Les modifications du Centre sont enregistrées dans ce navigateur pour votre compte.",
        "الوضع المحلي. تُحفظ تغييرات المركز في هذا المتصفح لحسابك.")}</p>}
      {notice && <p role="status" className={styles.notice}>{notice}</p>}
      {!current && <p role="status" className={styles.panel}>{t("Chargement de la période…", "جارٍ تحميل بيانات الفترة…")}</p>}
      {current && "error" in current && (
        <div className={styles.panel}>
          <p role="alert">{ar ? "تعذر تحميل البيانات المالية." : current.error || "Données financières indisponibles."}</p>
          <button type="button" className={styles.control} onClick={() => setRevision((value) => value + 1)}>{t("Réessayer", "إعادة المحاولة")}</button>
        </div>
      )}
      {report && tab === "overview" && (
        <>
          <section className={styles.panel + " " + styles.overviewFilters} aria-label={t("Filtres de l’aperçu", "عوامل تصفية النظرة العامة")}>
            <fieldset>
              <legend>{t("Afficher", "عرض")}</legend>
              <div className={styles.controls}>
                <button type="button" className={styles.control}
                  aria-pressed={shown.length === CHART_METRICS.length ? true : shown.length > 0 ? "mixed" : false}
                  onClick={() => setShown(shown.length === CHART_METRICS.length ? [] : CHART_METRICS.map(([metric]) => metric))}>
                  {t("Tout sélectionner", "تحديد الكل")}
                </button>
                {CHART_METRICS.map(([metric, fr, arabic, color]) => (
                  <button type="button" key={metric} className={styles.control} aria-pressed={shown.includes(metric)}
                    onClick={() => setShown((current) => current.includes(metric) ? current.filter((item) => item !== metric) : [...current, metric])}>
                    <i className={styles.metricSwatch} style={{ backgroundColor: color }} aria-hidden="true" />{t(fr, arabic)}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>{t("Type de charges", "نوع المصاريف")}</legend>
              <div className={styles.controls}>
                {CHARGE_TYPES.map(([value, fr, arabic]) => (
                  <button type="button" key={value} className={styles.control} aria-pressed={chargeFilter === value}
                    onClick={() => setChargeFilter(value)}>{t(fr, arabic)}</button>
                ))}
              </div>
            </fieldset>
          </section>
          <dl className={styles.metrics}>
            {[
              { label: t("Revenu total", "إجمالي الإيرادات"), value: formatMoney(report.revenue), detail: t("Commandes livrées et revenus manuels", "الطلبات المسلّمة والإيرادات اليدوية"), Icon: ArrowUpRight },
              { label: t("Charges totales", "إجمالي المصاريف"), value: formatMoney(report.charges), detail: t("Charges saisies et coûts opérationnels", "المصاريف المسجلة وتكاليف التشغيل"), Icon: ArrowDownLeft },
              { label: t("Bénéfice net", "صافي الربح"), value: formatMoney(report.net), detail: report.margin === null ? t("Marge nette · —", "صافي الهامش · —") : t("Marge nette · ", "صافي الهامش · ") + percent.format(report.margin), Icon: Wallet },
              { label: t("Panier moyen", "متوسط قيمة الطلب"), value: formatMoney(report.aov), detail: t("Par commande livrée", "لكل طلب مسلّم"), Icon: ChartNoAxesCombined },
            ].map(({ Icon, label, value, detail }) => (
              <div key={label} className={styles.metric}>
                <dt><Icon size={17} aria-hidden="true" /> {label}</dt>
                <dd><bdi>{value}</bdi></dd>
                <dd className={styles.metricDetail}>{detail}</dd>
              </div>
            ))}
          </dl>
          <CenterCharts key={locale + key + chargeFilter + shown.join()} report={report} locale={locale} shown={shown} />
          <ul className={styles.footnotes}>
            <li>{t("Les commandes livrées sont comptabilisées à la date de commande au Maroc, sauf date ajustée dans le journal.",
              "تُحتسب الطلبات المسلّمة حسب تاريخ الطلب في المغرب، ويمكن تعديل التاريخ في السجل.")}</li>
            {report.estimatedDelivery && <li>{t("Livraison estimée à 35 MAD par colis livré et 15 MAD par retour en l’absence de charge de livraison saisie sur la période.",
              "قُدّرت تكلفة التوصيل بـ35 درهمًا لكل طرد مسلّم و15 درهمًا لكل طرد مرتجع عند غياب مصاريف توصيل مسجلة للفترة.")}</li>}
            {report.missingCosts > 0 && <li>{t(
              report.missingCosts + " commande(s) ont des coûts produits manquants. Le bénéfice peut être surestimé.",
              "تكاليف المنتجات ناقصة في " + report.missingCosts + " من الطلبات. قد يكون الربح محسوبًا بأكثر من قيمته."
            )}</li>}
          </ul>
        </>
      )}
      {report && tab === "transactions" && <Transactions key={key} report={report} locale={locale} canEdit={canEdit}
        formatMoney={formatMoney} formatDate={formatDate} onAction={openTransaction} />}
      {action && canEdit && <TransactionDialog action={action.transaction} ledger={action.data} locale={locale} date={defaultTransactionDay(range)}
        onCategoryChanged={() => setRevision((value) => value + 1)}
        onClose={() => setAction(null)} onSaved={(message) => {
          setAction(null);
          setNotice(message);
          setRevision((value) => value + 1);
        }} />}
    </div>
  );
}

function defaultTransactionDay(range: DateRange) {
  const today = casablancaDay();
  return today < range.date_from ? range.date_from : today > range.date_to ? range.date_to : today;
}
