"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Eye, EyeOff, Star } from "lucide-react";
import { GuideCover, GuideFaqs, QuickAnswer } from "@/components/guides/GuideContent";
import { GuideMarkdown } from "@/components/guides/GuideMarkdown";
import { GuideCoverUpload, GuideEditor } from "@/components/guides/GuideEditor";
import {
  GUIDE_AGES, GUIDE_FAQ_LIMIT, GUIDE_PRODUCT_LIMIT, guideAgeLabel, guidePath,
  slugifyGuide, type Guide, type GuideFaq, type GuideFields, type GuideSummary,
} from "@/lib/guides";
import { CHILD_STORE_CATEGORIES } from "@/lib/teflook-categories";
import styles from "./guides.module.css";

const endpoint = "/api/admin/guides";
const emptyGuide: GuideFields = {
  slug: "", status: "draft", title_fr: "", excerpt_fr: "", quick_answer_fr: "", body_fr: "",
  is_recommended: false,
  title_ar: null, excerpt_ar: null, quick_answer_ar: null, body_ar: null, cover_image_url: null,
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

function GuideForm({ guide, onClose, onSaved }: { guide?: Guide; onClose: () => void; onSaved: () => void }) {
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
      await request(guide ? `${endpoint}/${guide.id}` : endpoint, {
        method: guide ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      onSaved();
    } catch (failure) {
      setError(message(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={save} className={styles.panel}>
      <h2>{guide ? "Modifier le guide" : "Nouveau guide"}</h2>
      <fieldset disabled={pending} className={styles.fields}>
        <div className={styles.grid}>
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
          <label>Pilier
            <select value={form.pillar_slug ?? ""} onChange={(event) => change("pillar_slug", event.target.value || null)}>
              <option value="">Aucun pilier</option>
              {CHILD_STORE_CATEGORIES.map(({ slug, titleFr }) => <option key={slug} value={slug}>{titleFr}</option>)}
            </select>
          </label>
          <fieldset className={styles.groups}>
            <legend>Tranches d’âge</legend>
            {GUIDE_AGES.map((age) => (
              <label key={age} className={styles.checkbox}>
                <input type="checkbox" checked={form.age_stages.includes(age)} onChange={(event) =>
                  change("age_stages", event.target.checked ? [...form.age_stages, age] : form.age_stages.filter((value) => value !== age))
                } />
                {guideAgeLabel(age)}
              </label>
            ))}
          </fieldset>
        </div>
        <label>Résumé du guide
          <textarea rows={2} maxLength={400} value={form.excerpt_fr} onChange={(event) => change("excerpt_fr", event.target.value)} />
          <small>Visez 120 à 160 caractères pour le résumé affiché dans les résultats de recherche.</small>
        </label>
        <label>Réponse rapide
          <textarea rows={3} maxLength={1200} value={form.quick_answer_fr} onChange={(event) => change("quick_answer_fr", event.target.value)} />
        </label>
        <GuideEditor label="Contenu en français" source={form.body_fr} disabled={pending} onChange={(value) => change("body_fr", value)} onUploadState={uploadState} />
        {form.age_stages.includes("9-14") && <p className={styles.muted}>Pour les 9–14 ans, privilégiez « outils », « projets », « activités » et « défis », avec un vocabulaire non clinique.</p>}

        <fieldset className={styles.fields}>
          <legend>Questions fréquentes</legend>
          {form.faq_items.map((faq, index) => (
            <div key={index} className={styles.faqRow}>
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
              <button type="button" className={styles.danger} onClick={() => change("faq_items", form.faq_items.filter((_, position) => position !== index))}>Retirer la question</button>
            </div>
          ))}
          <button type="button" disabled={form.faq_items.length >= GUIDE_FAQ_LIMIT} onClick={() => change("faq_items", [...form.faq_items, { question: "", answer: "" }])}>Ajouter une question</button>
        </fieldset>

        <fieldset className={styles.fields}>
          <legend>Produits associés <span className={styles.muted}>({related.length}/{GUIDE_PRODUCT_LIMIT})</span></legend>
          {related.length > 0 && <ul className={styles.selectedProducts}>
            {related.map((handle) => <li key={handle}>
              <span>{options?.products.find((product) => product.handle === handle)?.title ?? handle}</span>
              <button type="button" onClick={() => change("related_product_handles", related.filter((value) => value !== handle))} aria-label={`Retirer ${handle}`}>Retirer</button>
            </li>)}
          </ul>}
          <label>Rechercher un produit actif
            <input type="search" value={productQuery} maxLength={180} onChange={(event) => setProductQuery(event.target.value)} />
          </label>
          {optionsFailed || options?.catalogUnavailable ? <p className={styles.muted}>Catalogue indisponible.</p> :
            !options ? <p className={styles.muted}>Chargement du catalogue…</p> :
            matches.length === 0 ? <p className={styles.muted}>Aucun produit disponible pour cette recherche.</p> :
            <ul className={styles.productOptions}>
              {matches.slice(0, 30).map(({ handle, title }) => <li key={handle}>
                <button type="button" disabled={related.length >= GUIDE_PRODUCT_LIMIT} onClick={() => change("related_product_handles", [...related, handle])}>
                  <span>{title}</span><small>{handle}</small>
                </button>
              </li>)}
            </ul>}
        </fieldset>

        <label>URL de l’image de couverture
          <input value={form.cover_image_url ?? ""} maxLength={2048} placeholder="https://…" onChange={(event) => change("cover_image_url", event.target.value || null)} />
        </label>
        <GuideCoverUpload onUploaded={(url) => change("cover_image_url", url)} onUploadState={uploadState} />

        <details className={styles.translation}>
          <summary>Version arabe facultative</summary>
          <div className={styles.fields}>
            <label>Titre en arabe<input dir="rtl" value={form.title_ar ?? ""} maxLength={150} onChange={(event) => change("title_ar", event.target.value)} /></label>
            <label>Résumé en arabe<textarea dir="rtl" rows={2} value={form.excerpt_ar ?? ""} maxLength={400} onChange={(event) => change("excerpt_ar", event.target.value)} /></label>
            <label>Réponse rapide en arabe<textarea dir="rtl" rows={3} value={form.quick_answer_ar ?? ""} maxLength={1200} onChange={(event) => change("quick_answer_ar", event.target.value)} /></label>
            <GuideEditor label="Contenu en arabe" source={form.body_ar ?? ""} rtl disabled={pending} onChange={(value) => change("body_ar", value || null)} onUploadState={uploadState} />
          </div>
        </details>

        <fieldset className={styles.groups}>
          <legend>Statut</legend>
          <label className={styles.checkbox}><input type="radio" name="status" checked={form.status === "draft"} onChange={() => change("status", "draft")} /> Brouillon</label>
          <label className={styles.checkbox}><input type="radio" name="status" checked={form.status === "published"} onChange={() => change("status", "published")} /> Publié</label>
        </fieldset>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={styles.actions}>
          <button type="submit" className={styles.primary} disabled={Boolean(uploads)}>{pending ? "Enregistrement…" : "Enregistrer"}</button>
          <button type="button" onClick={onClose} disabled={Boolean(uploads)}>Annuler</button>
        </div>
      </fieldset>
    </form>
  );
}

function GuidePreview({ guide, onClose }: { guide: Guide; onClose: () => void }) {
  return (
    <section id="guide-preview" className={styles.panel}>
      <div className={styles.actions}><button type="button" onClick={onClose}>Retour à la liste</button></div>
      <article className="space-y-6">
        <h2>{guide.title_fr}</h2>
        {guide.excerpt_fr && <p>{guide.excerpt_fr}</p>}
        <QuickAnswer answer={guide.quick_answer_fr} />
        {guide.cover_image_url && <div className="overflow-hidden rounded-xl"><GuideCover url={guide.cover_image_url} /></div>}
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

  async function openGuide(id: string, mode: "edit" | "preview") {
    setBusy(true);
    setError("");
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
      setLoading(true);
      refresh((value) => value + 1);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }

  async function updateGuide(guide: GuideSummary, changes: Partial<Pick<GuideSummary, "status" | "is_recommended">>) {
    function replaceRow(fields: Partial<GuideSummary>) {
      setList((current) => current && ({
        ...current, guides: current.guides.map((entry) => entry.id === guide.id ? { ...entry, ...fields } : entry),
      }));
    }
    setBusy(true);
    setError("");
    replaceRow(changes);
    try {
      const { guide: saved } = await request<{ guide: Guide }>(`${endpoint}/${guide.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...changes, expected_updated_at: guide.updated_at }),
      });
      replaceRow({ status: saved.status, is_recommended: saved.is_recommended, view_count: saved.view_count, updated_at: saved.updated_at });
    } catch (failure) {
      replaceRow(guide);
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.heading}>
        <div><h1>Guides SEO</h1><p className={styles.muted}>Gérez les guides publiés sur la boutique TefLook.</p></div>
        {!panel && <div className={styles.actions}>
          <Link href="/guides" target="_blank" rel="noopener">Voir les guides publics ↗</Link>
          {list?.canEdit && <button className={styles.primary} type="button" disabled={loading || busy} onClick={() => { setError(""); setPanel({ mode: "edit" }); }}>Nouveau guide</button>}
        </div>}
      </header>

      {error && <p role="alert" className={styles.error}>{error}</p>}
      {panel?.mode === "edit" && <GuideForm guide={panel.guide} onClose={() => setPanel(null)} onSaved={() => {
        setPanel(null);
        setLoading(true);
        setPage(1);
        refresh((value) => value + 1);
      }} />}
      {panel?.mode === "preview" && <GuidePreview guide={panel.guide} onClose={() => setPanel(null)} />}
      {!panel && (
        <section aria-label="Liste des guides" className={styles.list} aria-busy={loading || busy}>
          {loading ? <p role="status" className={styles.panel}>Chargement des guides…</p> : list?.guides.length === 0 ?
            <p className={styles.panel}>Aucun guide pour le moment.</p> : list?.guides.map((guide) => {
              const pillar = CHILD_STORE_CATEGORIES.find(({ slug }) => slug === guide.pillar_slug);
              return (
                <article key={guide.id} className={styles.guideRow}>
                  <div>
                    <div className={styles.rowTitle}>
                      <h2>{guide.title_fr}</h2>
                      {!list.canEdit && <span className={guide.status === "published" ? styles.published : styles.draft}>{guide.status === "published" ? "Visible" : "Masqué"}</span>}
                      <span className={styles.views}>{new Intl.NumberFormat("fr-MA").format(guide.view_count)} {guide.view_count === 1 ? "vue" : "vues"}</span>
                      {!list.canEdit && guide.is_recommended && <span className={styles.views}>Recommandé</span>}
                    </div>
                    <p className={styles.muted}>{[guide.target_keyword || "Mot-clé non renseigné", pillar?.titleFr, ...guide.age_stages.map(guideAgeLabel)].filter(Boolean).join(" · ")}</p>
                  </div>
                  <div className={styles.actions}>
                    {list.canEdit && <button type="button" disabled={busy} aria-label="Visibilité du guide" aria-pressed={guide.status === "published"}
                      onClick={() => void updateGuide(guide, { status: guide.status === "published" ? "draft" : "published" })}>
                      {guide.status === "published" ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
                      {guide.status === "published" ? "Visible" : "Masqué"}
                    </button>}
                    {list.canEdit && <button type="button" disabled={busy} aria-pressed={guide.is_recommended}
                      onClick={() => void updateGuide(guide, { is_recommended: !guide.is_recommended })}>
                      <Star size={16} fill={guide.is_recommended ? "currentColor" : "none"} aria-hidden="true" /> Recommandé
                    </button>}
                    {guide.status === "published" ? <Link href={guidePath(guide.slug)} target="_blank" rel="noopener">Aperçu ↗</Link> :
                      <button type="button" disabled={busy} onClick={() => void openGuide(guide.id, "preview")}>Aperçu</button>}
                    {list.canEdit && <button type="button" disabled={busy} onClick={() => void openGuide(guide.id, "edit")}>Modifier</button>}
                    {list.canDelete && <button type="button" className={styles.danger} disabled={busy} onClick={() => void deleteGuide(guide)}>Supprimer</button>}
                  </div>
                </article>
              );
            })}
          {(page > 1 || list?.hasNext) && <nav aria-label="Pagination" className={styles.actions}>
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
