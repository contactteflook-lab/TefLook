"use client";

import { useEffect, useId, useRef, useState } from "react";
import { GUIDE_HTML_PREFIX, guideBodyHtml, guideLink } from "@/lib/guide-body";
import { escapeResearchHtml } from "@/lib/research-html";
import { guideImageAccept, uploadGuideImage } from "@/lib/guide-image-upload";
import { guideBodyClass } from "./GuideMarkdown";
import { GuideCover } from "./GuideContent";

type UploadProps = { onUploadState: (uploading: boolean) => void };

const formats = [
  ["H2", "formatBlock", "h2"], ["H3", "formatBlock", "h3"],
  ["Gras", "bold", ""], ["Italique", "italic", ""],
  ["Liste à puces", "insertUnorderedList", ""], ["Citation", "formatBlock", "blockquote"],
] as const;

export function GuideEditor({ label, source, onChange, rtl = false, disabled = false, onUploadState }: UploadProps & {
  label: string; source: string; onChange: (value: string) => void; rtl?: boolean; disabled?: boolean;
}) {
  const id = useId();
  const initial = useRef(source);
  const editor = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const bookmark = useRef<Range | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (editor.current) editor.current.innerHTML = guideBodyHtml(initial.current);
    function rememberSelection() {
      const selection = window.getSelection();
      if (!selection?.rangeCount) return;
      const range = selection.getRangeAt(0);
      if (editor.current?.contains(range.commonAncestorContainer)) bookmark.current = range.cloneRange();
    }
    document.addEventListener("selectionchange", rememberSelection);
    return () => document.removeEventListener("selectionchange", rememberSelection);
  }, []);

  function change() {
    const node = editor.current;
    if (!node) return;
    onChange(node.textContent?.trim() || node.querySelector("img") ? GUIDE_HTML_PREFIX + node.innerHTML : "");
  }

  function restore(range = bookmark.current) {
    const node = editor.current;
    if (!node) return;
    const target = range && node.contains(range.commonAncestorContainer) ? range : document.createRange();
    if (target !== range) {
      target.selectNodeContents(node);
      target.collapse(false);
    }
    node.focus();
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(target);
  }

  function format(command: string, argument: string) {
    restore();
    document.execCommand(command, false, argument);
    change();
  }

  function addLink() {
    if (!bookmark.current || bookmark.current.collapsed) {
      setError("Sélectionnez le texte à transformer en lien.");
      return;
    }
    setError("");
    setLink("");
  }

  function saveLink() {
    const href = guideLink(link ?? "");
    if (!href) {
      setError("Utilisez une adresse relative commençant par / ou un lien HTTPS.");
      return;
    }
    format("createLink", href);
    setLink(null);
    setError("");
  }

  async function insertImage(file: File | undefined) {
    if (!file || uploading) return;
    const target = bookmark.current?.cloneRange();
    const alt = window.prompt("Décrivez l’image (laissez vide si elle est décorative).", "");
    if (alt === null) return;
    setError("");
    setUploading(true);
    onUploadState(true);
    try {
      const url = await uploadGuideImage(file);
      restore(target);
      document.execCommand("insertHTML", false, '<img src="' + escapeResearchHtml(url) + '" alt="' + escapeResearchHtml(alt) + '">');
      change();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Échec de l’envoi de l’image.");
    } finally {
      setUploading(false);
      onUploadState(false);
    }
  }

  return (
    <div className="grid gap-2">
      <span id={id} className="font-semibold">{label}</span>
      <div role="group" aria-label={"Mise en forme — " + label} className="flex flex-wrap gap-1.5"
        onMouseDown={(event) => { if (event.target instanceof HTMLButtonElement) event.preventDefault(); }}>
        {formats.map(([name, command, argument]) =>
          <button key={command + argument} type="button" disabled={uploading} onClick={() => format(command, argument)}>{name}</button>)}
        <button type="button" disabled={uploading} onClick={addLink}>Lien</button>
        <button type="button" disabled={uploading} onClick={() => picker.current?.click()}>{uploading ? "Envoi…" : "Insérer une image"}</button>
      </div>
      {link !== null && <div className="flex flex-wrap items-end gap-2">
        <label>Adresse du lien
          <input value={link} placeholder="/guides/mon-guide ou https://…" onChange={(event) => setLink(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") { event.preventDefault(); saveLink(); }
              if (event.key === "Escape") { setLink(null); setError(""); restore(); }
            }} />
        </label>
        <button type="button" onClick={saveLink}>Appliquer</button>
        <button type="button" onClick={() => { setLink(null); setError(""); restore(); }}>Annuler</button>
      </div>}
      <input ref={picker} type="file" hidden accept={guideImageAccept} onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        void insertImage(file);
      }} />
      <div ref={editor} contentEditable={!disabled} suppressContentEditableWarning role="textbox" aria-multiline="true"
        aria-disabled={disabled}
        aria-labelledby={id} dir={rtl ? "rtl" : "ltr"}
        className={guideBodyClass + " min-h-40 rounded-lg border border-[#4B9393]/40 bg-card p-3 text-foreground focus-visible:outline-2 focus-visible:outline-[#4B9393]"}
        onInput={change}
        onPaste={(event) => {
          event.preventDefault();
          document.execCommand("insertText", false, event.clipboardData.getData("text/plain"));
          change();
        }}
        onDrop={(event) => event.preventDefault()} />
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    </div>
  );
}

export function GuideCoverUpload({ url, alt, onUploaded, onUploadState, onAltChange, onRemove }: UploadProps & {
  url: string | null; alt: string | null; onUploaded: (url: string) => void;
  onAltChange: (alt: string) => void; onRemove: () => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<number>();
  const [error, setError] = useState("");
  return (
    <div className="grid gap-3">
      {url && <div className="w-full max-w-sm overflow-hidden rounded-xl"><GuideCover url={url} alt={alt} /></div>}
      <label>{url ? "Remplacer la couverture" : "Téléverser une couverture"}
        <input type="file" accept={guideImageAccept} disabled={uploading} onChange={async (event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (!file) return;
          setError("");
          setProgress(undefined);
          setUploading(true);
          onUploadState(true);
          try { onUploaded(await uploadGuideImage(file, setProgress)); }
          catch (failure) { setError(failure instanceof Error ? failure.message : "Échec de l’envoi de la couverture."); }
          finally { setUploading(false); onUploadState(false); }
        }} />
      </label>
      {uploading && <div className="grid gap-1">
        <p role="status" className="text-sm">{progress === undefined ? "Préparation de l’image…" : progress === 100 ? "Validation et stockage…" : `Envoi de la couverture · ${progress} %`}</p>
        <progress aria-label="Envoi de la couverture" max={100} value={progress === 100 ? undefined : progress} className="w-full max-w-sm accent-primary" />
      </div>}
      {url && <>
        <label>Texte alternatif de la couverture
          <input value={alt ?? ""} maxLength={250} disabled={uploading} onChange={(event) => onAltChange(event.target.value)} />
        </label>
        <button type="button" disabled={uploading} onClick={() => { onRemove(); setError(""); }}>Retirer la couverture</button>
      </>}
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    </div>
  );
}
