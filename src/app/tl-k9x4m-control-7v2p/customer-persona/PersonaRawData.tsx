"use client";

import { Database, Plus, Sparkles } from "lucide-react";
import { useRef, useState } from "react";
import {
  MAX_ENRICHMENT_ENTRIES, RAW_DATA_CHANNELS,
  type Persona, type PersonaAction, type PersonaBoard, type RawData, type RawDataDetails,
} from "@/lib/customer-persona";

type Save = (action: PersonaAction) => Promise<boolean>;
const dateFormat = new Intl.DateTimeFormat("fr-MA", { dateStyle: "medium", timeZone: "Africa/Casablanca" });

function PersonaOptions({ personas }: { personas: Persona[] }) {
  return personas.map(({ id, name }) => <option key={id} value={id}>{name}</option>);
}

export function RawDataForm({ entry, personas, busy, save, close }: {
  entry?: RawData; personas: Persona[]; busy: boolean; save: Save; close: () => void;
}) {
  const [tagError, setTagError] = useState("");
  const entryId = useRef(entry?.id);
  return (
    <form className="persona-form" onSubmit={async (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const tags = [...new Set(String(form.get("tags")).split(",").map((tag) => tag.trim()).filter(Boolean))];
      if (tags.length > 20 || tags.some((tag) => tag.length > 50)) {
        setTagError("Saisissez jusqu’à 20 tags de 50 caractères chacun.");
        return;
      }
      setTagError("");
      const details: RawDataDetails = {
        title: String(form.get("title")), source_channel: form.get("channel") as RawDataDetails["source_channel"],
        content: String(form.get("content")), linked_persona_id: String(form.get("persona")) || null, tags,
      };
      entryId.current ??= crypto.randomUUID();
      if (await save({ action: entry ? "editRawData" : "createRawData", id: entryId.current, details })) close();
    }}>
      <label>Titre<input name="title" required maxLength={160} defaultValue={entry?.title} disabled={busy} /></label>
      <div className="persona-form-top">
        <label>Canal
          <select name="channel" defaultValue={entry?.source_channel ?? RAW_DATA_CHANNELS[0]} disabled={busy}>
            {RAW_DATA_CHANNELS.map((channel) => <option key={channel}>{channel}</option>)}
          </select>
        </label>
        <label>Persona associé
          <select name="persona" defaultValue={entry?.linked_persona_id ?? ""} disabled={busy}>
            <option value="">Aucun persona</option>
            <PersonaOptions personas={personas} />
          </select>
        </label>
      </div>
      <label>Observation<textarea name="content" rows={6} required maxLength={8000} defaultValue={entry?.content} disabled={busy} /></label>
      <label>Tags séparés par des virgules<input name="tags" defaultValue={entry?.tags.join(", ")} disabled={busy} /></label>
      {tagError && <p className="persona-error" role="alert">{tagError}</p>}
      <div className="persona-actions">
        <button type="button" onClick={close} disabled={busy}>Annuler</button>
        <button type="submit" className="persona-primary" disabled={busy}>Enregistrer l’observation</button>
      </div>
    </form>
  );
}

function searchable(text: string) {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

export function PersonaRawData({ board, busy, save, onEdit }: {
  board: PersonaBoard; busy: boolean; save: Save; onEdit: (id?: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [channel, setChannel] = useState("");
  const [linked, setLinked] = useState("");
  const [target, setTarget] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const attempt = useRef<{ id: string; signature: string } | null>(null);
  const people = new Map(board.personas.map(({ id, name }) => [id, name]));
  const eligible = (entry: RawData) => entry.linked_persona_id === null || entry.linked_persona_id === target;
  const selected = new Set(board.rawData.filter((entry) => eligible(entry) && chosen.includes(entry.id)).map(({ id }) => id));
  const term = searchable(query.trim());
  const visible = board.rawData.filter((entry) =>
    (!channel || entry.source_channel === channel) &&
    (!linked || (entry.linked_persona_id ?? "unlinked") === linked) &&
    (!term || searchable([entry.title, entry.content, ...entry.tags].join(" ")).includes(term)),
  ).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const visibleEligible = visible.filter(eligible);
  const withVisible = new Set([...selected, ...visibleEligible.map(({ id }) => id)]);

  async function enrich() {
    const ids = [...selected].sort();
    const signature = JSON.stringify([target, ids]);
    if (attempt.current?.signature !== signature) attempt.current = { id: crypto.randomUUID(), signature };
    if (await save({ action: "enrichPersona", id: attempt.current.id, persona_id: target || null, raw_data_ids: ids })) {
      attempt.current = null;
      setChosen([]);
    }
  }

  return (
    <div className="persona-collection">
      <section className="persona-panel persona-form" aria-label="Filtres des observations">
        <div className="persona-panel-heading">
          <h2>Observations</h2>
          {board.canEdit && <button type="button" className="persona-primary" onClick={() => onEdit()} disabled={busy}>
            <Plus size={16} /> Ajouter une observation
          </button>}
        </div>
        <div className="persona-collection-filters">
          <label>Recherche<input type="search" placeholder="Titre, contenu ou tag" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
          <label>Canal
            <select value={channel} onChange={(event) => setChannel(event.target.value)}>
              <option value="">Tous les canaux</option>
              {RAW_DATA_CHANNELS.map((option) => <option key={option}>{option}</option>)}
            </select>
          </label>
          <label>Persona associé
            <select value={linked} onChange={(event) => setLinked(event.target.value)}>
              <option value="">Tous les personas</option>
              <option value="unlinked">Sans persona</option>
              <PersonaOptions personas={board.personas} />
            </select>
          </label>
        </div>
      </section>
      {board.canEdit && <section className="persona-panel persona-form" aria-label="Génération de persona">
        <div className="persona-form-top">
          <label>Profil à générer ou enrichir
            <select value={target} disabled={busy} onChange={(event) => { setTarget(event.target.value); setChosen([]); }}>
              <option value="">Créer un nouveau persona</option>
              <PersonaOptions personas={board.personas} />
            </select>
          </label>
          <div className="persona-segment-actions">
            <button type="button" disabled={busy || withVisible.size === selected.size || withVisible.size > MAX_ENRICHMENT_ENTRIES}
              onClick={() => setChosen([...withVisible])}>Sélectionner les entrées affichées</button>
            <button type="button" disabled={busy || !selected.size} onClick={() => setChosen([])}>Vider la sélection</button>
          </div>
        </div>
        <p className="persona-muted">Sélectionnez les observations sans persona ou déjà associées au profil choisi. L’analyse complète les champs vides et ajoute les activités observées.</p>
        <div className="persona-actions">
          <span className="persona-muted" aria-live="polite">{selected.size} / {MAX_ENRICHMENT_ENTRIES} sélectionnées</span>
          <button type="button" className="persona-primary" disabled={busy || selected.size === 0} onClick={() => void enrich()}>
            <Sparkles size={16} /> Générer / Enrichir Persona avec l’IA
          </button>
        </div>
      </section>}
      {visible.length === 0 && <p className="persona-empty"><Database size={18} /> Aucune observation {board.rawData.length ? "pour ces filtres." : "enregistrée."}</p>}
      {visible.map((entry) => <article className="persona-panel persona-prediction" key={entry.id}>
        <div className="persona-prediction-meta">
          <span className="persona-engine">{entry.source_channel}</span>
          <time dateTime={entry.created_at}>{dateFormat.format(new Date(entry.created_at))}</time>
          {entry.linked_persona_id && <span>{people.get(entry.linked_persona_id)}</span>}
        </div>
        <h3>{entry.title}</h3>
        <p className="persona-raw-content">{entry.content}</p>
        {entry.tags.length > 0 && <div className="persona-prediction-meta">
          {entry.tags.map((tag, index) => <span className="persona-engine" key={`${tag}-${index}`}>{tag}</span>)}
        </div>}
        {board.canEdit && <div className="persona-raw-actions">
          {eligible(entry) && <label>
            <input type="checkbox" aria-label={`Sélectionner ${entry.title} pour l’IA`}
              checked={selected.has(entry.id)} disabled={busy || (!selected.has(entry.id) && selected.size >= MAX_ENRICHMENT_ENTRIES)}
              onChange={(event) => {
                if (event.target.checked) selected.add(entry.id);
                else selected.delete(entry.id);
                setChosen([...selected]);
              }} /> Utiliser pour l’IA
          </label>}
          <div className="persona-actions">
            <button type="button" disabled={busy} onClick={() => onEdit(entry.id)}>Modifier</button>
            <button type="button" className="persona-danger" disabled={busy} onClick={() => {
              if (window.confirm(`Supprimer l’observation « ${entry.title} » ?`)) void save({ action: "deleteRawData", id: entry.id });
            }}>Supprimer</button>
          </div>
        </div>}
      </article>)}
    </div>
  );
}
