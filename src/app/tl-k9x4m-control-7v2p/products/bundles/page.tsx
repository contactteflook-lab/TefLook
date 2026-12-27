"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { Button } from "@/components/ui/button";
import { bundlePriceInCents, type Bundle, type BundleInput } from "@/lib/bundles";
import { fetchProducts, type ShopifyProduct } from "@/lib/shopify-storefront";
import { searchMatcher } from "@/lib/storefront-search";

const initial: BundleInput = {
  title_fr: "", title_ar: null, product_ids: [], price_mode: "fixed", price_value: 0, is_active: false,
};
const field = "min-h-10 w-full rounded-lg border border-border bg-background px-3 text-foreground focus-visible:outline-2 focus-visible:outline-[#2E6F65]";
const money = new Intl.NumberFormat("fr-MA", { style: "currency", currency: "MAD" });

export default function AdminBundlesPage() {
  const { permissions, isSuperAdmin } = useAdminPermissions();
  const canEdit = isSuperAdmin || permissions.products.edit;
  const [bundles, setBundles] = useState<Bundle[]>([]);
  const [products, setProducts] = useState<ShopifyProduct[]>([]);
  const [selected, setSelected] = useState<Bundle | null>(null);
  const [draft, setDraft] = useState<BundleInput>(initial);
  const [productQuery, setProductQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/admin/bundles", { signal: controller.signal }).then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setBundles(result);
    }).catch((failure: Error) => {
      if (controller.signal.aborted) return;
      setLoadFailed(true);
      setError(failure.message);
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });

    void fetchProducts().then((items) => { if (!controller.signal.aborted) setProducts(items); })
      .catch(() => { if (!controller.signal.aborted) setProducts([]); });
    return () => controller.abort();
  }, []);

  const productById = new Map(products.map((product) => [product.id, product]));
  const matches = searchMatcher(productQuery);
  const included = draft.product_ids.map((id) => productById.get(id));
  const subtotal = included.reduce((sum, product) => sum + Math.round(Number(product?.priceRange.minVariantPrice.amount ?? 0) * 100), 0);
  const preview = included.every(Boolean) ? bundlePriceInCents(draft, subtotal) : null;

  function select(bundle: Bundle | null) {
    setSelected(bundle);
    setDraft(bundle ?? initial);
    setProductQuery("");
    setError("");
    setNotice("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await fetch("/api/admin/bundles", {
        method: selected ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(selected ? { id: selected.id, updated_at: selected.updated_at, bundle: draft } : draft),
      });
      const data = await result.json();
      if (!result.ok) throw new Error(data.error);
      setBundles((current) => [data, ...current.filter((bundle) => bundle.id !== data.id)]);
      select(data);
      setNotice("Bundle enregistré.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Impossible d’enregistrer le bundle.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main lang="fr" className="mx-auto max-w-6xl space-y-5 px-4 py-6">
      <h1 className="font-display text-2xl font-bold">Bundles</h1>
      {error && <p role="alert" className="rounded-lg border border-red-400/40 p-3 text-sm text-red-600">{error}</p>}
      {notice && <p role="status" className="text-sm font-semibold text-[#2E6F65]">{notice}</p>}
      {loading ? <p role="status">Chargement des bundles…</p> : !loadFailed && (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <section aria-label="Bundles enregistrés" className="space-y-3 rounded-xl border border-border bg-card p-4">
            {canEdit && <Button type="button" onClick={() => select(null)} disabled={saving}>Créer un bundle</Button>}
            {bundles.length === 0 && <p className="text-sm text-muted-foreground">Aucun bundle enregistré.</p>}
            <ul className="divide-y divide-border">
              {bundles.map((bundle) => (
                <li key={bundle.id}>
                  <button type="button" disabled={saving} onClick={() => select(bundle)} aria-pressed={selected?.id === bundle.id}
                    className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-3 text-start text-sm hover:bg-[#4C8F8B]/10 aria-pressed:bg-[#4C8F8B]/15">
                    <span className="font-semibold">{bundle.title_fr}</span>
                    <span className={bundle.is_active ? "font-semibold text-[#2E6F65]" : "text-muted-foreground"}>
                      {bundle.is_active ? "Actif" : "Inactif"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
          {(canEdit || selected) && (
            <form onSubmit={save} className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-6">
              <h2 className="font-display text-lg font-bold">{selected ? selected.title_fr : "Nouveau bundle"}</h2>
              <fieldset disabled={!canEdit || saving} className="space-y-4 disabled:opacity-80">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-sm font-semibold">Titre français
                    <input className={field} value={draft.title_fr} required maxLength={120}
                      onChange={(event) => setDraft({ ...draft, title_fr: event.target.value })} />
                  </label>
                  <label className="grid gap-1 text-sm font-semibold">Titre arabe
                    <input className={field} lang="ar" dir="rtl" value={draft.title_ar ?? ""} maxLength={120}
                      onChange={(event) => setDraft({ ...draft, title_ar: event.target.value || null })} />
                  </label>
                </div>

                <fieldset className="space-y-2">
                  <legend className="text-sm font-semibold">Produits inclus ({draft.product_ids.length}/10)</legend>
                  {draft.product_ids.length > 0 && (
                    <ul className="flex flex-wrap gap-2">
                      {draft.product_ids.map((id) => (
                        <li key={id}>
                          <button type="button" title="Retirer du bundle"
                            className="rounded-full border border-[#4C8F8B]/35 px-3 py-1 text-xs hover:bg-[#4C8F8B]/15"
                            onClick={() => setDraft({ ...draft, product_ids: draft.product_ids.filter((item) => item !== id) })}>
                            {productById.get(id)?.title || id} <span aria-hidden="true">×</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {canEdit && (
                    <>
                      <input type="search" value={productQuery} className={field} aria-label="Rechercher un produit"
                        placeholder="Rechercher un produit…" onChange={(event) => setProductQuery(event.target.value)} />
                      <ul className="max-h-48 divide-y divide-border overflow-y-auto rounded-lg border border-border">
                        {products.filter((product) => matches(product.title, product.title_ar, product.sku)).map((product) => {
                          const checked = draft.product_ids.includes(product.id);
                          return (
                            <li key={product.id}>
                              <label className="flex items-center gap-3 px-3 py-2 text-sm">
                                <input type="checkbox" checked={checked} disabled={!checked && draft.product_ids.length >= 10}
                                  className="size-4 accent-[#2E6F65]" onChange={() => setDraft({
                                    ...draft, product_ids: checked ? draft.product_ids.filter((id) => id !== product.id) : [...draft.product_ids, product.id],
                                  })} />
                                <span className="flex-1">{product.title}</span>
                                <span className="text-xs text-muted-foreground">{money.format(Number(product.priceRange.minVariantPrice.amount))}</span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    </>
                  )}
                </fieldset>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-sm font-semibold">Mode de tarification
                    <select className={field} value={draft.price_mode} onChange={(event) => setDraft({
                      ...draft, price_mode: event.target.value === "percentage" ? "percentage" : "fixed", price_value: 0,
                    })}>
                      <option value="fixed">Tarif fixe (MAD)</option>
                      <option value="percentage">Remise (%)</option>
                    </select>
                  </label>
                  <label className="grid gap-1 text-sm font-semibold">{draft.price_mode === "fixed" ? "Tarif (MAD)" : "Remise (%)"}
                    <input className={field} type="number" required min="0.01" step="0.01"
                      max={draft.price_mode === "fixed" ? "1000000" : "99.99"} value={draft.price_value || ""}
                      onChange={(event) => setDraft({ ...draft, price_value: Number(event.target.value) })} />
                  </label>
                </div>
                {draft.product_ids.length >= 2 && preview !== null && (
                  <p className="text-sm">Prix en boutique <strong>{money.format(preview / 100)}</strong> · Produits séparés {money.format(subtotal / 100)}</p>
                )}
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <input className="size-4 accent-[#2E6F65]" type="checkbox" checked={draft.is_active}
                    onChange={(event) => setDraft({ ...draft, is_active: event.target.checked })} />
                  Actif dans la boutique
                </label>
              </fieldset>
              {canEdit && <Button type="submit" disabled={saving || draft.product_ids.length < 2}>
                {saving ? "Enregistrement…" : "Enregistrer"}
              </Button>}
            </form>
          )}
        </div>
      )}
    </main>
  );
}
