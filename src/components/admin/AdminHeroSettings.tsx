"use client";

import { ArrowDown, ArrowUp, ImagePlus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AdminHeroCrop } from "@/components/admin/AdminHeroCrop";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_HERO_FOCAL, HERO_DIMENSIONS, HERO_MAX_INTERVAL, HERO_MAX_SLIDES, HERO_MIN_INTERVAL,
  type HeroConfig, type HeroGroup, type HeroSlide, type HeroType, type HeroView,
} from "@/lib/hero";
import { HERO_IMAGE_ACCEPT, prepareHeroMedia, sendHeroMedia } from "@/lib/hero-upload";

const endpoint = "/api/admin/hero";
const emptyGroup: HeroGroup<DraftSlide> = { type: "image", slides: [] };
const views = ["desktop", "mobile"] as const;
const groupLabels = { shared: "Médias partagés", desktop: "Desktop", mobile: "Mobile" };
type Group = keyof typeof groupLabels;
type DraftSlide = HeroSlide & { blob?: Blob };
type Draft = {
  mode: HeroConfig["mode"];
  intervalSeconds: number;
  groups: Record<Group, HeroGroup<DraftSlide>>;
};
type Published = { revision: number; config: HeroConfig; cleanupPending?: boolean };

function toDraft(config: HeroConfig): Draft {
  return {
    mode: config.mode,
    intervalSeconds: config.intervalSeconds,
    groups: config.mode === "shared"
      ? { shared: config.shared, desktop: emptyGroup, mobile: emptyGroup }
      : { shared: emptyGroup, desktop: config.desktop, mobile: config.mobile },
  };
}

async function readResponse(response: Response) {
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? "Le service Hero est indisponible.");
  return data;
}

export function AdminHeroSettings() {
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const editable = isSuperAdmin || permissions.whatsapp_support.edit;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [revision, setRevision] = useState(0);
  const [reload, setReload] = useState(0);
  const [selection, setSelection] = useState<Partial<Record<Group, string>>>({});
  const [busy, setBusy] = useState("");
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const [cleanupPending, setCleanupPending] = useState(false);
  const localUrls = useRef(new Set<string>());

  useEffect(() => {
    const urls = localUrls.current;
    const controller = new AbortController();
    async function load() {
      try {
        const published: Published = await readResponse(await fetch(endpoint, { signal: controller.signal }));
        if (controller.signal.aborted) return;
        setDraft(toDraft(published.config));
        setRevision(published.revision);
      } catch (error) {
        if (!controller.signal.aborted) setFeedback({ text: (error as Error).message, error: true });
      }
    }
    void load();
    return () => {
      controller.abort();
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, [reload]);

  function release(slide?: DraftSlide) {
    if (slide?.blob && localUrls.current.delete(slide.url)) URL.revokeObjectURL(slide.url);
  }

  function updateGroup(group: Group, update: (current: HeroGroup<DraftSlide>) => HeroGroup<DraftSlide>) {
    setDraft((current) => current && { ...current, groups: { ...current.groups, [group]: update(current.groups[group]) } });
  }

  async function addMedia(group: Group, type: HeroType, files: File[], replacement?: DraftSlide) {
    setFeedback(undefined);
    const prepared: DraftSlide[] = [];
    setBusy("Préparation du média…");
    try {
      for (const file of files) {
        const blob = await prepareHeroMedia(file, type, setBusy);
        const url = URL.createObjectURL(blob);
        localUrls.current.add(url);
        prepared.push({
          id: crypto.randomUUID(), url, blob,
          focalDesktop: replacement?.focalDesktop ?? DEFAULT_HERO_FOCAL,
          focalMobile: replacement?.focalMobile ?? DEFAULT_HERO_FOCAL,
        });
      }
      updateGroup(group, (current) => ({
        ...current,
        slides: replacement
          ? current.slides.map((slide) => slide.id === replacement.id ? prepared[0] : slide)
          : [...current.slides, ...prepared],
      }));
      release(replacement);
      setSelection((current) => ({ ...current, [group]: prepared[0].id }));
    } catch (error) {
      prepared.forEach(release);
      setFeedback({ text: (error as Error).message, error: true });
    } finally {
      setBusy("");
    }
  }

  async function discardBatch(batch: string) {
    const result = await readResponse(await fetch(`${endpoint}?batch=${batch}`, { method: "DELETE" }));
    setCleanupPending(result.cleanupPending);
  }

  async function save() {
    if (!draft || busy || !editable) return;
    const snapshot = draft;
    setFeedback(undefined);
    setBusy("Enregistrement du Hero…");
    const batch = crypto.randomUUID();
    try {
      async function uploadGroup(name: Group) {
        const group = snapshot.groups[name];
        const slides = [];
        for (const { id, blob, focalDesktop, focalMobile } of group.slides) {
          slides.push({ id: blob ? await sendHeroMedia(batch, blob, setBusy) : id, focalDesktop, focalMobile });
        }
        return { type: group.type, slides };
      }

      const { mode } = snapshot;
      const intervalSeconds = Math.min(HERO_MAX_INTERVAL, Math.max(HERO_MIN_INTERVAL, snapshot.intervalSeconds));
      const config: HeroConfig<Omit<HeroSlide, "url">> = mode === "shared"
        ? { mode, intervalSeconds, shared: await uploadGroup("shared") }
        : { mode, intervalSeconds, desktop: await uploadGroup("desktop"), mobile: await uploadGroup("mobile") };
      setBusy("Publication et nettoyage des anciens médias…");
      const result: Published = await readResponse(await fetch(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision, batch, config }),
      }));
      Object.values(snapshot.groups).forEach(({ slides }) => slides.forEach(release));
      setDraft(toDraft(result.config));
      setRevision(result.revision);
      setCleanupPending(Boolean(result.cleanupPending));
      setFeedback({ text: "Hero publié." });
    } catch (error) {
      await discardBatch(batch).catch(() => setCleanupPending(true));
      setFeedback({ text: (error as Error).message, error: true });
    } finally {
      setBusy("");
    }
  }

  async function retryCleanup() {
    setBusy("Nettoyage des anciens médias…");
    try {
      await discardBatch(crypto.randomUUID());
    } catch {
      setCleanupPending(true);
    } finally {
      setBusy("");
    }
  }

  const groups: Group[] = draft?.mode === "separate" ? [...views] : ["shared"];
  const hasRotation = groups.some((group) => (draft?.groups[group].slides.length ?? 0) > 1);

  return (
    <section id="hero" className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-6" aria-labelledby="hero-settings-title">
      <h2 id="hero-settings-title" className="font-display text-xl font-bold">Hero de la page d’accueil</h2>
      <dl className="grid gap-2 rounded-lg bg-muted p-3 text-sm sm:grid-cols-2">
        {views.map((view) => (
          <div key={view}>
            <dt className="font-semibold">{groupLabels[view]}</dt>
            <dd>Image {HERO_DIMENSIONS[view].image.join(" × ")} px ({view === "desktop" ? "ratio large" : "4:5"})</dd>
            <dd>Vidéo {HERO_DIMENSIONS[view].video.join(" × ")} px ({view === "desktop" ? "16:9" : "9:16"}, MP4 H.264)</dd>
          </div>
        ))}
      </dl>
      {!editable && <AdminReadOnlyBanner />}
      {draft && (
        <fieldset disabled={Boolean(busy) || !editable} className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-end gap-4">
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              Mode
              <select
                className="w-full rounded-md border bg-background p-2"
                value={draft.mode}
                onChange={(event) => setDraft({ ...draft, mode: event.currentTarget.value as Draft["mode"] })}
              >
                <option value="shared">Partagé avec recadrage Desktop/Mobile</option>
                <option value="separate">Séparé Desktop / Mobile</option>
              </select>
            </label>
            {hasRotation && (
              <label className="grid gap-1 text-sm font-medium">
                Durée par slide (secondes)
                <input
                  type="number"
                  min={HERO_MIN_INTERVAL}
                  max={HERO_MAX_INTERVAL}
                  step="any"
                  className="w-28 rounded-md border bg-background p-2"
                  value={draft.intervalSeconds}
                  onChange={(event) => {
                    const seconds = event.currentTarget.valueAsNumber;
                    if (Number.isFinite(seconds)) setDraft({ ...draft, intervalSeconds: seconds });
                  }}
                />
              </label>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Une vue vide affiche la bannière d’origine. Enregistrer publie le mode affiché et supprime les médias qui ne sont plus utilisés.
          </p>

          {groups.map((name) => {
            const group = draft.groups[name];
            const selected = group.slides.find((slide) => slide.id === selection[name]) ?? group.slides[0];
            const accepts = group.type === "image" ? HERO_IMAGE_ACCEPT : "video/*";
            const move = (index: number, to: number) => updateGroup(name, (current) => {
              const slides = [...current.slides];
              [slides[index], slides[to]] = [slides[to], slides[index]];
              return { ...current, slides };
            });

            return (
              <div key={name} className="space-y-3 rounded-lg border p-3 sm:p-4">
                <div className="flex flex-wrap items-end gap-3">
                  <label className="grid gap-1 text-sm font-semibold">
                    {groupLabels[name]}
                    <select
                      className="rounded-md border bg-background p-2 text-sm font-normal"
                      value={group.type}
                      onChange={(event) => {
                        const type = event.currentTarget.value as HeroType;
                        group.slides.forEach(release);
                        updateGroup(name, () => ({ type, slides: [] }));
                      }}
                    >
                      <option value="image">Image</option>
                      <option value="video">Vidéo</option>
                    </select>
                  </label>
                  {group.slides.length < HERO_MAX_SLIDES && (
                    <label className="min-w-0 space-y-1 text-sm">
                      <span className="flex items-center gap-1 font-medium"><ImagePlus size={16} /> Ajouter ({group.slides.length}/{HERO_MAX_SLIDES})</span>
                      <input
                        className="w-full max-w-64 text-xs file:me-2 file:rounded file:border file:bg-muted file:px-2 file:py-1"
                        type="file"
                        accept={accepts}
                        multiple
                        onChange={(event) => {
                          const files = Array.from(event.currentTarget.files ?? []);
                          event.currentTarget.value = "";
                          if (files.length > HERO_MAX_SLIDES - group.slides.length) {
                            setFeedback({ text: "La vue est limitée à trois slides.", error: true });
                          } else if (files.length) void addMedia(name, group.type, files);
                        }}
                      />
                    </label>
                  )}
                </div>
                {group.type === "video" && <p className="text-xs text-muted-foreground">15 s et 4 Mo maximum après compression.</p>}
                {selected && (
                  <>
                    <ol className="flex flex-wrap gap-2">
                      {group.slides.map((slide, index) => (
                        <li key={slide.id} className="flex items-center gap-1 rounded-md border p-1">
                          <Button type="button" size="sm" variant={selected.id === slide.id ? "default" : "ghost"} aria-pressed={selected.id === slide.id}
                            onClick={() => setSelection({ ...selection, [name]: slide.id })}>Slide {index + 1}</Button>
                          <Button type="button" size="icon" variant="ghost" aria-label={`Monter le slide ${index + 1}`} disabled={!index} onClick={() => move(index, index - 1)}><ArrowUp size={16} /></Button>
                          <Button type="button" size="icon" variant="ghost" aria-label={`Descendre le slide ${index + 1}`} disabled={index === group.slides.length - 1} onClick={() => move(index, index + 1)}><ArrowDown size={16} /></Button>
                          <Button type="button" size="icon" variant="ghost" aria-label={`Supprimer le slide ${index + 1}`}
                            onClick={() => {
                              release(slide);
                              updateGroup(name, (current) => ({ ...current, slides: current.slides.filter(({ id }) => id !== slide.id) }));
                            }}><Trash2 size={16} /></Button>
                        </li>
                      ))}
                    </ol>
                    <label className="block space-y-1 text-sm font-medium">
                      <span className="block">Remplacer le slide sélectionné</span>
                      <input
                        className="w-full max-w-64 text-xs file:me-2 file:rounded file:border file:bg-muted file:px-2 file:py-1"
                        type="file"
                        accept={accepts}
                        onChange={(event) => {
                          const file = event.currentTarget.files?.[0];
                          event.currentTarget.value = "";
                          if (file) void addMedia(name, group.type, [file], selected);
                        }}
                      />
                    </label>
                    <p className="text-xs text-muted-foreground">Glissez le média pour déplacer le recadrage ou utilisez les curseurs.</p>
                    <div className={name === "shared" ? "grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,13rem)]" : "grid"}>
                      {(name === "shared" ? views : [name as HeroView]).map((view) => (
                        <AdminHeroCrop key={`${selected.id}:${view}`} slide={selected} type={group.type} view={view}
                          onChange={(focal) => updateGroup(name, (current) => ({
                            ...current,
                            slides: current.slides.map((slide) => slide.id === selected.id
                              ? { ...slide, [view === "desktop" ? "focalDesktop" : "focalMobile"]: focal } : slide),
                          }))}
                        />
                      ))}
                    </div>
                  </>
                )}
              </div>
            );
          })}
          {editable && (
            <Button type="button" disabled={hasRotation && (draft.intervalSeconds < HERO_MIN_INTERVAL || draft.intervalSeconds > HERO_MAX_INTERVAL)} onClick={() => void save()}>
              Enregistrer et publier
            </Button>
          )}
        </fieldset>
      )}
      {!draft && !feedback && <p role="status" className="text-sm">Chargement du Hero…</p>}
      {busy && <p role="status" className="text-sm">{busy}</p>}
      {feedback && (
        <div className="flex flex-wrap items-center gap-2">
          <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "text-sm text-destructive" : "text-sm"}>{feedback.text}</p>
          {feedback.error && (
            <Button type="button" size="sm" variant="outline" disabled={Boolean(busy)}
              onClick={() => { setDraft(null); setFeedback(undefined); setReload((current) => current + 1); }}>
              Recharger les médias publiés
            </Button>
          )}
        </div>
      )}
      {cleanupPending && (
        <div className="flex flex-wrap items-center gap-2" role="status">
          <p className="text-sm">Le nettoyage du stockage est en attente.</p>
          <Button type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => void retryCleanup()}>Relancer le nettoyage</Button>
        </div>
      )}
    </section>
  );
}
