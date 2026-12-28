"use client";

import { useState, type FormEvent } from "react";
import { isHttpUrl, normalizeRecord, type MarketResearchRecord } from "./records";
import { sectionDefinition, type SectionId } from "./sections";
import { fieldLabel, optionLabel, type Translate } from "./locale";
import styles from "./market-lab.module.css";

export default function RecordForm({ section, record, preset, onSave, onCancel, t, busy }: {
  section: SectionId;
  record?: MarketResearchRecord;
  preset: Record<string, string>;
  onSave: (record: MarketResearchRecord) => void;
  onCancel: () => void;
  t: Translate;
  busy: boolean;
}) {
  const [niche, setNiche] = useState(String(record?.signals.niche ?? preset.niche ?? ""));
  const [url, setUrl] = useState(String(record?.signals.url ?? ""));
  const [error, setError] = useState("");
  const verifier = section === "verifier";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const confidence = data.get("confidence");
    try {
      const next = normalizeRecord(section, {
        source: verifier ? record?.source ?? "Vérification manuelle" : data.get("source"),
        confidence: confidence ? Number(confidence) : verifier ? record?.confidence : null,
        fetchedAt: record?.fetchedAt ?? null,
        rawRef: data.get("rawRef"),
        signals: Object.fromEntries(sectionDefinition[section].fields.map(({ key }) => [key, data.get(key)])),
      });
      onSave(next);
    } catch (error) {
      setError(t(error instanceof Error ? error.message : "Relevé invalide.", "تحقق من الحقول المطلوبة وقيمها."));
    }
  }

  return (
    <form className={styles.form} onSubmit={submit} aria-label={t("Relevé de recherche", "سجل بحث")}>
      <h3>{record ? t("Modifier le relevé", "تعديل السجل") : verifier ? t("Qualifier une URL", "تحقق من رابط") : t("Nouveau relevé", "سجل جديد")}</h3>
      <div className={styles.formGrid}>
        {sectionDefinition[section].fields.map((field) => {
          if (field.key === "customNiche" && niche !== "Custom") return null;
          const defaultValue = record?.signals[field.key] ?? preset[field.key] ?? "";
          const required = field.required || field.key === "customNiche";
          return (
            <label key={field.key} className={field.kind === "notes" ? styles.notesField : undefined}>
              {fieldLabel(t, field.key, field.label)}{required ? " *" : ""}
              {field.options ? (
                <select name={field.key} required={required} defaultValue={defaultValue}
                  onChange={field.key === "niche" ? (event) => setNiche(event.target.value) : undefined}>
                  <option value="">{t("Sélectionner", "اختر")}</option>
                  {field.options.map((option) => <option key={option} value={option}>{optionLabel(t, option)}</option>)}
                </select>
              ) : field.kind === "notes" ? (
                <textarea name={field.key} rows={2} maxLength={4000} defaultValue={defaultValue} />
              ) : field.kind === "url" ? (
                <input name={field.key} type="url" value={url} required={required}
                  onChange={(event) => setUrl(event.target.value)} placeholder="https://…" />
              ) : (
                <input name={field.key} required={required} defaultValue={defaultValue}
                  type={field.kind === "number" ? "number" : "text"} min={field.min} max={field.max}
                  step={field.kind === "number" ? field.integer ? 1 : "any" : undefined} />
              )}
            </label>
          );
        })}
        {!verifier && (
          <>
            <label>{t("Source *", "المصدر *")}
              <input name="source" required maxLength={160} defaultValue={record?.source ?? ""} />
            </label>
            <label>{t("Confiance (%)", "الثقة (%)")}
              <input name="confidence" type="number" min={0} max={100} step="any" defaultValue={record?.confidence ?? ""} />
            </label>
            <label>{t("Référence", "المرجع")}
              <input name="rawRef" maxLength={2048} defaultValue={record?.rawRef ?? ""} />
            </label>
          </>
        )}
      </div>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.actions}>
        <button className={styles.primary} type="submit" disabled={busy}>{t("Enregistrer le relevé", "حفظ السجل")}</button>
        {verifier && isHttpUrl(url.trim()) && (
          <a className={styles.button} href={url.trim()} target="_blank" rel="noopener noreferrer">{t("Ouvrir l’URL ↗", "افتح الرابط ↗")}</a>
        )}
        <button className={styles.button} type="button" onClick={onCancel} disabled={busy}>{t("Annuler", "إلغاء")}</button>
      </div>
    </form>
  );
}
