"use client";

import { AudioLines, MessageCircle, Mic, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PERSONA_AUDIO_EXTENSIONS, PERSONA_AUDIO_MAX_BYTES } from "@/lib/customer-persona";

const recordingFormats = [
  { mimeType: "audio/webm;codecs=opus", extension: "webm" },
  { mimeType: "audio/ogg;codecs=opus", extension: "ogg" },
  { mimeType: "audio/mp4", extension: "m4a" },
];

export function PersonaAudioCollection({ busy, onAudio, onWhatsApp }: {
  busy: boolean;
  onAudio: (file: File) => Promise<boolean>;
  onWhatsApp: () => Promise<void>;
}) {
  const [file, setFile] = useState<File>();
  const [micState, setMicState] = useState<"idle" | "opening" | "recording" | "stopping">("idle");
  const [error, setError] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const active = recorder.current;
      if (active) {
        if (active.state !== "inactive") active.stop();
        active.stream.getTracks().forEach((track) => track.stop());
        recorder.current = null;
      }
    };
  }, []);

  function selectAudio(selected?: File) {
    setError("");
    if (selected && (!selected.size || selected.size > PERSONA_AUDIO_MAX_BYTES)) {
      setError("Choisissez un audio non vide de 4 Mo maximum.");
      setFile(undefined);
      if (input.current) input.current.value = "";
      return;
    }
    setFile(selected);
  }

  function stopRecording() {
    const active = recorder.current;
    if (active?.state === "recording") {
      setMicState("stopping");
      active.stop();
    }
  }

  async function startRecording() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Le microphone est indisponible dans ce navigateur. Vous pouvez importer un fichier audio.");
      return;
    }
    const format = recordingFormats.find(({ mimeType }) => MediaRecorder.isTypeSupported(mimeType));
    if (!format) {
      setError("Ce navigateur ne propose pas de format d’enregistrement compatible.");
      return;
    }
    setError("");
    setMicState("opening");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const active = new MediaRecorder(stream, { mimeType: format.mimeType, audioBitsPerSecond: 64000 });
      recorder.current = active;
      const chunks: Blob[] = [];
      let size = 0;
      let failed = false;
      active.ondataavailable = ({ data }) => {
        size += data.size;
        if (size <= PERSONA_AUDIO_MAX_BYTES && data.size) chunks.push(data);
        if (mounted.current && size >= PERSONA_AUDIO_MAX_BYTES) stopRecording();
      };
      active.onerror = () => { failed = true; };
      active.onstop = () => {
        active.stream.getTracks().forEach((track) => track.stop());
        if (!mounted.current || recorder.current !== active) return;
        recorder.current = null;
        setMicState("idle");
        if (failed || size > PERSONA_AUDIO_MAX_BYTES || !size) {
          setError(size > PERSONA_AUDIO_MAX_BYTES ? "L’enregistrement dépasse 4 Mo." : "L’enregistrement audio a échoué.");
          return;
        }
        if (input.current) input.current.value = "";
        selectAudio(new File(chunks, `enregistrement.${format.extension}`, { type: active.mimeType }));
      };
      active.start(250);
      setMicState("recording");
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      recorder.current = null;
      if (mounted.current) {
        setMicState("idle");
        setError("Impossible d’accéder au microphone. Vérifiez les autorisations ou importez un fichier.");
      }
    }
  }

  return (
    <form className="persona-panel persona-form persona-audio-collection" onSubmit={async (event) => {
      event.preventDefault();
      if (!busy && micState === "idle" && file && await onAudio(file)) {
        setFile(undefined);
        if (input.current) input.current.value = "";
      }
    }}>
      <h2>Collecte audio et WhatsApp</h2>
      <label>Fichier audio · 4 Mo maximum
        <input ref={input} type="file" accept={PERSONA_AUDIO_EXTENSIONS.join(",")} disabled={busy || micState !== "idle"}
          onChange={(event) => selectAudio(event.target.files?.[0])} />
      </label>
      {file && <p className="persona-muted">{file.name}</p>}
      {micState !== "idle" && <p role="status" className="persona-muted">
        {micState === "recording" ? "Enregistrement en cours…" : micState === "opening" ? "Accès au microphone…" : "Préparation de l’audio…"}
      </p>}
      {error && <p className="persona-error" role="alert">{error}</p>}
      <div className="persona-actions">
        {micState === "recording"
          ? <button type="button" onClick={stopRecording}><Square size={16} /> Arrêter l’enregistrement</button>
          : <button type="button" disabled={busy || micState !== "idle"} onClick={() => void startRecording()}>
            <Mic size={16} /> Enregistrer au micro
          </button>}
        <button type="submit" className="persona-primary" disabled={busy || micState !== "idle" || !file}>
          <AudioLines size={16} /> Analyser l’audio
        </button>
        <button type="button" disabled={busy || micState !== "idle"} onClick={() => void onWhatsApp()}>
          <MessageCircle size={16} /> Analyser WhatsApp Inbox
        </button>
      </div>
    </form>
  );
}
