"use client";

import { Crown, Database, LayoutGrid, Sparkles, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { BoardItem, EnrichmentResult, Persona, PersonaAction, PersonaBoard, Position, Prediction, RawData, Remark, Routine } from "@/lib/customer-persona";
import { PersonaCanvas } from "./PersonaCanvas";
import { ItemForm, Modal, PersonaForm, RoutineForm } from "./PersonaForms";
import { PersonaPredictions } from "./PersonaPredictions";
import { PersonaRawData, RawDataForm } from "./PersonaRawData";

const endpoint = "/api/admin/customer-persona";
type Editor =
  | { type: "persona"; id?: string; position?: Position }
  | { type: "routine"; id: string }
  | { type: "rawData"; id?: string }
  | { type: "item"; kind: BoardItem["kind"]; id?: string; position?: Position };
const tabs = [
  { key: "collection", label: "1. Collecte de Données", Icon: Database },
  { key: "board", label: "2. Board Miro", Icon: LayoutGrid },
  { key: "predictions", label: "3. Prédiction & Validation", Icon: Sparkles },
] as const;
type Tab = (typeof tabs)[number]["key"];

async function request(url: string, options?: RequestInit) {
  const response = await fetch(url, { cache: "no-store", ...options });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || "Le tableau est momentanément indisponible.");
  return data;
}

function replaceById<T extends { id: string }>(rows: T[], row: T) {
  return rows.some((entry) => entry.id === row.id) ? rows.map((entry) => entry.id === row.id ? row : entry) : [...rows, row];
}

function applyUpdate(board: PersonaBoard, action: PersonaAction, result: unknown): PersonaBoard {
  switch (action.action) {
    case "createPersona":
    case "editPersona":
      return { ...board, personas: replaceById(board.personas, result as Persona) };
    case "move":
      return action.kind === "persona"
        ? { ...board, personas: replaceById(board.personas, result as Persona) }
        : { ...board, items: replaceById(board.items, result as BoardItem) };
    case "setPrimary":
      return { ...board, personas: board.personas.map((persona) => ({ ...persona, is_primary: persona.id === action.id })) };
    case "createItem":
    case "editItem":
      return { ...board, items: replaceById(board.items, result as BoardItem) };
    case "deleteItem":
      return { ...board, items: board.items.filter((item) => item.id !== action.id) };
    case "createRoutine":
    case "editRoutine":
      return { ...board, routines: replaceById(board.routines, result as Routine) };
    case "deleteRoutine":
      return { ...board, routines: board.routines.filter((activity) => activity.id !== action.id) };
    case "createRawData":
    case "editRawData":
      return { ...board, rawData: replaceById(board.rawData, result as RawData) };
    case "deleteRawData":
      return { ...board, rawData: board.rawData.filter((entry) => entry.id !== action.id) };
    case "enrichPersona": {
      const { persona, routines, rawData } = result as EnrichmentResult;
      const selected = new Set(action.raw_data_ids);
      return {
        ...board,
        personas: replaceById(board.personas, persona),
        routines: [...board.routines.filter((routine) => routine.persona_id !== persona.id), ...routines],
        rawData: [...board.rawData.filter((entry) => !selected.has(entry.id)), ...rawData],
      };
    }
    case "predict":
      return { ...board, predictions: replaceById(board.predictions, result as Prediction) };
    case "validate":
      return { ...board, remarks: [...board.remarks.filter((remark) => remark.prediction_id !== action.id), result as Remark] };
  }
}

export default function CustomerPersonaPage() {
  const [board, setBoard] = useState<PersonaBoard>();
  const [tab, setTab] = useState<Tab>("collection");
  const [editor, setEditor] = useState<Editor>();
  const [pending, setPending] = useState<PersonaAction["action"]>();
  const [error, setError] = useState("");
  const [enrichment, setEnrichment] = useState<{ result: EnrichmentResult; existing: boolean }>();
  const [loadAttempt, setLoadAttempt] = useState(0);
  const locked = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void request(endpoint, { signal }).then((data) => {
      if (!signal.aborted) setBoard(data);
    }, (failure) => {
      if (!signal.aborted) setError(failure instanceof Error ? failure.message : "Impossible de charger le tableau.");
    });
    return () => controller.abort();
  }, [loadAttempt]);

  async function save(action: PersonaAction) {
    if (locked.current) return false;
    locked.current = true;
    setPending(action.action);
    setError("");
    try {
      const result = await request(endpoint, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action),
      });
      setBoard((old) => old && applyUpdate(old, action, result));
      if (action.action === "enrichPersona") setEnrichment({ result, existing: action.persona_id !== null });
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Impossible d’enregistrer cette modification.");
      return false;
    } finally {
      locked.current = false;
      setPending(undefined);
    }
  }

  function openEditor(next: Editor) {
    if (locked.current) return;
    setError("");
    setEditor(next);
  }

  function closeEditor() {
    setEditor(undefined);
    setError("");
  }

  const persona = board?.personas.find(({ id }) => id === editor?.id);
  const item = board?.items.find(({ id }) => id === editor?.id);
  const rawEntry = board?.rawData.find(({ id }) => id === editor?.id);
  const primary = board?.personas.find(({ is_primary }) => is_primary);
  const busy = Boolean(pending);

  return (
    <div className="persona-page min-w-0">
      <header className="persona-heading">
        <div className="persona-heading-icon"><Users size={26} /></div>
        <div><h1>Customer Persona</h1><p>Documentez vos profils clients et validez vos hypothèses pour TefLook.</p></div>
      </header>
      <div className="persona-tabbar" role="tablist" aria-label="Customer Persona">
        {tabs.map(({ key, label, Icon }, index) => <button key={key} id={`persona-tab-${key}`} type="button" role="tab"
          aria-selected={tab === key} aria-controls={`persona-panel-${key}`} tabIndex={tab === key ? 0 : -1}
          onClick={() => { setTab(key); setError(""); }}
          onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
              : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
            const next = tabs[nextIndex].key;
            setTab(next);
            setError("");
            document.getElementById(`persona-tab-${next}`)?.focus();
          }}><Icon size={17} /> {label}</button>)}
      </div>

      {!editor && error && <div className="persona-error" role="alert">{error}
        {!board && <button type="button" onClick={() => { setError(""); setLoadAttempt((count) => count + 1); }}>Réessayer</button>}</div>}
      {!board && !error && <p className="persona-empty" role="status">Chargement du tableau…</p>}
      {board && <section role="tabpanel" id={`persona-panel-${tab}`} aria-labelledby={`persona-tab-${tab}`}>
        <p className="persona-status" role="status">
          {pending === "predict" ? "Simulation et analyse en cours…" : pending === "enrichPersona" ? "Génération du profil…"
            : busy ? "Enregistrement…" : !board.canEdit ? "Lecture seule" : ""}
        </p>
        {tab === "collection" && <>
          {enrichment && <p className="persona-remark persona-enrichment-result" role="status">
            {enrichment.result.source === "gemini"
              ? `${enrichment.result.persona.name} · ${enrichment.existing ? "Profil mis à jour" : "Persona créé"} avec Gemini.`
              : `${enrichment.result.persona.name} · Mode local. ${enrichment.existing
                ? "Les observations ont été associées au profil." : "Une fiche avec des extraits des observations a été créée."}`}
          </p>}
          <PersonaRawData board={board} busy={busy} save={save} onEdit={(id) => openEditor({ type: "rawData", id })} />
        </>}
        {tab === "board" && (
          <>
            <div className="persona-board-heading">
              <div className="persona-legend">
                <span className="persona-gold"><Crown size={15} /> ICP Majoritaire{primary ? ` · ${primary.name}` : ""}</span>
                <span><Users size={15} /> Personas secondaires · {board.personas.filter(({ is_primary }) => !is_primary).length}</span>
              </div>
              <p>Glissez le fond pour déplacer la vue. Molette pour zoomer.</p>
            </div>
            <PersonaCanvas personas={board.personas} items={board.items} editable={board.canEdit}
              onMove={(id, kind, position) => save({ action: "move", id, kind, position })}
              onPersona={(entry) => openEditor({ type: "persona", id: entry.id })}
              onRoutine={(entry) => openEditor({ type: "routine", id: entry.id })}
              onItem={(entry) => openEditor({ type: "item", kind: entry.kind, id: entry.id })}
              onCreate={(kind, position) => openEditor(kind === "persona" ? { type: "persona", position } : { type: "item", kind, position })} />
          </>
        )}
        {tab === "predictions" && <PersonaPredictions board={board} busy={busy} save={save} />}
      </section>}

      {board && editor && (
        <Modal title={editor.type === "routine" ? `Routine · ${persona?.name}` : editor.type === "persona"
          ? persona?.name || "Nouveau persona" : editor.type === "rawData" ? rawEntry ? "Modifier l’observation" : "Nouvelle observation"
          : editor.kind === "note" ? "Post-it" : "Cadre"}
          close={closeEditor} busy={busy} error={error}>
          {editor.type === "persona" && <PersonaForm persona={persona} position={editor.position} editable={board.canEdit} busy={busy} save={save} close={closeEditor} />}
          {editor.type === "item" && <ItemForm item={item} kind={editor.kind} position={editor.position} editable={board.canEdit} busy={busy} save={save} close={closeEditor} />}
          {editor.type === "routine" && persona && <RoutineForm persona={persona} activities={board.routines.filter((activity) => activity.persona_id === persona.id)}
            editable={board.canEdit} busy={busy} save={save} />}
          {editor.type === "rawData" && <RawDataForm entry={rawEntry} personas={board.personas} busy={busy} save={save} close={closeEditor} />}
        </Modal>
      )}
    </div>
  );
}
