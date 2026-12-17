import { Pause, Play } from "lucide-react";
import { useRef, useState, type FormEvent, type PointerEvent, type SyntheticEvent } from "react";

const speeds = [1, 1.5, 2, 2.5, 3] as const;
const seekStep = 0.05;
const thumbRadius = 5;
const formatTime = (seconds: number) => {
  const wholeSeconds = Math.floor(seconds);
  return `${Math.floor(wholeSeconds / 60)}:${String(wholeSeconds % 60).padStart(2, "0")}`;
};

export function VoiceNotePlayer({ mediaId, label }: { mediaId?: string | null; label: string }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const seekInputRef = useRef<HTMLInputElement>(null);
  const scrubPointer = useRef<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [safeDuration, setSafeDuration] = useState(0);
  const [position, setPosition] = useState(0);
  const [scrubPosition, setScrubPosition] = useState<number | null>(null);
  const [speedIndex, setSpeedIndex] = useState(0);
  const speed = speeds[speedIndex];

  if (!mediaId || failed) {
    return (
      <p role={failed ? "status" : undefined} className="text-xs opacity-80">
        {failed ? "Audio indisponible. Il a peut-être expiré sur WhatsApp." : "Fichier audio indisponible."}
      </p>
    );
  }

  function togglePlayback() {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audio.paused) {
      audio.pause();
      return;
    }
    void audio.play().catch((error: unknown) => {
      if (!(error instanceof DOMException) || error.name !== "AbortError") setFailed(true);
    });
  }

  function cycleSpeed() {
    const nextIndex = (speedIndex + 1) % speeds.length;
    if (audioRef.current) audioRef.current.playbackRate = speeds[nextIndex];
    setSpeedIndex(nextIndex);
  }

  function updateDuration({ currentTarget: audio }: SyntheticEvent<HTMLAudioElement>) {
    const { duration } = audio;
    setSafeDuration(Number.isFinite(duration) && duration > 0 ? duration : 0);
  }

  function seek(nextTime: number) {
    const audio = audioRef.current;
    if (!audio || !safeDuration || !Number.isFinite(nextTime)) return;
    setPosition(nextTime);
    if (audio.currentTime !== nextTime) audio.currentTime = nextTime;
  }

  function pointerTime({ currentTarget, clientX }: PointerEvent<HTMLDivElement>) {
    const { left, width } = currentTarget.getBoundingClientRect();
    const fraction = (clientX - left - thumbRadius) / Math.max(1, width - 2 * thumbRadius);
    if (fraction >= 1) return safeDuration;
    return Math.min(safeDuration, Math.round(Math.max(0, fraction) * safeDuration / seekStep) * seekStep);
  }

  function startScrub(event: PointerEvent<HTMLDivElement>) {
    if (!safeDuration || event.button !== 0 || scrubPointer.current !== null) return;
    event.preventDefault();
    seekInputRef.current?.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    scrubPointer.current = event.pointerId;
    setScrubPosition(pointerTime(event));
  }

  function endScrub(event: PointerEvent<HTMLDivElement>) {
    if (scrubPointer.current !== event.pointerId) return;
    scrubPointer.current = null;
    setScrubPosition(null);
    if (event.type === "pointerup") seek(pointerTime(event));
  }

  function seekFromInput({ currentTarget }: FormEvent<HTMLInputElement>) {
    if (scrubPointer.current === null) seek(currentTarget.valueAsNumber);
  }

  const displayedPosition = Math.min(scrubPosition ?? position, safeDuration);
  const progress = safeDuration ? displayedPosition / safeDuration * 100 : 0;
  const elapsedText = formatTime(displayedPosition);
  const durationText = formatTime(safeDuration);

  return (
    <div role="group" aria-label={label} className="flex w-72 max-w-full items-center gap-1.5 md:gap-2">
      <audio ref={audioRef} preload="metadata" src={`/api/admin/whatsapp/media/${encodeURIComponent(mediaId)}`}
        onLoadedMetadata={updateDuration} onDurationChange={updateDuration}
        onTimeUpdate={({ currentTarget }) => setPosition(currentTarget.currentTime)}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
        onError={() => setFailed(true)} />
      <button type="button" aria-label={playing ? "Mettre en pause" : "Lire l’audio"} onClick={togglePlayback}
        className="grid size-8 shrink-0 place-items-center rounded-full bg-current/10 hover:bg-current/15 focus-visible:outline-2 focus-visible:outline-offset-2">
        {playing ? <Pause size={16} fill="currentColor" aria-hidden="true" /> : <Play size={16} fill="currentColor" aria-hidden="true" />}
      </button>
      {/* Capture on the wrapper so the native thumb cannot take over the pointer drag. */}
      <div className={`min-w-0 flex-1 touch-none select-none ${safeDuration ? "cursor-pointer" : ""}`}
        onPointerDown={startScrub}
        onPointerMove={(event) => {
          if (scrubPointer.current === event.pointerId) setScrubPosition(pointerTime(event));
        }}
        onPointerUp={endScrub} onPointerCancel={endScrub} onLostPointerCapture={endScrub}>
        <input ref={seekInputRef} type="range" aria-label="Position de lecture"
          aria-valuetext={`${elapsedText} / ${durationText}`}
          min={0} max={safeDuration || 0} step={seekStep} value={displayedPosition} disabled={!safeDuration}
          onInput={seekFromInput} onChange={seekFromInput}
          style={{ backgroundImage: `linear-gradient(to right, #4B9393 ${progress}%, color-mix(in srgb, currentColor 22%, transparent) ${progress}%)` }}
          className={`pointer-events-none block h-[34px] w-full touch-none select-none appearance-none rounded-full bg-transparent bg-size-[100%_4px] bg-center bg-no-repeat py-3 focus-visible:outline-2 [&::-moz-range-thumb]:size-2.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-[#4B9393] [&::-webkit-slider-thumb]:size-2.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#4B9393] ${scrubPosition !== null ? "[&::-moz-range-thumb]:scale-110 [&::-webkit-slider-thumb]:scale-110" : ""}`} />
      </div>
      <span aria-hidden="true" className="shrink-0 whitespace-nowrap text-right text-[10px] tabular-nums opacity-80 md:text-[11px]"
        style={{ width: `${safeDuration ? durationText.length * 2 + 3 : durationText.length}ch` }}>
        {elapsedText}{safeDuration > 0 && ` / ${durationText}`}
      </span>
      <button type="button" aria-label={`Vitesse de lecture ${speed}x. Changer la vitesse`} onClick={cycleSpeed}
        className="min-w-9 shrink-0 rounded-full bg-current/10 px-2 py-1 text-[11px] font-semibold tabular-nums hover:bg-current/15 focus-visible:outline-2 focus-visible:outline-offset-2">
        {speed}x
      </button>
    </div>
  );
}
