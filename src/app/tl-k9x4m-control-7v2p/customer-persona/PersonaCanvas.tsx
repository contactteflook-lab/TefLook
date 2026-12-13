"use client";

import { Expand, Grip, Minus, Plus, StickyNote, UserRound, CalendarDays, PanelsTopLeft, Pencil } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { AVATARS, priorityLabel, type BoardItem, type Persona, type Position } from "@/lib/customer-persona";
import { PriorityBadge } from "./PersonaPriority";

export const CARD_WIDTH = 520;
const CARD_HEIGHT = 302;
type Camera = Position & { zoom: number };
type Box = Position & { width: number; height: number };
type Node = Box & { id: string; kind: "persona" | BoardItem["kind"] };
type Drag = { pointer: number; start: Position; origin: Position; node?: Node };

function bounds(boxes: Box[]): Box {
  if (!boxes.length) return { x: 0, y: 0, width: 800, height: 500 };
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return {
    x, y,
    width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
    height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
  };
}

function zoomAt(camera: Camera, factor: number, point: Position): Camera {
  const zoom = Math.max(Math.min(0.05, camera.zoom), Math.min(2.5, camera.zoom * factor));
  const ratio = zoom / camera.zoom;
  return { zoom, x: point.x - (point.x - camera.x) * ratio, y: point.y - (point.y - camera.y) * ratio };
}

export function PersonaCanvas({
  personas, items, editable, onMove, onPersona, onRoutine, onItem, onCreate,
}: {
  personas: Persona[];
  items: BoardItem[];
  editable: boolean;
  onMove: (id: string, kind: Node["kind"], position: Position) => Promise<boolean>;
  onPersona: (persona: Persona) => void;
  onRoutine: (persona: Persona) => void;
  onItem: (item: BoardItem) => void;
  onCreate: (kind: Node["kind"], position: Position) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const activeDrag = useRef<Drag | null>(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<(Position & { id: string }) | null>(null);
  const [camera, setCamera] = useState<Camera>({ x: 24, y: 24, zoom: 1 });
  const [size, setSize] = useState({ width: 1, height: 1 });
  const nodes: Node[] = [
    ...items,
    ...personas.map((persona): Node => ({ ...persona, kind: "persona", width: CARD_WIDTH, height: CARD_HEIGHT })),
  ].map((node) => preview?.id === node.id ? { ...node, x: preview.x, y: preview.y } : node);
  const board = bounds(nodes);
  const initialBounds = useRef(board);
  const center = { x: size.width / 2, y: size.height / 2 };
  const visible = {
    x: -camera.x / camera.zoom, y: -camera.y / camera.zoom,
    width: size.width / camera.zoom, height: size.height / camera.zoom,
  };
  const map = bounds([board, visible]);
  const mapScale = Math.min(118 / map.width, 66 / map.height);
  const mapOrigin = { x: (128 - map.width * mapScale) / 2, y: (76 - map.height * mapScale) / 2 };
  const miniBox = (box: Box) => ({
    left: mapOrigin.x + (box.x - map.x) * mapScale,
    top: mapOrigin.y + (box.y - map.y) * mapScale,
    width: Math.max(1, box.width * mapScale),
    height: Math.max(1, box.height * mapScale),
  });

  function fitted(box: Box, width: number, height: number): Camera {
    const zoom = Math.min(1.1, Math.max(1, width - 44) / box.width, Math.max(1, height - 100) / box.height);
    return { zoom, x: (width - box.width * zoom) / 2 - box.x * zoom, y: (height - box.height * zoom) / 2 - box.y * zoom - 12 };
  }

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const { clientWidth, clientHeight } = element;
    setCamera(fitted(initialBounds.current, clientWidth, clientHeight));
    const resize = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
    resize.observe(element);
    const onWheel = (event: WheelEvent) => {
      if ((event.target as HTMLElement).closest("[data-board-ui]")) return;
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 200 : 1);
      setCamera((old) => zoomAt(old, Math.exp(-delta * 0.0016), point));
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => { resize.disconnect(); element.removeEventListener("wheel", onWheel); };
  }, []);

  function begin(event: PointerEvent, node?: Node) {
    if (!event.isPrimary || event.button !== 0 || activeDrag.current || (node && (!editable || preview))) return;
    if (!node && (event.target as HTMLElement).closest("[data-board-ui], [data-card]")) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    activeDrag.current = {
      pointer: event.pointerId, start: { x: event.clientX, y: event.clientY },
      origin: node ?? { x: camera.x, y: camera.y }, node,
    };
    setDragging(true);
  }

  function move(event: PointerEvent) {
    const drag = activeDrag.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    const zoom = drag.node ? camera.zoom : 1;
    const position = {
      x: drag.origin.x + (event.clientX - drag.start.x) / zoom,
      y: drag.origin.y + (event.clientY - drag.start.y) / zoom,
    };
    if (drag.node) setPreview({ id: drag.node.id, ...position });
    else setCamera((old) => ({ ...old, ...position }));
  }

  function end(event: PointerEvent, cancelled = false) {
    const drag = activeDrag.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    activeDrag.current = null;
    setDragging(false);
    const dx = event.clientX - drag.start.x;
    const dy = event.clientY - drag.start.y;
    if (drag.node && !cancelled && Math.hypot(dx, dy) >= 3) {
      const position = { x: drag.origin.x + dx / camera.zoom, y: drag.origin.y + dy / camera.zoom };
      setPreview({ id: drag.node.id, ...position });
      void onMove(drag.node.id, drag.node.kind, position).finally(() => setPreview(null));
    } else setPreview(null);
  }

  function arrow(event: KeyboardEvent): Position | undefined {
    const offsets: Record<string, Position> = {
      ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
    };
    const offset = offsets[event.key];
    if (offset) { event.preventDefault(); event.stopPropagation(); }
    return offset;
  }

  function handle(node: Node) {
    if (!editable) return null;
    return (
      <button type="button" className="persona-drag-handle" aria-label="Déplacer avec la souris ou les flèches"
        title="Déplacer" onPointerDown={(event) => begin(event, node)}
        onKeyDown={(event) => {
          const offset = arrow(event);
          if (offset) void onMove(node.id, node.kind, { x: node.x + offset.x * 24, y: node.y + offset.y * 24 });
        }}><Grip size={16} /></button>
    );
  }

  return (
    <div className="persona-board box-border" data-dragging={dragging} ref={viewport} tabIndex={0}
      role="region" aria-label="Board Miro, utilisez les flèches pour vous déplacer"
      onPointerDown={(event) => begin(event)} onPointerMove={move} onPointerUp={(event) => end(event)}
      onPointerCancel={(event) => end(event, true)} onLostPointerCapture={(event) => end(event, true)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        const offset = arrow(event);
        if (offset) setCamera((old) => ({ ...old, x: old.x - offset.x * 56, y: old.y - offset.y * 56 }));
      }}
      style={{ backgroundSize: `${Math.max(8, 24 * camera.zoom)}px ${Math.max(8, 24 * camera.zoom)}px`,
        backgroundPosition: `${camera.x}px ${camera.y}px` }}>
      <div className="persona-world" style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})` }}>
        {nodes.map((node) => {
          const position = { left: node.x, top: node.y, width: node.width, height: node.height };
          if (node.kind === "persona") {
            const persona = personas.find(({ id }) => id === node.id)!;
            return (
              <article key={node.id} className="persona-card" data-tier={persona.priority_tier} data-card style={position}>
                <header>
                  <span className="persona-avatar" aria-hidden="true">{AVATARS[persona.avatar]}</span>
                  <div><div className="persona-segment"><PriorityBadge tier={persona.priority_tier} />
                    {persona.persona_type && <span className="persona-card-type" title={persona.persona_type}>{persona.persona_type}</span>}
                  </div>
                    <h2 title={persona.name}>{persona.name}</h2></div>
                  {handle(node)}
                </header>
                <div className="persona-card-columns">
                  {[["Who", persona.who], ["Goal(s)", persona.goals], ["Barrier(s)", persona.barriers]].map(([label, value]) => (
                    <div key={label}><h3>{label}</h3><p>{value || "À renseigner"}</p></div>
                  ))}
                </div>
                <footer>
                  <button type="button" onClick={() => onPersona(persona)}><UserRound size={15} /> Fiche persona</button>
                  <button type="button" onClick={() => onRoutine(persona)}><CalendarDays size={15} /> Routine</button>
                </footer>
              </article>
            );
          }
          const item = items.find(({ id }) => id === node.id)!;
          return (
            <article key={node.id} className={node.kind === "frame" ? "persona-frame" : "persona-note"} style={position}>
              <header data-card>
                <h3 title={item.title}>{item.title}</h3>
                <button type="button" onClick={() => onItem(item)} aria-label={`Ouvrir ${item.title}`}><Pencil size={14} /></button>
                {handle(node)}
              </header>
              {item.body && <p>{item.body}</p>}
            </article>
          );
        })}
      </div>
      {editable && (
        <div className="persona-canvas-tools" data-board-ui>
          {([{ kind: "persona", label: "Persona", Icon: UserRound },
            { kind: "note", label: "Post-it", Icon: StickyNote },
            { kind: "frame", label: "Cadre", Icon: PanelsTopLeft }] as const).map(({ kind, label, Icon }) => (
            <button key={kind} type="button" onClick={() => onCreate(kind, {
              x: Math.round((center.x - camera.x) / camera.zoom - (kind === "note" ? 120 : CARD_WIDTH / 2)),
              y: Math.round((center.y - camera.y) / camera.zoom - 65),
            })}><Icon size={16} /> {label}</button>
          ))}
        </div>
      )}
      <div className="persona-canvas-navigation" data-board-ui>
        {personas.length > 0 && <select className="persona-canvas-personas" aria-label="Recentrer sur un persona" value=""
          onChange={(event) => {
            const node = nodes.find(({ id }) => id === event.target.value);
            if (node) setCamera(fitted(node, size.width, size.height));
          }}>
          <option value="">Aller au persona</option>
          {personas.map((persona) => <option key={persona.id} value={persona.id}>
            {persona.priority_tier} · {priorityLabel(persona.priority_tier)} · {persona.name}
          </option>)}
        </select>}
        <button type="button" className="persona-minimap" aria-label="Recentrer le tableau avec la mini-carte"
          onClick={(event) => {
            if (!event.detail) { setCamera(fitted(board, size.width, size.height)); return; }
            const rect = event.currentTarget.getBoundingClientRect();
            const x = map.x + (event.clientX - rect.left - mapOrigin.x) / mapScale;
            const y = map.y + (event.clientY - rect.top - mapOrigin.y) / mapScale;
            setCamera((old) => ({ ...old, x: center.x - x * old.zoom, y: center.y - y * old.zoom }));
          }}>
          {nodes.map((node) => <span key={node.id} data-kind={node.kind} style={miniBox(node)} />)}
          <span data-kind="viewport" style={miniBox(visible)} />
        </button>
        <div className="persona-zoom-tools">
          <button type="button" title="Zoom arrière" aria-label="Zoom arrière" onClick={() => setCamera((old) => zoomAt(old, 1 / 1.25, center))}><Minus size={16} /></button>
          <output aria-label="Niveau de zoom">{camera.zoom < 0.01 ? "< 1" : Math.round(camera.zoom * 100)} %</output>
          <button type="button" title="Zoom avant" aria-label="Zoom avant" onClick={() => setCamera((old) => zoomAt(old, 1.25, center))}><Plus size={16} /></button>
          <button type="button" title="Ajuster à l’écran" aria-label="Ajuster à l’écran" onClick={() => setCamera(fitted(board, size.width, size.height))}><Expand size={16} /></button>
        </div>
      </div>
    </div>
  );
}
