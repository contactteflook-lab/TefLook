"use client";

import { BookOpen, Check, ChevronDown, FlaskConical, Sparkles } from "lucide-react";
import { useRef, useState } from "react";
import { AVATARS, comparePersonaPriority, priorityLabel, VERDICTS, type PersonaAction, type PersonaBoard, type Prediction, type PriorityTier, type Remark } from "@/lib/customer-persona";
import { PriorityBadge, PriorityFilter } from "./PersonaPriority";

type Save = (action: PersonaAction) => Promise<boolean>;
const dateFormat = new Intl.DateTimeFormat("fr-MA", { dateStyle: "medium", timeZone: "Africa/Casablanca" });

function Validation({ prediction, remark, busy, save }: {
  prediction: Prediction; remark?: Remark; busy: boolean; save: Save;
}) {
  const [editing, setEditing] = useState(!remark);
  const [verdict, setVerdict] = useState<Remark["verdict"] | undefined>(remark?.verdict);
  const [text, setText] = useState(remark?.remark || "");
  if (!editing) return <button type="button" disabled={busy} onClick={() => setEditing(true)}>
    {remark?.verdict === "unknown" ? "Reprendre la validation" : "Modifier la validation"}
  </button>;
  return (
    <form className="persona-form" onSubmit={async (event) => {
      event.preventDefault();
      if (verdict && await save({ action: "validate", id: prediction.id, verdict, remark: text })) setEditing(false);
    }}>
      <fieldset className="persona-verdict-picker">
        <legend>Évaluer cette prédiction</legend>
        {Object.entries(VERDICTS).map(([value, label]) => <label key={value} data-verdict={value}>
          <input type="radio" required name={`verdict-${prediction.id}`} checked={verdict === value}
            onChange={() => setVerdict(value as Remark["verdict"])} />{label}
        </label>)}
      </fieldset>
      <label>Remarque<textarea required rows={2} maxLength={1200} value={text}
        placeholder={verdict === "unknown" ? "Que reste-t-il à vérifier ?" : "Quelle observation confirme ou corrige cette hypothèse ?"}
        onChange={(event) => setText(event.target.value)} /></label>
      <div className="persona-actions">
        {remark && <button type="button" disabled={busy} onClick={() => {
          setVerdict(remark.verdict); setText(remark.remark); setEditing(false);
        }}>Annuler</button>}
        <button type="submit" disabled={busy || !verdict} className="persona-primary"><Check size={16} /> Enregistrer la validation</button>
      </div>
    </form>
  );
}

export function PersonaPredictions({ board, busy, save }: { board: PersonaBoard; busy: boolean; save: Save }) {
  const [tier, setTier] = useState<PriorityTier>();
  const [selection, setSelected] = useState("");
  const visiblePersonas = board.personas.filter((persona) => !tier || persona.priority_tier === tier).sort(comparePersonaPriority);
  const activePersona = visiblePersonas.find(({ id }) => id === selection) ?? visiblePersonas[0];
  const selected = activePersona?.id ?? "";
  const [question, setQuestion] = useState("");
  const attempt = useRef<{ id: string; persona: string; question: string } | null>(null);
  const history = board.predictions.filter((entry) => entry.persona_id === selected)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const remarks = new Map(board.remarks.map((entry) => [entry.prediction_id, entry]));
  const predictions = new Map(board.predictions.map((entry) => [entry.id, entry]));
  const personas = new Map(board.personas.map((entry) => [entry.id, entry]));
  const remarkPersona = (remark: Remark) => personas.get(predictions.get(remark.prediction_id)?.persona_id ?? "");
  const memory = board.remarks.filter((remark) => !tier || remarkPersona(remark)?.priority_tier === tier)
    .sort((a, b) => (remarkPersona(a)?.priority_tier ?? 5) - (remarkPersona(b)?.priority_tier ?? 5)
      || b.updated_at.localeCompare(a.updated_at));

  return (
    <div className="persona-prediction-layout min-w-0">
      <section className="persona-prediction-main" aria-label="Prédictions">
        <form className="persona-panel persona-form" onSubmit={async (event) => {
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
          <div className="persona-panel-heading"><div><h2>Simuler une réaction</h2><p>Soumettez un hook, un Reel, une offre, un prix ou une question libre au persona choisi.</p></div>
            <span className="persona-engine"><Sparkles size={15} /> {board.geminiConfigured ? "Gemini" : "Mode local"}</span>
          </div>
          <div className="persona-form-top">
            <PriorityFilter tier={tier} onChange={setTier} disabled={busy} />
            <label>Persona
              <select required value={selected} onChange={(event) => setSelected(event.target.value)} disabled={busy || !visiblePersonas.length}>
                {!visiblePersonas.length && <option value="">Aucun persona</option>}
                {visiblePersonas.map((persona) => <option key={persona.id} value={persona.id}>
                  {AVATARS[persona.avatar]} {persona.name} · {priorityLabel(persona.priority_tier)}
                </option>)}
              </select>
            </label>
          </div>
          {activePersona && <div className="persona-prediction-meta">
            <PriorityBadge tier={activePersona.priority_tier} />
            {activePersona.persona_type && <span>{activePersona.persona_type}</span>}
          </div>}
          {board.canEdit && <>
            <label>Question<textarea required rows={3} maxLength={1000} value={question} disabled={busy}
              placeholder="Par exemple, quelle serait ta réaction à ce Reel et à un prix de 249 DH ?" onChange={(event) => setQuestion(event.target.value)} /></label>
            <div className="persona-actions"><button type="submit" disabled={busy || !selected || !question.trim()} className="persona-primary">
              <Sparkles size={16} /> Générer une prédiction</button></div>
          </>}
        </form>
        <h2 className="persona-history-heading">Historique des prédictions <span>{history.length}</span></h2>
        {history.length === 0 && <div className="persona-empty"><FlaskConical size={21} />
          {activePersona ? "Aucune prédiction pour ce persona." : "Aucun persona pour cette priorité."}
        </div>}
        {history.map((prediction) => {
          const remark = remarks.get(prediction.id);
          return <article className="persona-panel persona-prediction" key={prediction.id}>
            <div className="persona-prediction-meta">
              <time dateTime={prediction.created_at}>{dateFormat.format(new Date(prediction.created_at))}</time>
              <span className="persona-engine">{prediction.source === "gemini" ? "Gemini" : "Mode local"}</span>
              {remark && <strong data-verdict={remark.verdict} className="persona-verdict">{VERDICTS[remark.verdict]}</strong>}
            </div>
            <h3>{prediction.question}</h3>
            <dl>
              {prediction.reaction && <><dt>Réaction simulée du persona</dt><dd>{prediction.reaction}</dd></>}
              <dt>Prédiction de l’analyste</dt><dd>{prediction.hypothesis}</dd>
              <dt>Justification</dt><dd>{prediction.rationale}</dd>
              <dt>Test proposé</dt><dd>{prediction.test}</dd>
            </dl>
            {remark && <p className="persona-remark">{remark.remark}</p>}
            {board.canEdit && <Validation prediction={prediction} remark={remark} busy={busy} save={save} />}
          </article>;
        })}
      </section>
      <aside className="persona-panel persona-memory" aria-label="Mémoire des Remarques">
        <details open>
          <summary><BookOpen size={18} /> Mémoire des Remarques <span>{memory.length}</span><ChevronDown size={16} /></summary>
          <p>Gemini s’appuie sur les validations S7i7a et les corrections Ghalta. Les remarques « {VERDICTS.unknown} » restent en attente de validation.</p>
          {memory.length === 0 && <p className="persona-muted">Les validations enregistrées apparaîtront ici.</p>}
          <div className="persona-memory-list">
            {memory.map((remark) => {
              const prediction = predictions.get(remark.prediction_id);
              const persona = remarkPersona(remark);
              if (!prediction) return null;
              return <article key={remark.prediction_id}>
                <div className="persona-prediction-meta">
                  <strong className="persona-verdict" data-verdict={remark.verdict}>{VERDICTS[remark.verdict]}</strong>
                  {persona && <><span>{persona.name}</span><PriorityBadge tier={persona.priority_tier} /></>}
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
