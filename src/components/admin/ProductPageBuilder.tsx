"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, Redo2, Trash2, Undo2 } from "lucide-react";
import { ADMIN_PRODUCTS_PATH } from "@/lib/admin-config";
import type { AdminProduct } from "@/lib/cod-service";
import { getLocalizedProduct } from "@/lib/product-localization";
import { mapItemToShopifyProduct } from "@/lib/shopify-storefront";
import { sanitizeResearchHtml } from "@/lib/research-html";
import {
  MAX_LAYOUT_SECTIONS, SINGLETON_SECTIONS, defaultTrustBadges, newProductLayout, newSection, sectionLabels,
  type LayoutDraft, type LayoutLocale, type LayoutProductFields, type ProductLayout, type Section, type SectionType,
} from "@/lib/product-layout";

const Preview = dynamic(() => import("@/components/product/ProductDetailView").then((module) => module.ProductDetailView),
  { loading: () => <p className="p-6">Chargement de l’aperçu…</p> });

const inputClass = "w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm";
const control = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-2 text-sm font-medium hover:bg-muted disabled:opacity-45";
const primary = control + " border-transparent bg-[#2E6F65] text-white hover:bg-[#245952]";
const iconControl = "rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-35";

type Snapshot = { layout: ProductLayout; product: LayoutProductFields };
type History = { past: Snapshot[]; present: Snapshot; future: Snapshot[] };
type Saved = { draft: LayoutDraft | null; revision: number; publishedRevision: number | null };
type Loaded = Saved & { product: LayoutProductFields; inStock: boolean; editable: boolean };
type Tab = "sections" | "theme" | "seo";

function endpoint(id: string) {
  return "/api/admin/product-layout?id=" + encodeURIComponent(id);
}

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...options, cache: "no-store" });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(payload?.error || "La demande a échoué.");
  }
  return response.json();
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid gap-1.5 text-sm font-medium">{label}{children}</label>;
}

function NumberField({ label, value, min = 0, max, onChange }: {
  label: string; value: number; min?: number; max: number; onChange: (value: number) => void;
}) {
  return <Field label={label}>
    <input className={inputClass} type="number" min={min} max={max} value={value}
      onChange={(event) => onChange(Math.min(max, Math.max(min, Number(event.target.value))))} />
  </Field>;
}

const buyToggles = {
  price: "Prix", savings: "Économie", stock: "En stock", cod: "Bouton paiement à la livraison",
  cart: "Ajouter au panier", whatsapp: "Commander via WhatsApp", sheen: "Reflet animé du bouton",
} as const;

const bodyLabels: Partial<Record<SectionType, string>> = {
  faq: "Une ligne par question · Question | Réponse",
  comparison: "Une ligne par rangée · Cellules séparées par |",
  benefits: "Un bénéfice par ligne",
  trust: "Un gage par ligne",
  rich: "Contenu HTML",
};

function Inspector({ section, locale, update }: {
  section: Section; locale: LayoutLocale; update: (patch: Partial<Section>) => void;
}) {
  return <div className="grid gap-3 border-t border-border pt-4">
    <h3 className="font-semibold">{sectionLabels[section.type]}</h3>
    <div className="grid grid-cols-2 gap-2">
      <NumberField label="Padding haut" value={section.top} max={160} onChange={(top) => update({ top })} />
      <NumberField label="Padding bas" value={section.bottom} max={160} onChange={(bottom) => update({ bottom })} />
    </div>
    <div className="grid grid-cols-2 gap-2">
      <Field label="Visibilité">
        <select className={inputClass} value={section.device} onChange={(event) => update({ device: event.target.value as Section["device"] })}>
          <option value="all">Les deux</option><option value="desktop">Desktop</option><option value="mobile">Mobile</option>
        </select>
      </Field>
      <Field label="Alignement">
        <select className={inputClass} value={section.align} onChange={(event) => update({ align: event.target.value as Section["align"] })}>
          <option value="start">Début</option><option value="center">Centre</option><option value="end">Fin</option>
        </select>
      </Field>
    </div>
    <div className="flex items-end gap-2">
      <Field label="Fond">
        <input className="h-9 w-16" type="color" value={section.background || "#ffffff"}
          onChange={(event) => update({ background: event.target.value })} />
      </Field>
      <button className={control} type="button" onClick={() => update({ background: "" })}>Par défaut</button>
    </div>
    <Field label={(section.type === "sticky" ? "Libellé du bouton" : "Titre") + " " + locale.toUpperCase()}>
      <input className={inputClass} dir={locale === "ar" ? "rtl" : "ltr"} value={section.title[locale]} maxLength={240}
        onChange={(event) => update({ title: { ...section.title, [locale]: event.target.value } })} />
    </Field>
    {section.type !== "sticky" && (
      <Field label={(bodyLabels[section.type] || "Texte") + " " + locale.toUpperCase()}>
        <textarea className={inputClass} dir={section.type === "rich" ? "ltr" : locale === "ar" ? "rtl" : "ltr"}
          rows={4} maxLength={20000} value={section.body[locale]}
          placeholder={section.type === "trust" ? defaultTrustBadges[locale].join("\n") : undefined}
          onChange={(event) => update({ body: { ...section.body, [locale]: event.target.value } })} />
      </Field>
    )}
    {["imageText", "video", "rich"].includes(section.type) && <Field label={section.type === "video" ? "Lien vidéo ou YouTube" : "URL de l’image (WebP accepté)"}>
      <input className={inputClass} value={section.media} maxLength={2048}
        onChange={(event) => update({ media: event.target.value })} />
    </Field>}
    {section.type === "buy" && <>
      <div className="grid grid-cols-2 gap-2">
        <NumberField label="Taille du titre" value={section.buy.titleSize} min={16} max={72}
          onChange={(titleSize) => update({ buy: { ...section.buy, titleSize } })} />
        <NumberField label="Espace sous le titre" value={section.buy.titleSpacing} max={80}
          onChange={(titleSpacing) => update({ buy: { ...section.buy, titleSpacing } })} />
      </div>
      {Object.entries(buyToggles).map(([key, label]) => {
        const field = key as keyof typeof buyToggles;
        return <label key={key} className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={section.buy[field]} onChange={(event) => update({ buy: { ...section.buy, [field]: event.target.checked } })} />
          {label}
        </label>;
      })}
    </>}
  </div>;
}

function LayoutEditor({ products, product, loaded, choose, reload }: {
  products: AdminProduct[]; product: AdminProduct; loaded: Loaded; choose: (id: string) => void; reload: () => void;
}) {
  const [baseline, setBaseline] = useState(loaded.product);
  const [baselineInStock, setBaselineInStock] = useState(loaded.inStock);
  const [history, setHistory] = useState<History>(() => ({
    past: [], future: [],
    present: { layout: loaded.draft?.layout ?? newProductLayout(), product: { ...loaded.product, ...loaded.draft?.product } },
  }));
  const { past, present, future } = history;
  const { layout, product: fields } = present;
  const [stored, setStored] = useState(() => JSON.stringify(present));
  const [revision, setRevision] = useState(loaded.revision);
  const [publishedRevision, setPublishedRevision] = useState(loaded.publishedRevision);
  const [locale, setLocale] = useState<LayoutLocale>("fr");
  const [device, setDevice] = useState<"mobile" | "desktop">("desktop");
  const [tab, setTab] = useState<Tab>("sections");
  const [selected, setSelected] = useState<string | null>(layout.sections[0]?.id ?? null);
  const [addType, setAddType] = useState<SectionType>("announcement");
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [sourceId, setSourceId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const dirty = JSON.stringify(present) !== stored;
  const selectedSection = layout.sections.find(({ id }) => id === selected);
  const editable = loaded.editable && !busy;
  const router = useRouter();

  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) { event.preventDefault(); }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const previewProduct = useMemo(() => mapItemToShopifyProduct({
    ...product, handle: fields.slug, sku: fields.sku, stockQuantity: fields.stock,
    inStock: fields.stock === baseline.stock ? baselineInStock : fields.stock > 0,
    oldPriceMad: fields.comparePrice,
  }), [product, fields, baseline.stock, baselineInStock]);
  const related = useMemo(() => products.filter((item) => item.id !== product.id && item.isActive !== false)
    .sort((a, b) => Number(b.categorySlug === product.categorySlug) - Number(a.categorySlug === product.categorySlug))
    .slice(0, 4).map(mapItemToShopifyProduct), [products, product]);
  const safeSections = useMemo(() => layout.sections.map((section) => section.type === "rich" ? {
    ...section, body: { fr: sanitizeResearchHtml(section.body.fr), ar: sanitizeResearchHtml(section.body.ar) },
  } : section), [layout.sections]);

  function edit(next: Snapshot) {
    setHistory(({ past, present }) => ({ past: [...past.slice(-59), present], present: next, future: [] }));
    setMessage("");
  }

  function step(redo: boolean) {
    setHistory(({ past, present, future }) => {
      if (redo) return future.length ? { past: [...past, present], present: future[0], future: future.slice(1) } : { past, present, future };
      return past.length ? { past: past.slice(0, -1), present: past[past.length - 1], future: [present, ...future] } : { past, present, future };
    });
  }

  function select(id: string) {
    setSelected(id);
    setTab("sections");
  }

  function setLayout(update: Partial<ProductLayout>) {
    edit({ ...present, layout: { ...layout, ...update } });
  }

  function updateSection(id: string, patch: Partial<Section>) {
    setLayout({ sections: layout.sections.map((section) => section.id === id ? { ...section, ...patch } : section) });
  }

  function insert(type: SectionType, index: number, source?: Section) {
    const section = source ? { ...source, id: crypto.randomUUID() } : newSection(type);
    const sections = layout.sections.slice();
    sections.splice(index, 0, section);
    setLayout({ sections });
    select(section.id);
  }

  function move(index: number, offset: number) {
    const sections = layout.sections.slice();
    [sections[index], sections[index + offset]] = [sections[index + offset], sections[index]];
    setLayout({ sections });
  }

  function mayLeave() {
    return !dirty || window.confirm("Quitter cette fiche et perdre les changements non enregistrés ?");
  }

  async function save(action: "draft" | "publish" | "duplicate") {
    setBusy(true);
    setMessage("");
    setError("");
    const productPatch = Object.fromEntries(Object.entries(fields).filter(([key, value]) => value !== baseline[key as keyof LayoutProductFields]));
    try {
      const result = await api<Saved>(endpoint(product.id), {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "duplicate"
          ? { action, sourceId, revision, product: productPatch, seo: layout.seo }
          : { action, revision, draft: { layout, product: productPatch } }),
      });
      if (!result.draft) throw new Error("La réponse ne contient aucune mise en page.");
      const next = { layout: result.draft.layout, product: fields };
      setRevision(result.revision);
      setPublishedRevision(result.publishedRevision);
      if (action === "duplicate") {
        edit(next);
        setSelected(next.layout.sections[0]?.id ?? null);
        setTab("sections");
        setDuplicateOpen(false);
      } else {
        setHistory((current) => ({ ...current, present: next }));
      }
      if (action === "publish") {
        if (fields.stock !== baseline.stock) setBaselineInStock(fields.stock > 0);
        setBaseline(fields);
      }
      setStored(JSON.stringify(next));
      setMessage(action === "publish" ? "Mise en page publiée." : action === "duplicate" ? "Mise en page copiée dans le brouillon." : "Brouillon enregistré.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Enregistrement impossible.");
    } finally {
      setBusy(false);
    }
  }

  const selectedTypeExists = SINGLETON_SECTIONS.includes(addType) && layout.sections.some(({ type }) => type === addType);
  const localized = getLocalizedProduct(previewProduct, locale);
  const status = dirty ? "Modifications non enregistrées" : revision && revision === publishedRevision ? "Publié" : revision ? "Brouillon enregistré" : "Nouveau brouillon";

  return <div className="space-y-3">
    <header className="rounded-2xl border border-border bg-card p-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={control} disabled={busy} onClick={() => { if (mayLeave()) router.push(ADMIN_PRODUCTS_PATH); }}>Catalogue</button>
        <h1 className="me-2 text-lg font-semibold">Product Page Builder</h1>
        <select className={inputClass + " !w-auto max-w-full"} aria-label="Produit" value={product.id} disabled={busy}
          onChange={(event) => { if (mayLeave()) choose(event.target.value); }}>
          {products.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
        <span role="status" className="rounded-full bg-muted px-3 py-1 text-sm">{status}{publishedRevision && revision !== publishedRevision ? " · Version en ligne" : ""}</span>
        {publishedRevision && <Link href={"/product/" + encodeURIComponent(baseline.slug)} target="_blank" className={control}>Voir en ligne</Link>}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Langue de l’aperçu" className="flex gap-1">
          {(["fr", "ar"] as const).map((item) => <button key={item} type="button" className={locale === item ? primary : control}
            aria-pressed={locale === item} onClick={() => setLocale(item)}>{item.toUpperCase()}</button>)}
        </div>
        <div role="group" aria-label="Taille de l’aperçu" className="flex gap-1">
          {(["desktop", "mobile"] as const).map((item) => <button key={item} type="button" className={device === item ? primary : control}
            aria-pressed={device === item} onClick={() => setDevice(item)}>{item === "desktop" ? "Desktop" : "Mobile"}</button>)}
        </div>
        <button type="button" className={control} title="Annuler" aria-label="Annuler" disabled={!editable || !past.length} onClick={() => step(false)}><Undo2 size={17} /></button>
        <button type="button" className={control} title="Rétablir" aria-label="Rétablir" disabled={!editable || !future.length} onClick={() => step(true)}><Redo2 size={17} /></button>
        <button type="button" className={control} disabled={!editable || products.length < 2} aria-expanded={duplicateOpen}
          onClick={() => setDuplicateOpen(!duplicateOpen)}><Copy size={15} /> Dupliquer</button>
        <button type="button" className={control + " ms-auto"} disabled={!editable} onClick={() => void save("draft")}>Enregistrer brouillon</button>
        <button type="button" className={primary} disabled={!editable} onClick={() => void save("publish")}>{busy ? "En cours…" : "Publier"}</button>
      </div>
      {duplicateOpen && <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-border pt-3">
        <Field label="Copier la mise en page d’un autre produit dans ce brouillon">
          <select className={inputClass} value={sourceId} disabled={busy} onChange={(event) => setSourceId(event.target.value)}>
            <option value="">Choisir un produit source</option>
            {products.filter((item) => item.id !== product.id).map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </Field>
        <button type="button" className={control} disabled={!sourceId || !editable} onClick={() => void save("duplicate")}>Copier vers le brouillon</button>
      </div>}
      {error && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-red-600">
        {error}<button type="button" className={control} onClick={() => { if (mayLeave()) reload(); }}>Recharger</button>
      </div>}
      {message && <p role="status" className="mt-3 text-sm text-emerald-700">{message}</p>}
    </header>

    <div className="grid gap-3 lg:grid-cols-[minmax(280px,340px)_minmax(0,1fr)]">
      <aside className="rounded-2xl border border-border bg-card p-3 lg:max-h-[78vh] lg:overflow-auto">
        <nav aria-label="Réglages du builder" className="mb-4 flex flex-wrap gap-1">
          {([["sections", "Sections"], ["theme", "Thème"], ["seo", "SEO & Produit"]] as const).map(([key, label]) => (
            <button key={key} type="button" className={tab === key ? primary : control} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>
          ))}
        </nav>
        <fieldset disabled={!editable} className="min-w-0 space-y-4">
          {tab === "sections" && <>
            <div className="flex gap-2">
              <select className={inputClass} aria-label="Type de section" value={addType} onChange={(event) => setAddType(event.target.value as SectionType)}>
                {Object.entries(sectionLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
              </select>
              <button type="button" className={control} disabled={selectedTypeExists || layout.sections.length >= MAX_LAYOUT_SECTIONS}
                onClick={() => insert(addType, layout.sections.length)}>Ajouter</button>
            </div>
            <ol className="space-y-1.5">
              {layout.sections.map((section, index) => <li key={section.id}
                className={"rounded-lg border p-1.5 " + (section.id === selected ? "border-[#2E6F65] bg-[#2E6F65]/10" : "border-border")}>
                <button type="button" className="block w-full truncate px-1.5 py-1 text-start text-sm font-semibold"
                  aria-pressed={section.id === selected} onClick={() => select(section.id)}>
                  {section.title[locale] || sectionLabels[section.type]}
                </button>
                <div className="flex flex-wrap gap-0.5">
                  <button type="button" className={iconControl} title="Monter" aria-label="Monter" disabled={!index} onClick={() => move(index, -1)}><ArrowUp size={15} /></button>
                  <button type="button" className={iconControl} title="Descendre" aria-label="Descendre" disabled={index === layout.sections.length - 1} onClick={() => move(index, 1)}><ArrowDown size={15} /></button>
                  <button type="button" className={iconControl} title="Dupliquer la section" aria-label="Dupliquer la section"
                    disabled={SINGLETON_SECTIONS.includes(section.type) || layout.sections.length >= MAX_LAYOUT_SECTIONS}
                    onClick={() => insert(section.type, index + 1, section)}><Copy size={15} /></button>
                  <button type="button" className={iconControl} title={section.hidden ? "Afficher" : "Masquer"} aria-label={section.hidden ? "Afficher" : "Masquer"}
                    onClick={() => updateSection(section.id, { hidden: !section.hidden })}>{section.hidden ? <EyeOff size={15} /> : <Eye size={15} />}</button>
                  <button type="button" className={iconControl} title="Supprimer" aria-label="Supprimer"
                    onClick={() => setLayout({ sections: layout.sections.filter(({ id }) => id !== section.id) })}><Trash2 size={15} /></button>
                </div>
              </li>)}
            </ol>
            {selectedSection && <Inspector section={selectedSection} locale={locale} update={(patch) => updateSection(selectedSection.id, patch)} />}
          </>}
          {tab === "theme" && <>
            {([["primary", "Couleur primaire"], ["accent", "Accent / or"], ["cta", "Couleur CTA"]] as const).map(([key, label]) =>
              <Field key={key} label={label}><input className="h-9 w-full" type="color" value={layout.theme[key]}
                onChange={(event) => setLayout({ theme: { ...layout.theme, [key]: event.target.value } })} /></Field>)}
            {([["scale", "Échelle typo (%)", 75, 150], ["radius", "Rayon (px)", 0, 48],
              ["spacing", "Espacement (px)", 0, 64], ["shadow", "Ombre (px)", 0, 48]] as const).map(([key, label, min, max]) =>
              <NumberField key={key} label={label} value={layout.theme[key]} min={min} max={max}
                onChange={(value) => setLayout({ theme: { ...layout.theme, [key]: value } })} />)}
          </>}
          {tab === "seo" && <>
            <Field label="Slug">
              <input className={inputClass} value={fields.slug} maxLength={120} pattern="[a-z0-9]+(-[a-z0-9]+)*"
                onChange={(event) => edit({ ...present, product: { ...fields, slug: event.target.value } })} />
            </Field>
            <Field label="SKU">
              <input className={inputClass} value={fields.sku} maxLength={120}
                onChange={(event) => edit({ ...present, product: { ...fields, sku: event.target.value } })} />
            </Field>
            <NumberField label="Stock" value={fields.stock} max={2147483647}
              onChange={(stock) => edit({ ...present, product: { ...fields, stock } })} />
            <Field label="Prix barré (MAD)">
              <input className={inputClass} type="number" min={0} max={99999999} step="0.01" value={fields.comparePrice ?? ""}
                onChange={(event) => edit({ ...present, product: { ...fields, comparePrice: event.target.value === "" ? null : Number(event.target.value) } })} />
            </Field>
            {(["title", "description"] as const).map((key) => <Field key={key} label={(key === "title" ? "Meta title " : "Meta description ") + locale.toUpperCase()}>
              <textarea className={inputClass} rows={key === "title" ? 2 : 3} maxLength={key === "title" ? 120 : 320}
                dir={locale === "ar" ? "rtl" : "ltr"} value={layout.seo[key][locale]}
                onChange={(event) => setLayout({ seo: { ...layout.seo, [key]: { ...layout.seo[key], [locale]: event.target.value } } })} />
            </Field>)}
            <div className="rounded-xl border border-border p-3 text-sm" aria-label="Aperçu SERP" dir={locale === "ar" ? "rtl" : "ltr"}>
              <div dir="ltr" className="break-all text-xs text-muted-foreground">/product/{fields.slug}{locale === "ar" && "/ar"}</div>
              <div className="mt-1 line-clamp-2 text-base text-blue-700">{layout.seo.title[locale] || localized.title + " — TefLook"}</div>
              <p className="mt-1 line-clamp-3">{layout.seo.description[locale] || localized.description}</p>
            </div>
          </>}
        </fieldset>
      </aside>
      <div className="min-h-[36rem] min-w-0 overflow-auto rounded-2xl border border-border bg-muted p-2 lg:max-h-[78vh]">
        <div className={"mx-auto min-h-full overflow-hidden rounded-xl bg-white shadow-sm " + (device === "mobile" ? "max-w-[390px]" : "w-full")}
          aria-label="Aperçu de la fiche produit">
          <Preview product={previewProduct} relatedProducts={related} layout={{ ...layout, sections: safeSections }}
            forcedLocale={locale} preview={{ device, selected, select }} />
        </div>
      </div>
    </div>
  </div>;
}

export function ProductPageBuilder({ initialId }: { initialId?: string }) {
  const [products, setProducts] = useState<AdminProduct[] | null>(null);
  const [productId, setProductId] = useState(initialId ?? "");
  const [state, setState] = useState<{ id: string; loaded: Loaded }>();
  const [error, setError] = useState("");
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api<AdminProduct[]>("/api/products?includeInactive=true", { signal: controller.signal }).then((items) => {
      setProducts(items);
      setProductId((current) => items.some(({ id }) => id === current) ? current : items[0]?.id ?? "");
    }).catch((failure) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!products || !productId) return;
    const controller = new AbortController();
    api<Loaded>(endpoint(productId), { signal: controller.signal })
      .then((loaded) => setState({ id: productId, loaded }))
      .catch((failure) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [products, productId, reloadCount]);

  function choose(id: string) {
    setError("");
    setState(undefined);
    setProductId(id);
  }

  function reload() {
    setError("");
    setState(undefined);
    setReloadCount((count) => count + 1);
  }

  const product = products?.find(({ id }) => id === productId);
  if (products && product && state?.id === productId) {
    return <LayoutEditor key={productId} products={products} product={product} loaded={state.loaded} choose={choose} reload={reload} />;
  }

  return <div className="space-y-3 rounded-2xl border border-border bg-card p-4">
    <Link className={control} href={ADMIN_PRODUCTS_PATH}>Catalogue</Link>
    <h1 className="text-xl font-semibold">Product Page Builder</h1>
    {error ? <p role="alert">{error}</p> : <p role="status">{products?.length === 0 ? "Le catalogue est vide." : "Chargement du produit…"}</p>}
    {error && product && <button type="button" className={control} onClick={reload}>Réessayer</button>}
  </div>;
}
