"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { Button } from "@/components/ui/button";
import { bundlePriceInCents, type Bundle, type BundleInput } from "@/lib/bundles";
import { fetchProducts, type ShopifyProduct } from "@/lib/shopify-storefront";
import { useTefLookLanguage } from "@/lib/teflook-language";
import { searchMatcher } from "@/lib/storefront-search";

const initial: BundleInput = {
  title_fr: "", title_ar: null, product_ids: [], price_mode: "fixed", price_value: 0, is_active: false,
};
const field = "min-h-10 w-full rounded-lg border border-border bg-background px-3 text-foreground focus-visible:outline-2 focus-visible:outline-[#2E6F65]";

export default function AdminBundlesPage() {
  const { permissions, isSuperAdmin } = useAdminPermissions();
  const { locale, direction, setLocale } = useTefLookLanguage();
  const ar = locale === "ar";
  const t = (fr: string, arabic: string) => ar ? arabic : fr;
  const money = new Intl.NumberFormat(ar ? "ar-MA" : "fr-MA", { style: "currency", currency: "MAD" });
  const canEdit = isSuperAdmin || permissions.products.edit;
  const canDelete = isSuperAdmin || permissions.products.delete;
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const [bundles, setBundles] = useState<Bundle[]>([]);
  const [products, setProducts] = useState<ShopifyProduct[]>([]);
  const [selected, setSelected] = useState<Bundle | null>(null);
  const [draft, setDraft] = useState<BundleInput>(initial);
  const [bundleQuery, setBundleQuery] = useState("");
  const [filter, setFilter] = useState<"active" | "archived" | "all">("all");
  const [deleteTarget, setDeleteTarget] = useState<Bundle | null>(null);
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

  useEffect(() => {
    const dialog = deleteDialog.current;
    if (deleteTarget) dialog?.showModal();
    return () => dialog?.close();
  }, [deleteTarget]);

  const bundleMatches = searchMatcher(bundleQuery);
  const visibleBundles = bundles.filter((bundle) =>
    (filter === "all" || (filter === "archived" ? bundle.bundle_archived : bundle.is_active && !bundle.bundle_archived))
    && bundleMatches(bundle.title_fr, bundle.title_ar, bundle.slug)
  );
  const title = (bundle: Bundle) => (ar && bundle.title_ar) || bundle.title_fr;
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
    if (!canEdit || saving || deleteTarget) return;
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
      setNotice(t("Bundle enregistré.", "تم حفظ الحزمة."));
    } catch (failure) {
      setError(failure instanceof Error && !ar ? failure.message : t("Impossible d’enregistrer le bundle.", "تعذر حفظ الحزمة."));
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(bundle: Bundle, remove = false) {
    if (!(remove ? canDelete : canEdit) || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/bundles", {
        method: remove ? "DELETE" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: bundle.id, updated_at: bundle.updated_at,
          ...(remove ? {} : { bundle_archived: !bundle.bundle_archived }),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setBundles((current) => [
        ...(remove ? [] : [data]),
        ...current.filter((entry) => entry.id !== bundle.id),
      ]);
      if (selected?.id === bundle.id) {
        // Keep unsaved edits when the only change was the archive status.
        if (remove) select(null);
        else setSelected(data);
      }
      setDeleteTarget(null);
      setNotice(remove ? t("Bundle supprimé.", "تم حذف الحزمة.") : data.bundle_archived
        ? t("Bundle archivé.", "تمت أرشفة الحزمة.") : t("Bundle désarchivé.", "تم إلغاء أرشفة الحزمة."));
    } catch (failure) {
      setError(failure instanceof Error && !ar ? failure.message : t("Impossible de modifier le bundle.", "تعذر تعديل الحزمة."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <main lang={locale} dir={direction} className="mx-auto max-w-6xl space-y-5 px-4 py-6">
      <header className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold">{t("Bundles", "الحزم")}</h1>
        <Button type="button" variant="outline" lang={ar ? "fr" : "ar"} onClick={() => setLocale(ar ? "fr" : "ar")}>
          {ar ? "Français" : "العربية"}
        </Button>
      </header>
      {error && !deleteTarget && <p role="alert" className="rounded-lg border border-red-400/40 p-3 text-sm text-red-600">{ar && loadFailed ? "تعذر تحميل الحزم." : error}</p>}
      {notice && <p role="status" className="text-sm font-semibold text-[#2E6F65]">{notice}</p>}
      {deleteTarget && (
        <dialog ref={deleteDialog} aria-labelledby="bundle-delete-title"
          onCancel={(event) => { event.preventDefault(); if (!saving) setDeleteTarget(null); }}
          className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-md max-h-[90dvh] space-y-3 overflow-y-auto rounded-xl border border-border bg-card p-5 text-card-foreground backdrop:bg-black/60">
          <h2 id="bundle-delete-title" className="text-base font-bold">{t("Supprimer définitivement ce bundle ?", "هل تريد حذف هذه الحزمة نهائيًا؟")}</h2>
          <p dir="auto">{title(deleteTarget)}</p>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={() => setDeleteTarget(null)}>{t("Annuler", "إلغاء")}</Button>
            <Button type="button" className="bg-red-700 text-white hover:bg-red-800" disabled={saving} onClick={() => void changeStatus(deleteTarget, true)}>
              {t("Confirmer la suppression", "تأكيد الحذف")}
            </Button>
          </div>
        </dialog>
      )}
      {loading ? <p role="status">{t("Chargement des bundles…", "جارٍ تحميل الحزم…")}</p> : !loadFailed && (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <section aria-label={t("Bundles enregistrés", "الحزم المحفوظة")} className="space-y-3 rounded-xl border border-border bg-card p-4">
            {canEdit && <Button type="button" onClick={() => select(null)} disabled={saving}>{t("Créer un bundle", "إنشاء حزمة")}</Button>}
            <label className="grid gap-1 text-sm font-semibold">
              {t("Rechercher par titre ou slug", "البحث بالعنوان أو المعرّف")}
              <input type="search" dir="auto" className={field} value={bundleQuery}
                onChange={(event) => setBundleQuery(event.target.value)} />
            </label>
            <div role="group" aria-label={t("Statut d’archivage", "حالة الأرشفة")} className="flex flex-wrap gap-2">
              {([["active", t("Actifs", "النشطة")], ["archived", t("Archivés", "المؤرشفة")], ["all", t("Tous", "الكل")]] as const).map(([key, label]) => (
                <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}
                  className="rounded-lg border border-border px-3 py-2 text-sm aria-pressed:border-[#E7B84B] aria-pressed:bg-[#E7B84B]/20">
                  {label}
                </button>
              ))}
            </div>
            {!visibleBundles.length && <p className="text-sm text-muted-foreground">{t("Aucun bundle trouvé.", "لم يتم العثور على حزم.")}</p>}
            <ul className="divide-y divide-border">
              {visibleBundles.map((bundle) => (
                <li key={bundle.id} className="py-1">
                  <button type="button" disabled={saving} onClick={() => select(bundle)} aria-pressed={selected?.id === bundle.id}
                    className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-3 text-start text-sm hover:bg-[#4C8F8B]/10 aria-pressed:bg-[#4C8F8B]/15">
                    <span dir="auto" className="min-w-0 break-words font-semibold">{title(bundle)}</span>
                    <span className={bundle.is_active ? "font-semibold text-[#2E6F65]" : "text-muted-foreground"}>
                      {bundle.bundle_archived ? t("Archivé", "مؤرشفة") : bundle.is_active ? t("Publié", "منشورة") : t("Inactif", "غير منشورة")}
                    </span>
                  </button>
                  {(canEdit || canDelete) && (
                    <div className="flex flex-wrap gap-2 px-2 pb-2">
                      {canEdit && <Button type="button" size="sm" variant="outline" disabled={saving || !!deleteTarget} onClick={() => void changeStatus(bundle)}>
                        {bundle.bundle_archived ? t("Désarchiver", "إلغاء الأرشفة") : t("Archiver", "أرشفة")}
                      </Button>}
                      {canDelete && <Button type="button" size="sm" variant="outline" disabled={saving || !!deleteTarget}
                        onClick={() => { setError(""); setDeleteTarget(bundle); }}>{t("Supprimer", "حذف")}</Button>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
          {(canEdit || selected) && (
            <form onSubmit={save} className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-6">
              <h2 className="font-display text-lg font-bold">{selected ? title(selected) : t("Nouveau bundle", "حزمة جديدة")}</h2>
              <fieldset disabled={!canEdit || saving || !!deleteTarget} className="space-y-4 disabled:opacity-80">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-sm font-semibold">{t("Titre français", "العنوان بالفرنسية")}
                    <input className={field} value={draft.title_fr} lang="fr" dir="ltr" required maxLength={120}
                      onChange={(event) => setDraft({ ...draft, title_fr: event.target.value })} />
                  </label>
                  <label className="grid gap-1 text-sm font-semibold">{t("Titre arabe", "العنوان بالعربية")}
                    <input className={field} lang="ar" dir="rtl" value={draft.title_ar ?? ""} maxLength={120}
                      onChange={(event) => setDraft({ ...draft, title_ar: event.target.value || null })} />
                  </label>
                </div>

                <fieldset className="space-y-2">
                  <legend className="text-sm font-semibold">{t("Produits inclus", "المنتجات المضمّنة")} ({draft.product_ids.length}/10)</legend>
                  {draft.product_ids.length > 0 && (
                    <ul className="flex flex-wrap gap-2">
                      {draft.product_ids.map((id) => (
                        <li key={id}>
                          <button type="button" title={t("Retirer du bundle", "إزالة من الحزمة")}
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
                      <input type="search" value={productQuery} className={field} aria-label={t("Rechercher un produit", "البحث عن منتج")}
                        placeholder={t("Rechercher un produit…", "البحث عن منتج…")} onChange={(event) => setProductQuery(event.target.value)} />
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
                                <span className="flex-1" dir="auto">{(ar && product.title_ar) || product.title}</span>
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
                  <label className="grid gap-1 text-sm font-semibold">{t("Mode de tarification", "طريقة التسعير")}
                    <select className={field} value={draft.price_mode} onChange={(event) => setDraft({
                      ...draft, price_mode: event.target.value === "percentage" ? "percentage" : "fixed", price_value: 0,
                    })}>
                      <option value="fixed">{t("Tarif fixe (MAD)", "سعر ثابت (MAD)")}</option>
                      <option value="percentage">{t("Remise (%)", "الخصم (%)")}</option>
                    </select>
                  </label>
                  <label className="grid gap-1 text-sm font-semibold">{draft.price_mode === "fixed" ? t("Tarif (MAD)", "السعر (MAD)") : t("Remise (%)", "الخصم (%)")}
                    <input className={field} type="number" dir="ltr" required min="0.01" step="0.01"
                      max={draft.price_mode === "fixed" ? "1000000" : "99.99"} value={draft.price_value || ""}
                      onChange={(event) => setDraft({ ...draft, price_value: Number(event.target.value) })} />
                  </label>
                </div>
                {draft.product_ids.length >= 2 && preview !== null && (
                  <p className="text-sm">{t("Prix en boutique", "السعر في المتجر")} <strong>{money.format(preview / 100)}</strong> · {t("Produits séparés", "سعر المنتجات منفردة")} {money.format(subtotal / 100)}</p>
                )}
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <input className="size-4 accent-[#2E6F65]" type="checkbox" checked={draft.is_active}
                    onChange={(event) => setDraft({ ...draft, is_active: event.target.checked })} />
                  {t("Actif dans la boutique hors archivage", "مفعّلة في المتجر عند عدم الأرشفة")}
                </label>
              </fieldset>
              {canEdit && <Button type="submit" disabled={saving || !!deleteTarget || draft.product_ids.length < 2}>
                {saving ? t("Enregistrement…", "جارٍ الحفظ…") : t("Enregistrer", "حفظ")}
              </Button>}
            </form>
          )}
        </div>
      )}
    </main>
  );
}
