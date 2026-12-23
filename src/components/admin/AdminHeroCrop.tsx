"use client";

import { useRef, type PointerEvent } from "react";
import { HeroMedia } from "@/components/hero/HeroMedia";
import { DEFAULT_HERO_FOCAL, heroAspect, type HeroFocal, type HeroSlide, type HeroType, type HeroView } from "@/lib/hero";

export function AdminHeroCrop({
  slide, type, view, onChange,
}: {
  slide: HeroSlide;
  type: HeroType;
  view: HeroView;
  onChange: (focal: HeroFocal) => void;
}) {
  const focal = view === "desktop" ? slide.focalDesktop : slide.focalMobile;
  const drag = useRef<{ pointer: number; x: number; y: number; focal: HeroFocal } | null>(null);
  const label = view === "desktop" ? "Desktop" : "Mobile";

  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || event.currentTarget.closest("fieldset:disabled")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, focal };
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const initial = drag.current;
    if (!initial || initial.pointer !== event.pointerId) return;
    const clamp = (value: number) => Math.min(100, Math.max(0, Math.round(value)));
    const { width, height } = event.currentTarget.getBoundingClientRect();
    onChange({
      ...initial.focal,
      x: clamp(initial.focal.x - 100 * (event.clientX - initial.x) / width),
      y: clamp(initial.focal.y - 100 * (event.clientY - initial.y) / height),
    });
  }

  return (
    <div className={view === "mobile" ? "w-full max-w-52 space-y-2" : "min-w-0 space-y-2"}>
      <p className="text-sm font-semibold">Aperçu {label}</p>
      <div
        className="relative w-full touch-none cursor-grab overflow-hidden rounded-lg bg-muted active:cursor-grabbing"
        style={{ aspectRatio: heroAspect(view, type) }}
        onPointerDown={start}
        onPointerMove={move}
        onLostPointerCapture={() => { drag.current = null; }}
      >
        <HeroMedia src={slide.url} type={type} focal={focal} />
      </div>
      {([
        ["x", "Horizontal", 0, 100, 1],
        ["y", "Vertical", 0, 100, 1],
        ["zoom", "Zoom", 1, 3, 0.01],
      ] as const).map(([key, name, min, max, step]) => (
        <label className="grid grid-cols-[4.5rem_minmax(0,1fr)_2.75rem] items-center gap-2 text-xs" key={key}>
          <span>{name}</span>
          <input
            className="min-w-0 accent-primary"
            type="range"
            min={min}
            max={max}
            step={step}
            aria-label={`${name} ${label}`}
            value={focal[key]}
            onChange={(event) => onChange({ ...focal, [key]: event.currentTarget.valueAsNumber })}
          />
          <span className="text-end tabular-nums">{key === "zoom" ? `${focal.zoom.toFixed(2)}×` : `${focal[key]} %`}</span>
        </label>
      ))}
      <button type="button" className="text-xs font-semibold text-primary underline" onClick={() => onChange(DEFAULT_HERO_FOCAL)}>
        Recentrer
      </button>
    </div>
  );
}
