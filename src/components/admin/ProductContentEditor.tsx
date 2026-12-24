"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { COLLECTION_COVER_ACCEPT, compressCollectionCover } from "@/lib/compress-image";
import {
  ADMIN_PRODUCT_CONTENT_API, createProductBlock, MAX_PRODUCT_BLOCKS, PRODUCT_MEDIA_LIMIT,
  productBlockLabels, type ProductBlock, type ProductBlockLayout,
  type ProductBlockText, type ProductContentPublication,
} from "@/lib/product-content";
import type { Locale } from "@/lib/teflook-language";

const fieldClass = "w-full rounded-lg border border-border bg-background px-3 py-2";
const blockTypes = Object.keys(productBlockLabels) as ProductBlock["type"][];
const richCommands = [
  ["Gras", "bold", ""],
  ["Italique", "italic", ""],
  ["Titre", "formatBlock", "h3"],
  ["Paragraphe", "formatBlock", "p"],
  ["Liste à puces", "insertUnorderedList", ""],
  ["Liste numérotée", "insertOrderedList", ""],
] as const;

function RichTextEditor({ html, locale, disabled, onChange }: {
  html: string; locale: Locale; disabled: boolean; onChange: (html: string) => void;
}) {
  const editor = useRef<HTMLDivElement>(null);
  const initialHtml = useRef(html);
  useEffect(() => {
    if (editor.current) editor.current.innerHTML = initialHtml.current;
  }, []);
  function format(command: string, value: string) {
    editor.current?.focus();
    document.execCommand(command, false, value);
    onChange(editor.current?.innerHTML ?? "");
  }
  return (
    <div className="space-y-2">
      <div role="group" aria-label="Mise en forme du texte" className="flex flex-wrap gap-1">
        {richCommands.map(([label, command, value]) => (
          <Button key={label} type="button" size="sm" variant="outline"
            onMouseDown={(event) => event.preventDefault()} onClick={() => format(command, value)}>
            {label}
          </Button>
        ))}
      </div>
      <div ref={editor} role="textbox" aria-label="Texte riche" aria-multiline="true" aria-readonly={disabled} tabIndex={0}
        lang={locale} dir={locale === "ar" ? "rtl" : "ltr"}
        contentEditable={!disabled} className={fieldClass + " min-h-28 break-words [&_h3]:text-lg [&_h3]:font-bold [&_ol]:list-decimal [&_ul]:list-disc [&_li]:ms-5"}
        onInput={(event) => onChange(event.currentTarget.innerHTML)}
        onPaste={(event) => {
          event.preventDefault();
          format("insertText", event.clipboardData.getData("text/plain"));
        }}
        onDrop={(event) => event.preventDefault()}
      />
    </div>
  );
}

async function responseData<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error ?? "Le contenu produit est indisponible.");
  return data;
}

type Screen = "mobile" | "desktop";

export function ProductContentEditor({ productId, editable }: { productId: string; editable: boolean }) {
  const endpoint = `${ADMIN_PRODUCT_CONTENT_API}?id=${encodeURIComponent(productId)}`;
  const [draft, setDraft] = useState<ProductContentPublication | null>(null);
  const [screen, setScreen] = useState<Screen>("mobile");
  const [locale, setLocale] = useState<Locale>("fr");
  const [type, setType] = useState<ProductBlock["type"]>("richText");
  const [pending, setPending] = useState<Record<string, File>>({});
  const [saving, setSaving] = useState(false);
  const [retry, setRetry] = useState(0);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();

  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, { cache: "no-store", signal: controller.signal })
      .then(responseData<ProductContentPublication>)
      .then((publication) => { if (!controller.signal.aborted) setDraft(publication); })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setFeedback({ text: error.message, error: true });
      });
    return () => controller.abort();
  }, [endpoint, retry]);

  const blocks = draft?.blocks ?? [];
  const ordered = [...blocks].sort((a, b) => a[screen].order - b[screen].order);

  function change(update: (blocks: ProductBlock[]) => ProductBlock[]) {
    setDraft((current) => current && { ...current, blocks: update(current.blocks) });
    setFeedback(undefined);
  }

  function updateBlock(id: string, update: (block: ProductBlock) => ProductBlock) {
    change((blocks) => blocks.map((block) => block.id === id ? update(block) : block));
  }

  function updateText(id: string, patch: ProductBlockText) {
    updateBlock(id, (block) => locale === "ar" ? { ...block, ar: { ...block.ar, ...patch } } : { ...block, ...patch });
  }

  function setLayout(id: string, patch: Partial<ProductBlockLayout>) {
    updateBlock(id, (block) => ({ ...block, [screen]: { ...block[screen], ...patch } }));
  }

  function move(index: number, direction: -1 | 1) {
    const order = ordered.map(({ id }) => id);
    [order[index], order[index + direction]] = [order[index + direction], order[index]];
    change((blocks) => blocks.map((block) => ({
      ...block, [screen]: { ...block[screen], order: order.indexOf(block.id) },
    })));
  }

  function remove(id: string) {
    change((blocks) => {
      const remaining = blocks.filter((block) => block.id !== id);
      const mobile = [...remaining].sort((a, b) => a.mobile.order - b.mobile.order).map(({ id }) => id);
      const desktop = [...remaining].sort((a, b) => a.desktop.order - b.desktop.order).map(({ id }) => id);
      return remaining.map((block) => ({
        ...block,
        mobile: { ...block.mobile, order: mobile.indexOf(block.id) },
        desktop: { ...block.desktop, order: desktop.indexOf(block.id) },
      }));
    });
    setPending((current) => {
      const files = { ...current };
      delete files[id];
      return files;
    });
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !editable || saving) return;

    setSaving(true);
    setFeedback(undefined);
    const staged: string[] = [];
    try {
      const { productBlocksSchema } = await import("@/lib/product-content-validation");
      const validation = productBlocksSchema.safeParse(draft.blocks);
      if (!validation.success) {
        const index = validation.error.issues[0]?.path[0];
        const invalid = typeof index === "number" ? draft.blocks[index] : null;
        setFeedback({
          text: invalid ? `Vérifiez le bloc « ${invalid.title || productBlockLabels[invalid.type]} » et ses champs.`
            : "Vérifiez les réglages du contenu.",
          error: true,
        });
        return;
      }
      if (blocks.some((block) => (block.type === "image" || block.type === "gif") && !block.mediaId && !pending[block.id])) {
        setFeedback({ text: "Sélectionnez un fichier pour chaque image ou GIF.", error: true });
        return;
      }

      const published = [];
      for (const block of validation.data) {
        const file = pending[block.id];
        if (!file || (block.type !== "image" && block.type !== "gif")) {
          published.push(block);
          continue;
        }
        const optimized = block.type === "image" ? await compressCollectionCover(file) : file;
        if (optimized.type !== (block.type === "image" ? "image/webp" : "image/gif") || optimized.size > PRODUCT_MEDIA_LIMIT) {
          throw new Error("Le fichier doit être un GIF ou une image compressée en WebP de 4 Mo maximum.");
        }
        const mediaId = crypto.randomUUID();
        staged.push(mediaId);
        const form = new FormData();
        form.set("file", optimized, block.type === "image" ? "image.webp" : file.name);
        form.set("kind", block.type);
        form.set("mediaId", mediaId);
        await responseData(await fetch(endpoint, { method: "POST", body: form }));
        published.push({ ...block, mediaId, src: "" });
      }

      const saved = await responseData<ProductContentPublication>(await fetch(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: draft.revision, blocks: published }),
      }));
      setDraft(saved);
      setPending({});
      setFeedback({ text: "Contenu publié sur la fiche produit." });
    } catch (error) {
      if (staged.length) {
        await fetch(endpoint, {
          method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify(staged),
        }).catch(() => {});
      }
      setFeedback({ text: (error as Error).message, error: true });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="product-content-editor-title" className="space-y-4 rounded-2xl border border-border bg-card p-4">
      <h2 id="product-content-editor-title" className="scroll-mt-24 text-lg font-bold">Contenu riche de la fiche</h2>
      {draft && (
        <form onSubmit={publish} className="space-y-4">
          <div className="flex gap-2" role="group" aria-label="Langue du contenu">
            {(["fr", "ar"] as const).map((language) => (
              <Button key={language} type="button" aria-pressed={locale === language}
                disabled={saving} variant={locale === language ? "default" : "outline"} onClick={() => setLocale(language)}>
                {language === "fr" ? "Français (FR)" : "Arabe (AR)"}
              </Button>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">Les contenus vides reprennent la version disponible dans l’autre langue.</p>
          <div className="flex gap-2" role="group" aria-label="Réglages par écran">
            {(["mobile", "desktop"] as const).map((device) => (
              <Button key={device} type="button" aria-pressed={screen === device}
                disabled={saving} variant={screen === device ? "default" : "outline"} onClick={() => setScreen(device)}>
                {device === "mobile" ? "Mobile" : "Desktop"}
              </Button>
            ))}
          </div>
          <fieldset disabled={!editable || saving} className="min-w-0 space-y-4">
            {!ordered.length && <p className="text-sm text-muted-foreground">Aucun bloc publié ou en cours d’édition.</p>}
            {ordered.map((block, index) => {
              const layout = block[screen];
              const localized: ProductBlockText = locale === "ar" ? block.ar ?? {} : block;
              const direction = locale === "ar" ? "rtl" : "ltr";
              return (
                <article key={block.id} className="min-w-0 space-y-3 rounded-xl border border-border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold">{productBlockLabels[block.type]}</h3>
                    <div className="flex gap-1">
                      <Button type="button" variant="outline" size="icon" aria-label={`Monter le bloc ${index + 1}`}
                        disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp /></Button>
                      <Button type="button" variant="outline" size="icon" aria-label={`Descendre le bloc ${index + 1}`}
                        disabled={index === ordered.length - 1} onClick={() => move(index, 1)}><ArrowDown /></Button>
                      <Button type="button" variant="outline" size="icon" aria-label={`Supprimer le bloc ${index + 1}`}
                        onClick={() => remove(block.id)}><Trash2 /></Button>
                    </div>
                  </div>

                  <label className="grid gap-1">Titre (facultatif)
                    <input className={fieldClass} value={localized.title ?? ""} maxLength={120} lang={locale} dir={direction}
                      onChange={(event) => updateText(block.id, { title: event.target.value })} />
                  </label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="grid gap-1">Lien (facultatif)
                      <input className={fieldClass} value={localized.href ?? ""} maxLength={2048} dir="ltr"
                        onChange={(event) => updateText(block.id, { href: event.target.value })} />
                    </label>
                    <label className="grid gap-1">Libellé du lien (facultatif)
                      <input className={fieldClass} value={localized.linkLabel ?? ""} maxLength={120} lang={locale} dir={direction}
                        onChange={(event) => updateText(block.id, { linkLabel: event.target.value })} />
                    </label>
                  </div>
                  {block.type === "richText" && <RichTextEditor key={`${draft.revision}-${locale}`} locale={locale}
                    html={localized.html ?? ""} disabled={!editable || saving} onChange={(html) => updateText(block.id, { html })} />}
                  {(block.type === "image" || block.type === "gif") && (
                    <>
                      <label className="grid gap-1">
                        {block.type === "gif" ? "Fichier GIF animé (4 Mo maximum)" : "Fichier image (converti en WebP)"}
                        <input className={fieldClass} type="file" key={draft.revision}
                          accept={block.type === "gif" ? "image/gif" : COLLECTION_COVER_ACCEPT}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) setPending((current) => ({ ...current, [block.id]: file }));
                          }} />
                      </label>
                      {pending[block.id] ? <p className="break-all text-sm">{pending[block.id].name}</p>
                        : block.src && (
                          // eslint-disable-next-line @next/next/no-img-element -- Preserve uploaded formats, including GIF animation.
                          <img src={block.src} alt={localized.alt ?? ""} className="max-h-28 max-w-full rounded-lg object-contain" />
                        )}
                      <label className="grid gap-1">Texte alternatif
                        <input className={fieldClass} value={localized.alt ?? ""} maxLength={240} lang={locale} dir={direction}
                          onChange={(event) => updateText(block.id, { alt: event.target.value })} />
                      </label>
                    </>
                  )}
                  {block.type === "youtube" && <label className="grid gap-1">Lien YouTube ou identifiant
                    <input className={fieldClass} value={localized.video ?? ""} maxLength={300} dir="ltr"
                      onChange={(event) => updateText(block.id, { video: event.target.value })} />
                  </label>}
                  {block.type === "code" && (["html", "css", "js"] as const).map((field) => (
                    <label key={field} className="grid gap-1">{field === "js" ? "JavaScript (facultatif)" : field.toUpperCase()}
                      <textarea className={fieldClass + " font-mono"} dir="ltr" rows={field === "html" ? 5 : 3}
                        value={localized[field] ?? ""} maxLength={field === "html" ? 18000 : 12000}
                        onChange={(event) => updateText(block.id, { [field]: event.target.value })} />
                    </label>
                  ))}

                  <div className="grid gap-2 border-t border-border pt-3 sm:grid-cols-2 lg:grid-cols-4">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={layout.visible}
                        onChange={(event) => setLayout(block.id, { visible: event.target.checked })} />
                      {layout.visible ? "Visible" : "Masqué"}
                    </label>
                    <label className="grid gap-1">Espacement (px)
                      <input className={fieldClass} type="number" min={0} max={96} value={layout.spacing}
                        onChange={(event) => setLayout(block.id, { spacing: Number(event.target.value) })} />
                    </label>
                    <label className="grid gap-1">Largeur (%)
                      <input className={fieldClass} type="number" min={25} max={100} value={layout.width}
                        onChange={(event) => setLayout(block.id, { width: Number(event.target.value) })} />
                    </label>
                    <label className="grid gap-1">Alignement
                      <select className={fieldClass} value={layout.align}
                        onChange={(event) => setLayout(block.id, { align: event.target.value as ProductBlockLayout["align"] })}>
                        <option value="start">Début</option><option value="center">Centre</option><option value="end">Fin</option>
                      </select>
                    </label>
                    {block.type === "code" && <label className="grid gap-1">Hauteur du cadre (px)
                      <input className={fieldClass} type="number" min={100} max={1600} value={layout.height}
                        onChange={(event) => setLayout(block.id, { height: Number(event.target.value) })} />
                    </label>}
                  </div>
                </article>
              );
            })}
            {editable && (
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label="Type de bloc" className={fieldClass + " sm:w-auto"} value={type}
                  onChange={(event) => setType(event.target.value as ProductBlock["type"])}>
                  {blockTypes.map((value) => <option key={value} value={value}>{productBlockLabels[value]}</option>)}
                </select>
                <Button type="button" variant="outline" disabled={blocks.length >= MAX_PRODUCT_BLOCKS}
                  onClick={() => change((current) => [...current, createProductBlock(type, current.length)])}>
                  <Plus /> Ajouter un bloc
                </Button>
                <Button type="submit">{saving ? "Publication…" : "Publier les blocs"}</Button>
              </div>
            )}
          </fieldset>
        </form>
      )}
      {feedback && <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "text-sm text-destructive" : "text-sm"}>{feedback.text}</p>}
      {!draft && (feedback?.error
        ? <Button type="button" variant="outline" onClick={() => { setFeedback(undefined); setRetry((n) => n + 1); }}>Réessayer</Button>
        : <p role="status">Chargement des blocs…</p>)}
    </section>
  );
}
