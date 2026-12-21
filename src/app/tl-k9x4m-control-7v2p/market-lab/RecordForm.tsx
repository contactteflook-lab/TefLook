"use client";

import { useState, type FormEvent } from "react";
import { isHttpUrl, normalizeRecord, type MarketResearchRecord } from "./records";
import { sectionDefinition, type SectionId } from "./sections";
import styles from "./market-lab.module.css";

export default function RecordForm({ section, record, preset, onSave, onCancel }: {
  section: SectionId;
  record?: MarketResearchRecord;
  preset: Record<string, string>;
  onSave: (record: MarketResearchRecord) => void;
  onCancel: () => void;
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
      setError(error instanceof Error ? error.message : "Relevé invalide.");
    }
  }

  return (
    <form className={styles.form} onSubmit={submit} aria-label="Relevé de recherche">
      <h3>{record ? "Modifier le relevé" : verifier ? "Qualifier une URL" : "Nouveau relevé"}</h3>
      <div className={styles.formGrid}>
        {sectionDefinition[section].fields.map((field) => {
          if (field.key === "customNiche" && niche !== "Custom") return null;
          const defaultValue = record?.signals[field.key] ?? preset[field.key] ?? "";
          const required = field.required || field.key === "customNiche";
          return (
            <label key={field.key} className={field.kind === "notes" ? styles.notesField : undefined}>
              {field.label}{required ? " *" : ""}
              {field.options ? (
                <select name={field.key} required={required} defaultValue={defaultValue}
                  onChange={field.key === "niche" ? (event) => setNiche(event.target.value) : undefined}>
                  <option value="">Sélectionner</option>
                  {field.options.map((option) => <option key={option}>{option}</option>)}
                </select>
              ) : field.kind === "notes" ? (
                <textarea name={field.key} rows={2} defaultValue={defaultValue} />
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
            <label>Source *
              <input name="source" required defaultValue={record?.source ?? ""} placeholder="Plateforme, relevé ou devis" />
            </label>
            <label>Confiance (%)
              <input name="confidence" type="number" min={0} max={100} step="any" defaultValue={record?.confidence ?? ""} />
            </label>
            <label>Référence
              <input name="rawRef" defaultValue={record?.rawRef ?? ""} placeholder="URL ou identifiant" />
            </label>
          </>
        )}
      </div>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.actions}>
        <button className={styles.primary} type="submit">Enregistrer le relevé</button>
        {verifier && isHttpUrl(url.trim()) && (
          <a className={styles.button} href={url.trim()} target="_blank" rel="noopener noreferrer">Ouvrir l’URL ↗</a>
        )}
        <button className={styles.button} type="button" onClick={onCancel}>Annuler</button>
      </div>
    </form>
  );
}
