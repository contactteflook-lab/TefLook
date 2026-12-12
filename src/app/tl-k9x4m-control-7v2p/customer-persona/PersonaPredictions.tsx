"use client";

import { BookOpen, Check, ChevronDown, FlaskConical, Sparkles } from "lucide-react";
import { useRef, useState } from "react";
import { AVATARS, VERDICTS, type PersonaAction, type PersonaBoard, type Prediction, type Remark } from "@/lib/customer-persona";
import styles from "./persona.module.css";

type Save = (action: PersonaAction) => Promise<boolean>;
const dateFormat = new Intl.DateTimeFormat("fr-MA", { dateStyle: "medium", timeZone: "Africa/Casablanca" });

function Validation({ prediction, remark, busy, save }: {
  prediction: Prediction; remark?: Remark; busy: boolean; save: Save;
}) {
  const [editing, setEditing] = useState(!remark);
  const [verdict, setVerdict] = useState<Remark["verdict"] | undefined>(remark?.verdict);
  const [text, setText] = useState(remark?.remark || "");
  if (!editing) return <button type="button" disabled={busy} onClick={() => setEditing(true)}>Modifier la validation</button>;
  return (
    <form className={styles.form} onSubmit={async (event) => {
      event.preventDefault();
      if (verdict && await save({ action: "validate", id: prediction.id, verdict, remark: text })) setEditing(false);
    }}>
      <fieldset className={styles.verdictPicker}>
        <legend>Évaluer cette prédiction</legend>
        {Object.entries(VERDICTS).map(([value, label]) => <label key={value} data-verdict={value}>
          <input type="radio" required name={`verdict-${prediction.id}`} checked={verdict === value}
            onChange={() => setVerdict(value as Remark["verdict"])} />{label}
        </label>)}
      </fieldset>
      <label>Remarque<textarea required rows={2} maxLength={1200} value={text}
        placeholder="Quelle observation confirme ou corrige cette hypothèse ?" onChange={(event) => setText(event.target.value)} /></label>
      <div className={styles.actions}>
        {remark && <button type="button" disabled={busy} onClick={() => {
          setVerdict(remark.verdict); setText(remark.remark); setEditing(false);
        }}>Annuler</button>}
        <button type="submit" disabled={busy || !verdict} className={styles.primary}><Check size={16} /> Enregistrer la validation</button>
      </div>
    </form>
  );
}

export function PersonaPredictions({ board, busy, save }: { board: PersonaBoard; busy: boolean; save: Save }) {
  const [selected, setSelected] = useState(board.personas.find((persona) => persona.is_primary)?.id || board.personas[0]?.id || "");
  const [question, setQuestion] = useState("");
  const attempt = useRef<{ id: string; persona: string; question: string } | null>(null);
  const history = board.predictions.filter((entry) => entry.persona_id === selected)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const remarks = new Map(board.remarks.map((entry) => [entry.prediction_id, entry]));
  const predictions = new Map(board.predictions.map((entry) => [entry.id, entry]));
  const personas = new Map(board.personas.map((entry) => [entry.id, entry]));
  const memory = [...board.remarks].sort((a, b) => b.updated_at.localeCompare(a.updated_at));

  return (
    <div className={styles.predictionLayout}>
      <section className={styles.predictionMain} aria-label="Prédictions">
        <form className={`${styles.panel} ${styles.form}`} onSubmit={async (event) => {
          event.preventDefault();
          if (!board.canEdit || !selected) return;
          const prompt = question.trim();
          const last = attempt.current;
          if (!last || last.persona !== selected || last.question !== prompt) {
            attempt.current = { id: crypto.randomUUID(), persona: selected, question: prompt };
          }
          if (await save({ action: "predict", id: attempt.current!.id, persona_id: selected, question: prompt })) {
            attempt.current = null;
            setQuestion("");
          }
        }}>
          <div className={styles.panelHeading}><div><h2>Tester une hypothèse</h2><p>Choisissez un persona et une question à explorer.</p></div>
            <span className={styles.engine}><Sparkles size={15} /> {board.geminiConfigured ? "Gemini" : "Mode local"}</span>
          </div>
          <label>Persona
            <select required value={selected} onChange={(event) => setSelected(event.target.value)} disabled={busy || !board.personas.length}>
              {!board.personas.length && <option value="">Aucun persona</option>}
              {board.personas.map((persona) => <option key={persona.id} value={persona.id}>
                {AVATARS[persona.avatar]} {persona.name}{persona.is_primary ? " · ICP Majoritaire" : ""}
              </option>)}
            </select>
          </label>
          {board.canEdit && <>
            <label>Question<textarea required rows={3} maxLength={1000} value={question} disabled={busy}
              placeholder="Par exemple, quel argument aiderait ce persona à choisir un jeu éducatif ?" onChange={(event) => setQuestion(event.target.value)} /></label>
            <div className={styles.actions}><button type="submit" disabled={busy || !selected || !question.trim()} className={styles.primary}>
              <Sparkles size={16} /> Générer une prédiction</button></div>
          </>}
        </form>
        <h2 className={styles.historyHeading}>Historique des prédictions <span>{history.length}</span></h2>
        {history.length === 0 && <div className={styles.empty}><FlaskConical size={21} /> Aucune prédiction pour ce persona.</div>}
        {history.map((prediction) => {
          const remark = remarks.get(prediction.id);
          return <article className={`${styles.panel} ${styles.prediction}`} key={prediction.id}>
            <div className={styles.predictionMeta}>
              <time dateTime={prediction.created_at}>{dateFormat.format(new Date(prediction.created_at))}</time>
              <span className={styles.engine}>{prediction.source === "gemini" ? "Gemini" : "Mode local"}</span>
              {remark && <strong data-verdict={remark.verdict} className={styles.verdict}>{VERDICTS[remark.verdict]}</strong>}
            </div>
            <h3>{prediction.question}</h3>
            <dl>
              <dt>Hypothèse</dt><dd>{prediction.hypothesis}</dd>
              <dt>Justification</dt><dd>{prediction.rationale}</dd>
              <dt>Test proposé</dt><dd>{prediction.test}</dd>
            </dl>
            {remark && <p className={styles.remark}>{remark.remark}</p>}
            {board.canEdit && <Validation prediction={prediction} remark={remark} busy={busy} save={save} />}
          </article>;
        })}
      </section>
      <aside className={`${styles.panel} ${styles.memory}`} aria-label="Mémoire des Remarques">
        <details open>
          <summary><BookOpen size={18} /> Mémoire des Remarques <span>{memory.length}</span><ChevronDown size={16} /></summary>
          <p>Gemini utilise les remarques récentes en donnant la priorité au persona choisi.</p>
          {memory.length === 0 && <p className={styles.muted}>Les validations enregistrées apparaîtront ici.</p>}
          <div className={styles.memoryList}>
            {memory.map((remark) => {
              const prediction = predictions.get(remark.prediction_id);
              if (!prediction) return null;
              return <article key={remark.prediction_id}>
                <div className={styles.predictionMeta}>
                  <strong className={styles.verdict} data-verdict={remark.verdict}>{VERDICTS[remark.verdict]}</strong>
                  <span>{personas.get(prediction.persona_id)?.name}</span>
                </div>
                <h3>{prediction.question}</h3><p>{remark.remark}</p>
              </article>;
            })}
          </div>
        </details>
      </aside>
    </div>
  );
}
