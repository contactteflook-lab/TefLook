import { Pause, Play } from "lucide-react";
import { useRef, useState } from "react";

const speeds = [1, 1.5, 2, 2.5, 3] as const;
const formatTime = (seconds: number) => {
  const wholeSeconds = Math.floor(seconds);
  return `${Math.floor(wholeSeconds / 60)}:${String(wholeSeconds % 60).padStart(2, "0")}`;
};

export function VoiceNotePlayer({ mediaId, label }: { mediaId?: string | null; label: string }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [position, setPosition] = useState(0);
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

  const progress = duration ? Math.min(position / duration, 1) * 100 : 0;

  return (
    <div role="group" aria-label={label} className="flex w-72 max-w-full items-center gap-1.5 md:gap-2">
      <audio ref={audioRef} preload="metadata" src={`/api/admin/whatsapp/media/${encodeURIComponent(mediaId)}`}
        onDurationChange={({ currentTarget }) => setDuration(Number.isFinite(currentTarget.duration) ? currentTarget.duration : 0)}
        onTimeUpdate={({ currentTarget }) => setPosition(currentTarget.currentTime)}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
        onError={() => setFailed(true)} />
      <button type="button" aria-label={playing ? "Mettre en pause" : "Lire l’audio"} onClick={togglePlayback}
        className="grid size-8 shrink-0 place-items-center rounded-full bg-current/10 hover:bg-current/15 focus-visible:outline-2 focus-visible:outline-offset-2">
        {playing ? <Pause size={16} fill="currentColor" aria-hidden="true" /> : <Play size={16} fill="currentColor" aria-hidden="true" />}
      </button>
      <input type="range" aria-label="Position de lecture" aria-valuetext={`${formatTime(position)} / ${formatTime(duration)}`}
        min={0} max={duration || 1} step="any" value={Math.min(position, duration)} disabled={!duration}
        onChange={({ currentTarget }) => {
          const audio = audioRef.current;
          if (!audio) return;
          audio.currentTime = currentTarget.valueAsNumber;
          setPosition(audio.currentTime);
        }}
        style={{ backgroundImage: `linear-gradient(to right, #4B9393 ${progress}%, color-mix(in srgb, currentColor 22%, transparent) ${progress}%)` }}
        className="h-7 min-w-0 flex-1 cursor-pointer touch-pan-y appearance-none rounded-full bg-size-[100%_4px] bg-center bg-no-repeat focus-visible:outline-2 disabled:cursor-default [&::-moz-range-thumb]:size-2.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-[#4B9393] [&::-webkit-slider-thumb]:size-2.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#4B9393]" />
      <span aria-hidden="true" className="shrink-0 text-[10px] tabular-nums opacity-80 md:text-[11px]">
        {formatTime(position)}{duration > 0 && ` / ${formatTime(duration)}`}
      </span>
      <button type="button" aria-label={`Vitesse de lecture ${speed}x. Changer la vitesse`} onClick={cycleSpeed}
        className="min-w-9 shrink-0 rounded-full bg-current/10 px-2 py-1 text-[11px] font-semibold tabular-nums hover:bg-current/15 focus-visible:outline-2 focus-visible:outline-offset-2">
        {speed}x
      </button>
    </div>
  );
}
