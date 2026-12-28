"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { BookOpen, ExternalLink, Plus, Star } from "lucide-react";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import { Button } from "@/components/ui/button";
import { GuideCover, GuideFaqs, QuickAnswer } from "@/components/guides/GuideContent";
import { GuideMarkdown } from "@/components/guides/GuideMarkdown";
import { GuideCoverUpload, GuideEditor } from "@/components/guides/GuideEditor";
import {
  GUIDE_AGES, GUIDE_FAQ_LIMIT, GUIDE_PRODUCT_LIMIT, guideAgeLabel, guidePath,
  slugifyGuide, type Guide, type GuideFaq, type GuideFields, type GuideSummary,
} from "@/lib/guides";
import { CHILD_STORE_CATEGORIES } from "@/lib/teflook-categories";
import "./guides.css";

const endpoint = "/api/admin/guides";
const emptyGuide: GuideFields = {
  slug: "", status: "draft", title_fr: "", excerpt_fr: "", quick_answer_fr: "", body_fr: "",
  is_recommended: false,
  title_ar: null, excerpt_ar: null, quick_answer_ar: null, body_ar: null, cover_image_url: null,
  cover_image_alt: null, seo_title: null, seo_description: null,
  target_keyword: "", secondary_keywords: [], age_stages: [], pillar_slug: null,
  faq_items: [], related_product_handles: [],
};

type GuideList = { guides: GuideSummary[]; hasNext: boolean; canEdit: boolean; canDelete: boolean };
type Options = {
  keywords: string[];
  products: { handle: string; title: string }[];
  hunterUnavailable: boolean;
  catalogUnavailable: boolean;
};
type Panel = { mode: "edit"; guide?: Guide } | { mode: "preview"; guide: Guide };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, cache: "no-store" });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error ?? "La requête a échoué.");
  return payload;
}

function message(error: unknown) {
  return error instanceof Error ? error.message : "Une erreur est survenue.";
}

function focusHeading(heading: HTMLHeadingElement | null) {
  heading?.focus();
}

function GuideForm({ guide, onClose, onSaved }: { guide?: Guide; onClose: () => void; onSaved: (status: Guide["status"]) => void }) {
  const [form, setForm] = useState<GuideFields>(() => {
    if (!guide) return emptyGuide;
    return { ...emptyGuide, ...Object.fromEntries(Object.entries(guide).filter(([key]) => Object.hasOwn(emptyGuide, key))) };
  });
  const [autoSlug, setAutoSlug] = useState(!guide);
  const [secondary, setSecondary] = useState(form.secondary_keywords.join("\n"));
  const [productQuery, setProductQuery] = useState("");
  const [options, setOptions] = useState<Options | null>(null);
  const [optionsFailed, setOptionsFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const [uploads, setUploads] = useState(0);
  const [error, setError] = useState("");

  function uploadState(uploading: boolean) {
    setUploads((count) => count + (uploading ? 1 : -1));
  }

  useEffect(() => {
    const controller = new AbortController();
    request<Options>(`${endpoint}?options=1`, { signal: controller.signal }).then(setOptions).catch(() => {
      if (!controller.signal.aborted) setOptionsFailed(true);
    });
    return () => controller.abort();
  }, []);

  function change<K extends keyof GuideFields>(key: K, value: GuideFields[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function changeFaq(index: number, key: keyof GuideFaq, value: string) {
    change("faq_items", form.faq_items.map((faq, position) => position === index ? { ...faq, [key]: value } : faq));
  }

  const related = form.related_product_handles;
  const normalizedQuery = productQuery.trim().toLocaleLowerCase("fr");
  const matches = (options?.products ?? []).filter(({ handle, title }) =>
    !related.includes(handle) && `${title} ${handle}`.toLocaleLowerCase("fr").includes(normalizedQuery)
  );

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || uploads) return;
    if (form.body_fr.length > 32_000 || (form.body_ar?.length ?? 0) > 32_000) {
      setError("Réduisez le contenu de la version française ou arabe. La limite est de 32 000 caractères par version, mise en forme comprise.");
      return;
    }
    setPending(true);
    setError("");
    try {
      const input = {
        ...form,
        slug: slugifyGuide(form.slug || form.title_fr),
        secondary_keywords: secondary.split(/[\n,]+/).map((value) => value.trim()).filter(Boolean),
        faq_items: form.faq_items.filter(({ question, answer, question_ar, answer_ar }) =>
          question.trim() || answer.trim() || question_ar?.trim() || answer_ar?.trim()),
        ...(guide ? { expected_updated_at: guide.updated_at } : {}),
      };
      const { guide: saved } = await request<{ guide: Guide }>(guide ? `${endpoint}/${guide.id}` : endpoint, {
        method: guide ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      onSaved(saved.status);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={save} className="guide-panel">
      <h2 tabIndex={-1} ref={focusHeading}>{guide ? "Modifier le guide" : "Nouveau guide"}</h2>
      <fieldset disabled={pending} className="guide-fields">
        <fieldset className="guide-section">
          <legend>Contenu</legend>
          <div className="guide-grid">
            <label>Titre en français
              <input value={form.title_fr} maxLength={150} required onChange={(event) => {
                const title = event.target.value;
                setForm((current) => ({ ...current, title_fr: title, slug: autoSlug ? slugifyGuide(title) : current.slug }));
              }} />
            </label>
            <label>Adresse du guide
              <input value={form.slug} maxLength={120} onChange={(event) => {
                setAutoSlug(false);
                change("slug", event.target.value);
              }} onBlur={() => change("slug", slugifyGuide(form.slug))} placeholder="mon-guide" />
            </label>
          </div>
          <label>Résumé du guide
            <textarea rows={2} maxLength={400} value={form.excerpt_fr} onChange={(event) => change("excerpt_fr", event.target.value)} />
            <small>Visez 120 à 160 caractères pour le résumé affiché dans les résultats de recherche.</small>
          </label>
          <label>Réponse rapide
            <textarea rows={3} maxLength={1200} value={form.quick_answer_fr} onChange={(event) => change("quick_answer_fr", event.target.value)} />
          </label>
          <GuideEditor label="Contenu en français" source={form.body_fr} disabled={pending} onChange={(value) => change("body_fr", value)} onUploadState={uploadState} />
          {form.age_stages.includes("9-14") && <p className="guide-muted">Pour les 9–14 ans, privilégiez « outils », « projets », « activités » et « défis », avec un vocabulaire non clinique.</p>}
          <details className="guide-translation">
            <summary>Version arabe facultative</summary>
            <div className="guide-fields">
              <label>Titre en arabe<input dir="rtl" value={form.title_ar ?? ""} maxLength={150} onChange={(event) => change("title_ar", event.target.value)} /></label>
              <label>Résumé en arabe<textarea dir="rtl" rows={2} value={form.excerpt_ar ?? ""} maxLength={400} onChange={(event) => change("excerpt_ar", event.target.value)} /></label>
              <label>Réponse rapide en arabe<textarea dir="rtl" rows={3} value={form.quick_answer_ar ?? ""} maxLength={1200} onChange={(event) => change("quick_answer_ar", event.target.value)} /></label>
              <GuideEditor label="Contenu en arabe" source={form.body_ar ?? ""} rtl disabled={pending} onChange={(value) => change("body_ar", value || null)} onUploadState={uploadState} />
            </div>
          </details>
        </fieldset>

        <fieldset className="guide-section">
          <legend>Couverture</legend>
          <GuideCoverUpload url={form.cover_image_url} alt={form.cover_image_alt} onUploaded={(url) => change("cover_image_url", url)}
            onRemove={() => setForm((current) => ({ ...current, cover_image_url: null, cover_image_alt: null }))}
            onAltChange={(value) => change("cover_image_alt", value || null)} onUploadState={uploadState} />
          <label>URL d’une image existante
            <input value={form.cover_image_url ?? ""} maxLength={2048} placeholder="https://…" disabled={Boolean(uploads)}
              onChange={(event) => change("cover_image_url", event.target.value || null)} />
          </label>
        </fieldset>

        <fieldset className="guide-section">
          <legend>Classement</legend>
          <div className="guide-grid">
            <label>Pilier
              <select value={form.pillar_slug ?? ""} onChange={(event) => change("pillar_slug", event.target.value || null)}>
                <option value="">Aucun pilier</option>
                {CHILD_STORE_CATEGORIES.map(({ slug, titleFr }) => <option key={slug} value={slug}>{titleFr}</option>)}
              </select>
            </label>
            <fieldset className="guide-groups">
              <legend>Tranches d’âge</legend>
              {GUIDE_AGES.map((age) => (
                <label key={age} className="guide-checkbox">
                  <input type="checkbox" checked={form.age_stages.includes(age)} onChange={(event) =>
                    change("age_stages", event.target.checked ? [...form.age_stages, age] : form.age_stages.filter((value) => value !== age))
                  } />
                  {guideAgeLabel(age)}
                </label>
              ))}
            </fieldset>
          </div>
          <label className="guide-checkbox">
            <input type="checkbox" checked={form.is_recommended} onChange={(event) => change("is_recommended", event.target.checked)} />
            Mettre en vedette
          </label>
        </fieldset>

        <fieldset className="guide-section">
          <legend>Référencement (SEO)</legend>
          <div className="guide-grid">
            <label>Titre SEO
              <input value={form.seo_title ?? ""} maxLength={70} placeholder={form.title_fr || undefined}
                onChange={(event) => change("seo_title", event.target.value || null)} />
            </label>
            <label>Méta-description
              <textarea value={form.seo_description ?? ""} rows={2} maxLength={160}
                onChange={(event) => change("seo_description", event.target.value || null)} />
              <small>À défaut, la description est générée à partir du résumé du guide.</small>
            </label>
            <label>Mot-clé cible · Hunter MA
              <input list="guide-hunter-keywords" value={form.target_keyword} maxLength={250} onChange={(event) => change("target_keyword", event.target.value)} />
              <datalist id="guide-hunter-keywords">
                {options?.keywords.map((term) => <option key={term} value={term} />)}
              </datalist>
              <small>{optionsFailed || options?.hunterUnavailable ? "Suggestions Hunter indisponibles. La saisie manuelle est possible." : "Saisissez un mot-clé ou choisissez une suggestion du Maroc."}</small>
            </label>
            <label>Mots-clés secondaires
              <textarea rows={2} value={secondary} maxLength={3800} onChange={(event) => setSecondary(event.target.value)} />
              <small>Jusqu’à 15 mots-clés, séparés par un retour à la ligne ou une virgule.</small>
            </label>
          </div>
        </fieldset>

        <fieldset className="guide-fields">
          <legend>Questions fréquentes</legend>
          {form.faq_items.map((faq, index) => (
            <div key={index} className="guide-faqRow">
              <label>Question en français
                <input value={faq.question} maxLength={250} onChange={(event) => changeFaq(index, "question", event.target.value)} />
              </label>
              <label>Réponse en français
                <textarea rows={2} value={faq.answer} maxLength={2000} onChange={(event) => changeFaq(index, "answer", event.target.value)} />
              </label>
              <label>Question en arabe
                <input dir="rtl" value={faq.question_ar ?? ""} maxLength={250} onChange={(event) => changeFaq(index, "question_ar", event.target.value)} />
              </label>
              <label>Réponse en arabe
                <textarea dir="rtl" rows={2} value={faq.answer_ar ?? ""} maxLength={2000} onChange={(event) => changeFaq(index, "answer_ar", event.target.value)} />
              </label>
              <button type="button" className="guide-danger" onClick={() => change("faq_items", form.faq_items.filter((_, position) => position !== index))}>Retirer la question</button>
            </div>
          ))}
          <button type="button" disabled={form.faq_items.length >= GUIDE_FAQ_LIMIT} onClick={() => change("faq_items", [...form.faq_items, { question: "", answer: "" }])}>Ajouter une question</button>
        </fieldset>

        <fieldset className="guide-fields">
          <legend>Produits associés <span className="guide-muted">({related.length}/{GUIDE_PRODUCT_LIMIT})</span></legend>
          {related.length > 0 && <ul className="guide-selectedProducts">
            {related.map((handle) => <li key={handle}>
              <span>{options?.products.find((product) => product.handle === handle)?.title ?? handle}</span>
              <button type="button" onClick={() => change("related_product_handles", related.filter((value) => value !== handle))} aria-label={`Retirer ${handle}`}>Retirer</button>
            </li>)}
          </ul>}
          <label>Rechercher un produit actif
            <input type="search" value={productQuery} maxLength={180} onChange={(event) => setProductQuery(event.target.value)} />
          </label>
          {optionsFailed || options?.catalogUnavailable ? <p className="guide-muted">Catalogue indisponible.</p> :
            !options ? <p className="guide-muted">Chargement du catalogue…</p> :
            matches.length === 0 ? <p className="guide-muted">Aucun produit disponible pour cette recherche.</p> :
            <ul className="guide-productOptions">
              {matches.slice(0, 30).map(({ handle, title }) => <li key={handle}>
                <button type="button" disabled={related.length >= GUIDE_PRODUCT_LIMIT} onClick={() => change("related_product_handles", [...related, handle])}>
                  <span>{title}</span><small>{handle}</small>
                </button>
              </li>)}
            </ul>}
        </fieldset>

        <fieldset className="guide-groups">
          <legend>Statut</legend>
          <label className="guide-checkbox"><input type="radio" name="status" checked={form.status === "draft"} onChange={() => change("status", "draft")} /> Brouillon</label>
          <label className="guide-checkbox"><input type="radio" name="status" checked={form.status === "published"} onChange={() => change("status", "published")} /> Publié</label>
        </fieldset>
        {error && <p role="alert" className="guide-error">{error}</p>}
        <div className="guide-actions">
          <button type="submit" className="guide-primary" disabled={Boolean(uploads)}>{pending ? "Enregistrement…" : "Enregistrer"}</button>
          <button type="button" onClick={onClose} disabled={Boolean(uploads)}>Annuler</button>
        </div>
      </fieldset>
    </form>
  );
}

function GuidePreview({ guide, onClose }: { guide: Guide; onClose: () => void }) {
  return (
    <section id="guide-preview" className="guide-panel">
      <div className="guide-actions"><button type="button" onClick={onClose}>Retour à la liste</button></div>
      <article className="space-y-6">
        <h2 tabIndex={-1} ref={focusHeading}>{guide.title_fr}</h2>
        {guide.excerpt_fr && <p>{guide.excerpt_fr}</p>}
        <QuickAnswer answer={guide.quick_answer_fr} />
        {guide.cover_image_url && <div className="overflow-hidden rounded-xl"><GuideCover url={guide.cover_image_url} alt={guide.cover_image_alt} /></div>}
        <GuideMarkdown source={guide.body_fr} />
        <GuideFaqs items={guide.faq_items} />
      </article>
    </section>
  );
}

export default function AdminGuidesPage() {
  const [list, setList] = useState<GuideList | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    request<GuideList>(`${endpoint}?page=${page}`, { signal: controller.signal }).then((data) => {
      setList(data);
      if (data.guides.length === 0 && page > 1) setPage(page - 1);
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(message(failure));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [page, revision]);

  function changePage(next: number) {
    setLoading(true);
    setError("");
    setPage(next);
  }

  function createGuide() {
    setError("");
    setNotice("");
    setPanel({ mode: "edit" });
  }

  async function openGuide(id: string, mode: "edit" | "preview") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { guide } = await request<{ guide: Guide }>(`${endpoint}/${id}`);
      setPanel({ mode, guide });
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }

  async function deleteGuide(guide: GuideSummary) {
    if (!window.confirm(`Supprimer définitivement « ${guide.title_fr} » ?`)) return;
    setBusy(true);
    setError("");
    try {
      const query = new URLSearchParams({ expected_updated_at: guide.updated_at });
      await request(`${endpoint}/${guide.id}?${query}`, { method: "DELETE" });
      setNotice("Guide supprimé.");
      setLoading(true);
      refresh((value) => value + 1);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }

  async function updateGuide(guide: GuideSummary, changes: Partial<Pick<GuideSummary, "status" | "is_recommended">>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { guide: saved } = await request<{ guide: Guide }>(`${endpoint}/${guide.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...changes, expected_updated_at: guide.updated_at }),
      });
      setNotice(changes.status ? (saved.status === "published" ? "Guide publié." : "Guide dépublié.") : "Mise en vedette enregistrée.");
      setLoading(true);
      setPage(1);
      refresh((value) => value + 1);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-guides">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <h1 className="flex items-center gap-2.5 font-display text-2xl font-black sm:text-3xl">
          <BookOpen size={25} className="text-[#F47B56]" aria-hidden="true" /> Guides SEO
        </h1>
        {!panel && <div className="admin-page-actions">
          {list?.canEdit && <Button type="button" disabled={loading || busy} onClick={createGuide}><Plus size={16} className="me-1.5" aria-hidden="true" />Nouveau guide</Button>}
          <Button asChild variant="secondary"><Link href="/guides" target="_blank" rel="noopener">Voir les guides publics <ExternalLink size={14} className="ms-1.5" aria-hidden="true" /></Link></Button>
        </div>}
      </header>

      {error && <p role="alert" className="guide-error">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm">{notice}</p>}
      {list && !list.canEdit && <AdminReadOnlyBanner />}
      {panel?.mode === "edit" && <GuideForm guide={panel.guide} onClose={() => setPanel(null)} onSaved={(status) => {
        setPanel(null);
        setNotice(status === "draft" ? "Brouillon enregistré." : "Guide publié et enregistré.");
        setLoading(true);
        setPage(1);
        refresh((value) => value + 1);
      }} />}
      {panel?.mode === "preview" && <GuidePreview guide={panel.guide} onClose={() => setPanel(null)} />}
      {!panel && (
        <section aria-label="Liste des guides" className="guide-list" aria-busy={loading || busy}>
          {loading ? <p role="status" className="guide-panel">Chargement des guides…</p> : list?.guides.length === 0 ?
            <div className="space-y-3 rounded-2xl border border-dashed border-border bg-card p-8 text-center">
              <BookOpen size={26} className="mx-auto text-primary" aria-hidden="true" />
              <p className="font-bold">Aucun guide pour le moment.</p>
              {list.canEdit && <Button type="button" disabled={busy} onClick={createGuide}>Créer un guide</Button>}
            </div> : list && (
              <div className="admin-panel admin-scroll-region border border-border bg-card shadow-xs" role="region" aria-label="Tableau des guides" tabIndex={0}>
                <table role="table" className="admin-responsive-table w-full border-collapse text-start text-sm">
                  <thead role="rowgroup">
                    <tr role="row" className="border-b border-border bg-muted/40 text-start text-xs text-muted-foreground">
                      {["Titre", "Statut", "Âge", "Pilier", "Actions"].map((title) =>
                        <th key={title} scope="col" role="columnheader" className="px-3 py-3 text-start">{title}</th>)}
                    </tr>
                  </thead>
                  <tbody role="rowgroup" className="divide-y divide-border">
                    {list.guides.map((guide) => {
                      const published = guide.status === "published";
                      const pillar = CHILD_STORE_CATEGORIES.find(({ slug }) => slug === guide.pillar_slug);
                      return <tr key={guide.id} role="row">
                        <td role="cell" data-label="Titre" className="px-3 py-3">
                          <div>
                            <p className="font-bold">{guide.title_fr}</p>
                            <p className="text-xs text-muted-foreground">{[guide.target_keyword, `${new Intl.NumberFormat("fr-MA").format(guide.view_count)} ${guide.view_count === 1 ? "vue" : "vues"}`].filter(Boolean).join(" · ")}</p>
                          </div>
                        </td>
                        <td role="cell" data-label="Statut" className="px-3 py-3"><span className={published ? "guide-published" : "guide-draft"}>{published ? "Publié" : "Brouillon"}</span></td>
                        <td role="cell" data-label="Âge" className="px-3 py-3"><span>{guide.age_stages.map(guideAgeLabel).join(", ") || "—"}</span></td>
                        <td role="cell" data-label="Pilier" className="px-3 py-3"><span>{pillar?.titleFr ?? "—"}</span></td>
                        <td role="cell" data-label="Actions" className="px-3 py-3">
                          <div className="guide-actions">
                            {list.canEdit && <button type="button" disabled={busy} onClick={() => void openGuide(guide.id, "edit")}>Modifier</button>}
                            <button type="button" disabled={busy} onClick={() => void openGuide(guide.id, "preview")}>Prévisualiser</button>
                            {list.canEdit && <button type="button" disabled={busy} onClick={() => void updateGuide(guide, { status: published ? "draft" : "published" })}>{published ? "Dépublier" : "Publier"}</button>}
                            {list.canEdit && <button type="button" disabled={busy} aria-pressed={guide.is_recommended}
                              onClick={() => void updateGuide(guide, { is_recommended: !guide.is_recommended })}>
                              <Star size={15} fill={guide.is_recommended ? "currentColor" : "none"} aria-hidden="true" /> En vedette
                            </button>}
                            {!list.canEdit && guide.is_recommended && <span className="text-xs text-muted-foreground">En vedette</span>}
                            {published && <Link href={guidePath(guide.slug)} target="_blank" rel="noopener">Sur le site ↗</Link>}
                            {list.canDelete && <button type="button" className="guide-danger" disabled={busy} onClick={() => void deleteGuide(guide)}>Supprimer</button>}
                          </div>
                        </td>
                      </tr>;
                    })}
                  </tbody>
                </table>
              </div>
            )}
          {(page > 1 || list?.hasNext) && <nav aria-label="Pagination" className="guide-actions">
            <button type="button" disabled={page <= 1 || loading || busy} onClick={() => changePage(page - 1)}>Précédent</button>
            <span>Page {page}</span>
            <button type="button" disabled={!list?.hasNext || loading || busy} onClick={() => changePage(page + 1)}>Suivant</button>
          </nav>}
          {error && !list && !loading && <button type="button" onClick={() => { setError(""); setLoading(true); refresh((value) => value + 1); }}>Réessayer</button>}
        </section>
      )}
    </div>
  );
}
