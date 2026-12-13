"use client";

import { CalendarDays, ChevronDown, CloudSun, Moon, Snowflake, Sun, Sunrise, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AVATARS, INCLUSIVE_FIELDS, LIFESTYLE_FIELDS, PERIODS, PERSONA_TYPES, PRIORITY_TIERS, TIMES,
  type BoardItem, type Persona, type PersonaAction, type PersonaDetails, type Position, type Routine,
} from "@/lib/customer-persona";
import { PriorityBadge } from "./PersonaPriority";

type Save = (action: PersonaAction) => Promise<boolean>;

export function Modal({ title, close, busy, error, children }: {
  title: string; close: () => void; busy: boolean; error: string; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = ref.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog ref={ref} className="persona-modal box-border" aria-labelledby="persona-modal-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
      <header><h2 id="persona-modal-title">{title}</h2>
        <button type="button" aria-label="Fermer" disabled={busy} onClick={close}><X size={20} /></button>
      </header>
      <div className="persona-modal-body">
        {busy && <p className="persona-status" role="status">Enregistrement…</p>}
        {error && <p className="persona-error" role="alert">{error}</p>}
        {children}
      </div>
    </dialog>
  );
}

const blank: PersonaDetails = {
  name: "", avatar: 0, who: "", goals: "", barriers: "", inclusive: {}, lifestyle: {},
  priority_tier: 3, persona_type: "", conversion_difficulty_note: "",
};
const personaFields = { who: "Who", goals: "Goal(s)", barriers: "Barrier(s)" } as const;

export function PersonaForm({ persona, position, editable, busy, save, close }: {
  persona?: Persona; position?: Position; editable: boolean; busy: boolean; save: Save; close: () => void;
}) {
  const [draft, setDraft] = useState<PersonaDetails>(persona || blank);
  const createId = useRef<string | null>(null);
  function section(key: "inclusive" | "lifestyle", title: string, fields: Record<string, string>) {
    return (
      <details className="persona-disclosure">
        <summary>{title}<ChevronDown size={17} /></summary>
        <div className="persona-field-grid">
          {Object.entries(fields).map(([field, label]) => (
            <label key={field}>{label}
              <textarea rows={2} maxLength={600} value={draft[key][field] || ""} readOnly={!editable}
                onChange={(event) => setDraft({ ...draft, [key]: { ...draft[key], [field]: event.target.value } })} />
            </label>
          ))}
        </div>
      </details>
    );
  }
  return (
    <form className="persona-form" onSubmit={async (event) => {
      event.preventDefault();
      if (!editable) return;
      const action: PersonaAction = persona
        ? { action: "editPersona", id: persona.id, details: draft }
        : { action: "createPersona", id: createId.current ??= crypto.randomUUID(), details: draft, position: position! };
      if (await save(action)) close();
    }}>
      <div className="persona-form-top">
        <label>Nom du persona
          <input required maxLength={100} value={draft.name} readOnly={!editable} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
        </label>
        <div className="persona-segment-actions"><PriorityBadge tier={draft.priority_tier} /></div>
        <label>Priorité
          <select value={draft.priority_tier} disabled={!editable || busy} onChange={(event) => {
            const tier = PRIORITY_TIERS.find(({ value }) => String(value) === event.target.value);
            if (tier) setDraft({ ...draft, priority_tier: tier.value });
          }}>
            {PRIORITY_TIERS.map(({ value, label }) => <option key={value} value={value}>{value} · {label}</option>)}
          </select>
        </label>
        <label>Type de persona
          <input list="persona-type-options" maxLength={100} value={draft.persona_type} readOnly={!editable}
            onChange={(event) => setDraft({ ...draft, persona_type: event.target.value })} />
          <datalist id="persona-type-options">
            {PERSONA_TYPES.map((type) => <option key={type} value={type} />)}
          </datalist>
        </label>
      </div>
      <label>Difficulté de conversion
        <textarea rows={2} maxLength={1200} readOnly={!editable} value={draft.conversion_difficulty_note}
          onChange={(event) => setDraft({ ...draft, conversion_difficulty_note: event.target.value })} />
      </label>
      <div className="persona-editor-columns">
        {Object.entries(personaFields).map(([field, label]) => {
          const key = field as keyof typeof personaFields;
          return <label key={field}>{label}
            <textarea rows={4} maxLength={1500} readOnly={!editable} value={draft[key]}
              onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />
          </label>;
        })}
      </div>
      {editable ? (
        <fieldset className="persona-avatar-picker">
          <legend>Avatar</legend>
          {AVATARS.map((avatar, index) => (
            <label key={avatar} title={`Avatar ${index + 1}`}>
              <input name="avatar" type="radio" aria-label={`Avatar ${index + 1}`} checked={draft.avatar === index}
                onChange={() => setDraft({ ...draft, avatar: index })} /><span aria-hidden="true">{avatar}</span>
            </label>
          ))}
        </fieldset>
      ) : <span className="persona-avatar" aria-label="Avatar">{AVATARS[draft.avatar]}</span>}
      {section("inclusive", "Inclusive (12)", INCLUSIVE_FIELDS)}
      {section("lifestyle", "Lifestyle & Achat", LIFESTYLE_FIELDS)}
      {editable && <div className="persona-actions"><button type="submit" className="persona-primary" disabled={busy}>Enregistrer le persona</button></div>}
    </form>
  );
}

export function ItemForm({ kind, item, position, editable, busy, save, close }: {
  kind: BoardItem["kind"]; item?: BoardItem; position?: Position; editable: boolean; busy: boolean; save: Save; close: () => void;
}) {
  const [draft, setDraft] = useState(item || { title: "", body: "", width: kind === "frame" ? 600 : 240, height: kind === "frame" ? 350 : 165 });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const createId = useRef<string | null>(null);
  return (
    <form className="persona-form" onSubmit={async (event) => {
      event.preventDefault();
      if (!editable) return;
      const { title, body, width, height } = draft;
      const details = { title, body, width, height };
      const action: PersonaAction = item
        ? { action: "editItem", id: item.id, details }
        : { action: "createItem", id: createId.current ??= crypto.randomUUID(), kind, details, position: position! };
      if (await save(action)) close();
    }}>
      <label>Titre<input required maxLength={100} value={draft.title} readOnly={!editable} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
      <label>{kind === "frame" ? "Description" : "Note"}<textarea rows={4} maxLength={1200} readOnly={!editable} value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} /></label>
      {kind === "frame" && <div className="persona-field-grid">
        <label>Largeur<input type="number" required min={160} max={3000} value={draft.width || ""} readOnly={!editable}
          onChange={(event) => setDraft({ ...draft, width: Number(event.target.value) })} /></label>
        <label>Hauteur<input type="number" required min={120} max={2000} value={draft.height || ""} readOnly={!editable}
          onChange={(event) => setDraft({ ...draft, height: Number(event.target.value) })} /></label>
      </div>}
      {editable && <div className="persona-actions">
        {item && (confirmDelete ? <>
          <button type="button" disabled={busy} onClick={() => setConfirmDelete(false)}>Annuler la suppression</button>
          <button type="button" className="persona-danger" disabled={busy}
            onClick={async () => { if (await save({ action: "deleteItem", id: item.id })) close(); }}>Confirmer la suppression</button>
        </> : <button type="button" className="persona-danger" disabled={busy} onClick={() => setConfirmDelete(true)}>Supprimer</button>)}
        <button type="submit" className="persona-primary" disabled={busy}>Enregistrer</button>
      </div>}
    </form>
  );
}

const periodIcons = { daily: CalendarDays, week: CalendarDays, weekend: CloudSun, summer: Sun, winter: Snowflake, school: CalendarDays };
const timeIcons = { morning: Sunrise, afternoon: Sun, evening: Moon };

export function RoutineForm({ persona, activities, editable, busy, save }: {
  persona: Persona; activities: Routine[]; editable: boolean; busy: boolean; save: Save;
}) {
  const [period, setPeriod] = useState<keyof typeof PERIODS>("daily");
  const [time, setTime] = useState<keyof typeof TIMES | "all">("all");
  const [draft, setDraft] = useState<{ id: string; title: string; lines: string; slot: keyof typeof TIMES; existing: boolean }>();
  const [confirmDelete, setConfirmDelete] = useState<string>();
  const matching = activities.filter((activity) => activity.period === period && (time === "all" || activity.time_of_day === time));
  return (
    <div className="persona-routine">
      <div className="persona-filters" aria-label="Période">
        {Object.entries(PERIODS).map(([key, label]) => {
          const value = key as keyof typeof PERIODS;
          const Icon = periodIcons[value];
          return <button type="button" key={key} aria-pressed={period === value} disabled={Boolean(draft) || busy}
            onClick={() => { setPeriod(value); setConfirmDelete(undefined); }}><Icon size={15} />{label}</button>;
        })}
      </div>
      <div className="persona-filters" aria-label="Moment de la journée">
        <button type="button" aria-pressed={time === "all"} disabled={Boolean(draft) || busy} onClick={() => setTime("all")}>Toute la journée</button>
        {Object.entries(TIMES).map(([key, label]) => {
          const value = key as keyof typeof TIMES;
          const Icon = timeIcons[value];
          return <button type="button" key={key} aria-pressed={time === value} disabled={Boolean(draft) || busy}
            onClick={() => { setTime(value); setConfirmDelete(undefined); }}><Icon size={15} />{label}</button>;
        })}
      </div>
      {matching.length === 0 && <p className="persona-muted">Aucune activité pour cette période.</p>}
      {matching.map((activity) => {
        const Icon = timeIcons[activity.time_of_day];
        return <article className="persona-activity" key={activity.id}>
          <span className="persona-time-label"><Icon size={16} /> {TIMES[activity.time_of_day]}</span>
          <h3>{activity.title}</h3>
          <ul>{activity.bullets.map((bullet, index) => <li key={index}>{bullet}</li>)}</ul>
          {editable && !draft && <div className="persona-actions">
            {confirmDelete === activity.id ? <>
              <button type="button" disabled={busy} onClick={() => setConfirmDelete(undefined)}>Annuler</button>
              <button type="button" className="persona-danger" disabled={busy}
                onClick={async () => { if (await save({ action: "deleteRoutine", id: activity.id })) setConfirmDelete(undefined); }}>Confirmer la suppression</button>
            </> : <>
              <button type="button" disabled={busy} onClick={() => setDraft({
                id: activity.id, title: activity.title, lines: activity.bullets.join("\n"), slot: activity.time_of_day, existing: true,
              })}>Modifier</button>
              <button type="button" disabled={busy} onClick={() => setConfirmDelete(activity.id)}>Supprimer</button>
            </>}
          </div>}
        </article>;
      })}
      {editable && (draft ? (
        <form className="persona-form" onSubmit={async (event) => {
          event.preventDefault();
          const details = { title: draft.title, time_of_day: draft.slot, period, bullets: draft.lines.split("\n").map((line) => line.trim()).filter(Boolean) };
          const action: PersonaAction = draft.existing
            ? { action: "editRoutine", id: draft.id, details }
            : { action: "createRoutine", id: draft.id, persona_id: persona.id, details };
          if (await save(action)) { if (time !== "all") setTime(draft.slot); setDraft(undefined); }
        }}>
          <label>Nom de l’activité<input required maxLength={100} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
          <label>Moment de la journée<select value={draft.slot} onChange={(event) => setDraft({ ...draft, slot: event.target.value as keyof typeof TIMES })}>
            {Object.entries(TIMES).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
          </select></label>
          <label>Description · une puce par ligne (10 max.)<textarea required rows={4} maxLength={4000}
            value={draft.lines} onChange={(event) => setDraft({ ...draft, lines: event.target.value })} /></label>
          <div className="persona-actions"><button type="button" disabled={busy} onClick={() => setDraft(undefined)}>Annuler</button>
            <button type="submit" className="persona-primary" disabled={busy}>Enregistrer l’activité</button></div>
        </form>
      ) : <button type="button" className="persona-primary" disabled={busy}
        onClick={() => { setConfirmDelete(undefined); setDraft({ id: crypto.randomUUID(), title: "", lines: "", slot: time === "all" ? "morning" : time, existing: false }); }}>Ajouter une activité</button>)}
    </div>
  );
}
