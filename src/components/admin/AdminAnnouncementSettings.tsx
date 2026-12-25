"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import { Button } from "@/components/ui/button";
import {
  ANNOUNCEMENT_MAX_LINK_LENGTH,
  ANNOUNCEMENT_MAX_MESSAGES,
  ANNOUNCEMENT_MAX_TEXT_LENGTH,
  isAnnouncementLink,
  type AnnouncementMessage,
  type AnnouncementPublication,
  type AnnouncementTranslation,
} from "@/lib/announcement";
import type { Locale } from "@/lib/teflook-language";

const inputClass = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm";

async function readPublication(response: Response): Promise<AnnouncementPublication> {
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error ?? "La barre d’annonce est indisponible.");
  return data;
}

export function AdminAnnouncementSettings({ placement = "storefront" }: { placement?: "storefront" | "product" }) {
  const languages: Locale[] = placement === "product" ? ["fr", "ar"] : ["fr"];
  const endpoint = placement === "product" ? "/api/admin/announcement?placement=product" : "/api/admin/announcement";
  const heading = `announcement-settings-${placement}`;
  const title = placement === "product" ? "Bandeau des fiches produit" : "Barre d’annonce";
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const editable = isSuperAdmin || permissions.whatsapp_support.edit;
  const [draft, setDraft] = useState<AnnouncementPublication | null>(null);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean; conflict?: boolean }>();

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const persisted = await readPublication(await fetch(endpoint, {
          cache: "no-store",
          signal: controller.signal,
        }));
        if (!controller.signal.aborted) setDraft(persisted);
      } catch (error) {
        if (!controller.signal.aborted) setFeedback({ text: (error as Error).message, error: true });
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [endpoint, reload]);

  function reloadPublication() {
    setLoading(true);
    setDraft(null);
    setFeedback(undefined);
    setReload((previous) => previous + 1);
  }

  function changeMessages(messages: AnnouncementMessage[]) {
    if (!draft) return;
    setDraft({ ...draft, config: { ...draft.config, messages } });
    if (!feedback?.conflict) setFeedback(undefined);
  }

  function updateMessage(index: number, patch: Partial<AnnouncementMessage>) {
    if (!draft) return;
    changeMessages(draft.config.messages.map((message, position) =>
      position === index ? { ...message, ...patch } : message
    ));
  }

  function updateTranslation(index: number, locale: Locale, patch: Partial<AnnouncementTranslation>) {
    const message = draft?.config.messages[index];
    if (!message) return;
    updateMessage(index, locale === "ar" ? { ar: { ...message.ar, ...patch } } : patch);
  }

  function moveMessage(index: number, direction: -1 | 1) {
    if (!draft) return;
    const messages = [...draft.config.messages];
    const [message] = messages.splice(index, 1);
    messages.splice(index + direction, 0, message);
    changeMessages(messages);
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !editable || loading || saving || feedback?.conflict) return;
    const invalidIndex = draft.config.messages.findIndex((message) =>
      (!message.text.trim() && (placement !== "product" || !message.ar?.text?.trim()))
      || !isAnnouncementLink(message.href.trim()) || !isAnnouncementLink(message.ar?.href?.trim() ?? "")
    );
    if (invalidIndex !== -1) {
      setFeedback({
        error: true,
        text: placement === "product"
          ? `Vérifiez la phrase ${invalidIndex + 1}. Saisissez un texte en FR ou en AR et utilisez un lien commençant par /, https:// ou http://.`
          : `Vérifiez la phrase ${invalidIndex + 1}. Le texte est obligatoire et le lien doit commencer par /, https:// ou http://.`,
      });
      return;
    }

    setSaving(true);
    setFeedback(undefined);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      if (response.status === 409) {
        setFeedback({
          error: true,
          conflict: true,
          text: "Une autre version a été publiée. Rechargez-la pour pouvoir publier à nouveau.",
        });
        return;
      }
      setDraft(await readPublication(response));
      setFeedback({ text: "Barre d’annonce publiée." });
    } catch (error) {
      setFeedback({ text: (error as Error).message, error: true });
    } finally {
      setSaving(false);
    }
  }

  const messages = draft?.config.messages ?? [];

  return (
    <section aria-labelledby={heading} className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <h2 id={heading} className="font-display text-xl font-bold">{title}</h2>
      {!editable && <AdminReadOnlyBanner />}
      {loading && <p role="status" className="text-sm">Chargement de la version publiée…</p>}
      {draft && (
        <form onSubmit={publish}>
          <fieldset disabled={!editable || loading || saving} className="min-w-0 space-y-4">
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={draft.config.enabled} onChange={(event) => {
                setDraft({ ...draft, config: { ...draft.config, enabled: event.target.checked } });
                if (!feedback?.conflict) setFeedback(undefined);
              }} />
              Afficher la barre d’annonce
            </label>
            {messages.length === 0 && <p className="text-sm text-muted-foreground">Aucune phrase.</p>}
            <ol className="space-y-3">
              {messages.map((message, index) => (
                <li key={message.id} className="grid gap-3 rounded-xl border border-border p-3 sm:grid-cols-2">
                  {placement === "product" ? (
                    languages.map((language) => {
                      const translation = language === "ar" ? message.ar : message;
                      const suffix = ` (${language.toUpperCase()})`;
                      return (
                        <div key={language} className="space-y-2">
                          <label className="grid gap-1 text-sm">
                            Phrase {index + 1}{suffix}
                            <input required={false} className={inputClass} lang={language}
                              dir={language === "ar" ? "rtl" : "ltr"}
                              maxLength={ANNOUNCEMENT_MAX_TEXT_LENGTH} value={translation?.text ?? ""}
                              onChange={(event) => updateTranslation(index, language, { text: event.target.value })} />
                          </label>
                          <label className="grid gap-1 text-sm">
                            Lien{suffix} (facultatif)
                            <input className={inputClass} dir="ltr" maxLength={ANNOUNCEMENT_MAX_LINK_LENGTH}
                              value={translation?.href ?? ""}
                              onChange={(event) => updateTranslation(index, language, { href: event.target.value })} />
                          </label>
                        </div>
                      );
                    })
                  ) : (
                    <>
                      <label className="grid gap-1 text-sm">
                        Phrase {index + 1} (FR)
                        <input required className={inputClass} lang="fr" dir="ltr"
                          maxLength={ANNOUNCEMENT_MAX_TEXT_LENGTH} value={message.text ?? ""}
                          onChange={(event) => updateTranslation(index, "fr", { text: event.target.value })} />
                      </label>
                      <label className="grid gap-1 text-sm">
                        Texte (AR)
                        <input className={`${inputClass} text-right`} lang="ar" dir="rtl"
                          placeholder="النص بالعربية (اختياري)"
                          maxLength={ANNOUNCEMENT_MAX_TEXT_LENGTH} value={message.ar?.text ?? ""}
                          onChange={(event) => updateTranslation(index, "ar", { text: event.target.value })} />
                      </label>
                      <label className="grid gap-1 text-sm sm:col-span-2">
                        Lien (facultatif)
                        <input className={inputClass} dir="ltr" maxLength={ANNOUNCEMENT_MAX_LINK_LENGTH}
                          value={message.href ?? ""}
                          onChange={(event) => updateTranslation(index, "fr", { href: event.target.value })} />
                      </label>
                    </>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={message.visible} aria-label={`Afficher la phrase ${index + 1}`}
                        onChange={(event) => updateMessage(index, { visible: event.target.checked })} />
                      {message.visible ? "Visible" : "Masqué"}
                    </label>
                    <div className="flex gap-1">
                      <Button type="button" size="icon" variant="outline" disabled={index === 0}
                        aria-label={`Monter la phrase ${index + 1}`} onClick={() => moveMessage(index, -1)}>
                        <ArrowUp />
                      </Button>
                      <Button type="button" size="icon" variant="outline" disabled={index === messages.length - 1}
                        aria-label={`Descendre la phrase ${index + 1}`} onClick={() => moveMessage(index, 1)}>
                        <ArrowDown />
                      </Button>
                      <Button type="button" size="icon" variant="outline"
                        aria-label={`Supprimer la phrase ${index + 1}`}
                        onClick={() => changeMessages(messages.filter(({ id }) => id !== message.id))}>
                        <Trash2 />
                      </Button>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
            {editable && (
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" disabled={messages.length >= ANNOUNCEMENT_MAX_MESSAGES}
                  onClick={() => changeMessages([...messages, { id: crypto.randomUUID(), text: "", href: "", visible: true }])}>
                  <Plus />
                  Ajouter une phrase
                </Button>
                <Button type="submit" disabled={feedback?.conflict}>
                  {saving ? "Publication…" : "Publier la barre"}
                </Button>
              </div>
            )}
          </fieldset>
        </form>
      )}
      {feedback && (
        <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "text-sm text-destructive" : "text-sm"}>
          {feedback.text}
        </p>
      )}
      {!loading && (!draft || feedback?.conflict) && (
        <Button type="button" variant="outline" onClick={reloadPublication}>
          {draft ? "Abandonner mes modifications et recharger" : "Réessayer"}
        </Button>
      )}
    </section>
  );
}
