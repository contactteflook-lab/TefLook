"use client";

import { useState } from "react";
import { isoMarkets, type Run } from "@/lib/market-lab/contracts";
import { post, request } from "./client-api";
import { message, type Translate } from "./locale";
import type { SectionId } from "./sections";
import styles from "./market-lab.module.css";

type Country = typeof isoMarkets[number];
type Action = (operation: () => Promise<string>, refresh?: boolean) => Promise<void>;

function runLabel(t: Translate, status: Run["status"]) {
  const labels = {
    running: t("En cours", "جارٍ التنفيذ"),
    completed: t("Terminé", "مكتمل"),
    partial: t("Partiel", "جزئي"),
    failed: t("Échec", "فشل"),
  };
  return labels[status];
}

export default function Operations({ section, t, busy, scan, history, act, ready, api }: {
  section: SectionId; t: Translate; busy: boolean; scan: boolean; history: Run[]; act: Action; ready: boolean; api: string;
}) {
  const [query, setQuery] = useState("");
  const [niche, setNiche] = useState("TefLook");
  const [countries, setCountries] = useState<Country[]>([section === "china" ? "CN" : "MA"]);
  return <>
    {scan && <form className={styles.form} onSubmit={(event) => {
      event.preventDefault();
      void act(async () => {
        const result = await post<Pick<Run, "status" | "inserted">>(`${api}/scan?section=${section}`, { query, markets: countries, niche });
        return `${runLabel(t, result.status)} · ${t(`${result.inserted} nouveau(x) relevé(s)`, `${result.inserted} من السجلات الجديدة`)}`;
      });
    }}>
      <div className={styles.formGrid}>
        <label>{t("Sujet du scan", "موضوع المسح")}
          <input required minLength={2} maxLength={200} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={
            section === "persona" ? "@compte, #hashtag" : section === "traffic" ? "example.com" : undefined
          } />
        </label>
        {section === "china" && <label>{t("Niche", "المجال")}
          <input required maxLength={120} value={niche} onChange={(event) => setNiche(event.target.value)} />
        </label>}
        <fieldset className={styles.countries}>
          <legend>{t("Pays ciblés (1 à 3)", "البلدان المستهدفة (من 1 إلى 3)")}</legend>
          {isoMarkets.map((country) => <label key={country}>
            <input type="checkbox" checked={countries.includes(country)}
              disabled={countries.includes(country) ? countries.length === 1 : countries.length === 3}
              onChange={() => setCountries((list) => list.includes(country) ? list.filter((item) => item !== country) : [...list, country])} />
            {country}
          </label>)}
        </fieldset>
      </div>
      <button className={styles.primary} disabled={busy || query.trim().length < 2} type="submit">
        {t("Lancer un scan", "ابدأ المسح")}
      </button>
    </form>}
    {ready && <details className={styles.form} open={history[0]?.status === "failed" || history[0]?.status === "partial" ? true : undefined}>
      <summary>{t("Historique des runs", "سجل عمليات المسح")}</summary>
      {!history.length && <p>{t("Aucun run enregistré.", "لم تُسجّل أي عملية مسح.")}</p>}
      <ul className={styles.history}>
        {history.map((run) => <li key={run.id}>
          <bdi>{new Date(run.started_at).toLocaleString(t("fr-MA", "ar-MA"))}</bdi>
          {" · "}{run.query}{" · "}{runLabel(t, run.status)}
          {" · "}{run.trigger === "scheduled" ? t("Planifié", "مجدول") : run.trigger === "instagram" ? "Instagram" : t("Manuel", "يدوي")}
          {" · "}{t(`${run.inserted} ajouté(s)`, `أضيف ${run.inserted}`)}
          {run.details.length > 0 && <ul>{run.details.map((detail) => <li key={detail.source}>
            {detail.source}{" · "}{detail.state === "cached" ? t("Cache", "ذاكرة مؤقتة")
              : detail.state === "live" ? t("Collecte réussie", "نجح الجمع")
                : detail.state === "limited" ? t("Limite de requêtes", "حد الطلبات") : t("Erreur", "خطأ")}
            {detail.count !== undefined && ` · ${detail.count}`}
            {detail.code && ` · ${message(t, detail.code)}`}
          </li>)}</ul>}
        </li>)}
      </ul>
    </details>}
    {section === "persona" && <InstagramControls t={t} busy={busy} act={act} api={api} />}
  </>;
}

async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

function InstagramControls({ t, busy, act, api }: { t: Translate; busy: boolean; act: Action; api: string }) {
  const [copyFallback, setCopyFallback] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  return <details className={styles.form}>
    <summary>{t("Ingestion Instagram · Extension / Scraper", "استيراد إنستغرام · إضافة أو أداة جمع")}</summary>
    <p>{t("Envoyez le JSON avec Authorization: Bearer <token>. Le jeton d’extension expire après 24 h et remplace votre précédent jeton.", "أرسل JSON مع ترويسة Authorization: Bearer <token>. تنتهي صلاحية رمز الإضافة خلال 24 ساعة ويحلّ محلّ رمزك السابق.")}</p>
    <p dir="ltr"><code>POST /api/market-lab/instagram</code></p>
    <div className={styles.actions}>
      <button className={styles.button} onClick={async () => {
        const payload = JSON.stringify({
          version: 1, account: "compte_public", observedAt: new Date().toISOString(),
          windowStart: new Date(Date.now() - 7 * 86_400_000).toISOString(), completeWindow: false, posts: [],
        }, null, 2);
        setCopyStatus("");
        setCopyFallback("");
        if (await copyText(payload)) setCopyStatus(t("Payload copié.", "نُسخ قالب البيانات."));
        else setCopyFallback(payload);
      }}>{t("Copier le payload", "انسخ قالب البيانات")}</button>
      <button className={styles.button} disabled={busy} onClick={() => void act(async () => {
        const { token } = await post<{ token: string }>(`${api}/token`, {});
        setCopyStatus("");
        setCopyFallback("");
        if (await copyText(token)) return t("Jeton d’ingestion copié.", "نُسخ رمز الاستيراد.");
        setCopyFallback(token);
        return t("Le presse-papiers est indisponible. Copiez le jeton affiché.", "الحافظة غير متاحة. انسخ الرمز المعروض.");
      }, false)}>{t("Générer et copier le token d’ingestion", "أنشئ رمز استيراد وانسخه")}</button>
      <button className={styles.button} disabled={busy} onClick={() => void act(async () => {
        await request(`${api}/token`, { method: "DELETE" });
        setCopyFallback("");
        return t("Jeton révoqué.", "أُلغي الرمز.");
      }, false)}>{t("Révoquer mon jeton", "ألغِ رمزي")}</button>
    </div>
    {copyStatus && <p className={styles.notice} role="status">{copyStatus}</p>}
    {copyFallback && <textarea dir="ltr" rows={4} readOnly value={copyFallback} onFocus={(event) => event.currentTarget.select()}
      aria-label={t("Texte à copier", "النص المراد نسخه")} />}
  </details>;
}
