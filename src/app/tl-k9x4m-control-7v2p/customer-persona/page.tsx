"use client";

import { Crown, LayoutGrid, Sparkles, Users } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { BoardItem, Persona, PersonaAction, PersonaBoard, Position, Prediction, Remark, Routine } from "@/lib/customer-persona";
import { PersonaCanvas } from "./PersonaCanvas";
import { ItemForm, Modal, PersonaForm, RoutineForm } from "./PersonaForms";
import { PersonaPredictions } from "./PersonaPredictions";
import styles from "./persona.module.css";

const endpoint = "/api/admin/customer-persona";
type Editor =
  | { type: "persona"; id?: string; position?: Position }
  | { type: "routine"; id: string }
  | { type: "item"; kind: BoardItem["kind"]; id?: string; position?: Position };
type Tab = "board" | "predictions";
const tabs = [
  { key: "board", label: "1. Collecte & Board Miro", Icon: LayoutGrid },
  { key: "predictions", label: "2. Prédiction & Validation", Icon: Sparkles },
] as const;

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
    case "predict":
      return { ...board, predictions: replaceById(board.predictions, result as Prediction) };
    case "validate":
      return { ...board, remarks: [...board.remarks.filter((remark) => remark.prediction_id !== action.id), result as Remark] };
  }
}

export default function CustomerPersonaPage() {
  const [board, setBoard] = useState<PersonaBoard>();
  const [tab, setTab] = useState<Tab>("board");
  const [editor, setEditor] = useState<Editor>();
  const [pending, setPending] = useState<PersonaAction["action"]>();
  const [error, setError] = useState("");
  const locked = useRef(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setError("");
    try {
      const data = await request(endpoint, { signal });
      if (!signal?.aborted) setBoard(data);
    } catch (failure) {
      if (!signal?.aborted) setError(failure instanceof Error ? failure.message : "Impossible de charger le tableau.");
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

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
  const primary = board?.personas.find(({ is_primary }) => is_primary);
  const busy = Boolean(pending);

  return (
    <div className={styles.page}>
      <header className={styles.heading}>
        <div className={styles.headingIcon}><Users size={26} /></div>
        <div><h1>Customer Persona</h1><p>Documentez vos profils clients et validez vos hypothèses pour TefLook.</p></div>
      </header>
      <div className={styles.tabbar} role="tablist" aria-label="Customer Persona">
        {tabs.map(({ key, label, Icon }) => <button key={key} id={`persona-tab-${key}`} type="button" role="tab"
          aria-selected={tab === key} aria-controls={`persona-panel-${key}`} tabIndex={tab === key ? 0 : -1}
          onClick={() => { setTab(key); setError(""); }}
          onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === "Home" ? "board" : event.key === "End" ? "predictions" : key === "board" ? "predictions" : "board";
            setTab(next);
            setError("");
            document.getElementById(`persona-tab-${next}`)?.focus();
          }}><Icon size={17} /> {label}</button>)}
      </div>

      {!editor && error && <div className={styles.error} role="alert">{error}
        {!board && <button type="button" onClick={() => void load()}>Réessayer</button>}</div>}
      {!board && !error && <p className={styles.empty} role="status">Chargement du tableau…</p>}
      {board && <section role="tabpanel" id={`persona-panel-${tab}`} aria-labelledby={`persona-tab-${tab}`}>
        <p className={styles.status} role="status">
          {pending === "predict" ? "Génération de la prédiction…" : busy ? "Enregistrement…" : !board.canEdit ? "Lecture seule" : ""}
        </p>
        {tab === "board" ? (
          <>
            <div className={styles.boardHeading}>
              <div className={styles.legend}>
                <span className={styles.gold}><Crown size={15} /> ICP Majoritaire{primary ? ` · ${primary.name}` : ""}</span>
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
        ) : <PersonaPredictions board={board} busy={busy} save={save} />}
      </section>}

      {board && editor && (
        <Modal title={editor.type === "routine" ? `Routine · ${persona?.name}` : editor.type === "persona"
          ? persona?.name || "Nouveau persona" : editor.kind === "note" ? "Post-it" : "Cadre"}
          close={closeEditor} busy={busy} error={error}>
          {editor.type === "persona" && <PersonaForm persona={persona} position={editor.position} editable={board.canEdit} busy={busy} save={save} close={closeEditor} />}
          {editor.type === "item" && <ItemForm item={item} kind={editor.kind} position={editor.position} editable={board.canEdit} busy={busy} save={save} close={closeEditor} />}
          {editor.type === "routine" && persona && <RoutineForm persona={persona} activities={board.routines.filter((activity) => activity.persona_id === persona.id)}
            editable={board.canEdit} busy={busy} save={save} />}
        </Modal>
      )}
    </div>
  );
}
