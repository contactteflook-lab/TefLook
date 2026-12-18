"use client";

import React, { useRef, useState } from "react";
import {
  ChevronDown,
  ImagePlus,
  Layers,
  LoaderCircle,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Type,
} from "lucide-react";
import { compressProductImageToR2WebP } from "@/lib/compress-image";
import {
  TEFLOOK_DEFAULT_GUARANTEES,
  TEFLOOK_DEFAULT_MARQUEE,
  type ProductGuaranteeItem,
  type ProductPackOffer,
  type ProductPageContent,
} from "@/lib/product-page-content";
import { cn } from "@/lib/utils";

interface R2SingleImageFieldProps {
  label: string;
  value: string;
  disabled?: boolean;
  onChange: (nextUrl: string) => void;
  onNotify?: (msg: string, type?: "success" | "error") => void;
}

function R2SingleImageField({
  label,
  value,
  disabled = false,
  onChange,
  onNotify,
}: R2SingleImageFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  async function handleSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || disabled) return;

    setUploading(true);
    try {
      const compressed = await compressProductImageToR2WebP(file);
      const fd = new FormData();
      fd.append("file", compressed);
      const res = await fetch("/api/upload?folder=products&target=r2", {
        method: "POST",
        credentials: "same-origin",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok || !json?.url) {
        throw new Error(json?.error || "Échec de l'envoi vers Cloudflare R2.");
      }
      onChange(String(json.url));
      onNotify?.(
        `Image compressée (${Math.round(compressed.size / 1024)} Ko) envoyée vers R2 !`
      );
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : "Erreur d'upload R2.",
        "error"
      );
    } finally {
      setUploading(false);
    }
  }

  async function handleRemove() {
    if (!value || disabled) return;
    const prevUrl = value;
    onChange("");
    try {
      await fetch(`/api/upload?url=${encodeURIComponent(prevUrl)}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
    } catch {
      // Non-blocking R2 delete cleanup
    }
  }

  return (
    <div className="space-y-1.5">
      <span className="block text-xs font-medium text-muted-foreground">
        {label}
      </span>
      <div className="flex flex-wrap items-center gap-3">
        {value ? (
          <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-border bg-muted">
            <img
              src={value}
              alt={label}
              className="h-full w-full object-cover"
            />
          </div>
        ) : null}

        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={handleSelect}
        />

        <button
          type="button"
          disabled={disabled || uploading}
          onClick={() => inputRef.current?.click()}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold hover:bg-muted disabled:opacity-50"
        >
          {uploading ? (
            <>
              <LoaderCircle size={14} className="animate-spin" />
              <span>Compression R2...</span>
            </>
          ) : (
            <>
              <ImagePlus size={14} />
              <span>{value ? "Remplacer (R2 WebP)" : "Importer (R2 WebP)"}</span>
            </>
          )}
        </button>

        {value && !disabled && (
          <button
            type="button"
            onClick={() => void handleRemove()}
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-destructive/30 px-2.5 text-xs font-semibold text-destructive hover:bg-destructive/10"
          >
            <Trash2 size={13} />
            <span>Supprimer</span>
          </button>
        )}
      </div>
    </div>
  );
}

interface ProductDtcContentEditorProps {
  value: ProductPageContent;
  disabled?: boolean;
  onChange: (next: ProductPageContent) => void;
  onNotify?: (msg: string, type?: "success" | "error") => void;
}

export function ProductDtcContentEditor({
  value,
  disabled = false,
  onChange,
  onNotify,
}: ProductDtcContentEditorProps) {
  const [expanded, setExpanded] = useState(false);

  function updateField<K extends keyof ProductPageContent>(
    key: K,
    nextVal: ProductPageContent[K]
  ) {
    onChange({
      ...value,
      [key]: nextVal,
    });
  }

  function addPack() {
    const idx = value.packs.length + 1;
    const nextPack: ProductPackOffer = {
      id: `pack-${Date.now()}-${idx}`,
      label: idx === 1 ? "1x Unité" : idx === 2 ? "2x Duo Fratrie" : `${idx}x Pack Famille`,
      quantity: idx,
      price_mad: 0,
      compare_at_price_mad: null,
      badge: idx === 2 ? "Le plus populaire" : idx === 3 ? "Meilleure offre" : "",
      thumbnail_url: "",
    };
    updateField("packs", [...value.packs, nextPack]);
  }

  function updatePack(index: number, patch: Partial<ProductPackOffer>) {
    const next = value.packs.map((p, i) => (i === index ? { ...p, ...patch } : p));
    updateField("packs", next);
  }

  function removePack(index: number) {
    updateField(
      "packs",
      value.packs.filter((_, i) => i !== index)
    );
  }

  function updateGuarantee(
    index: number,
    patch: Partial<ProductGuaranteeItem>
  ) {
    const base =
      value.guarantees.length > 0
        ? value.guarantees
        : TEFLOOK_DEFAULT_GUARANTEES.map((g) => ({ ...g }));
    const next = base.map((g, i) => (i === index ? { ...g, ...patch } : g));
    updateField("guarantees", next);
  }

  const inputCls =
    "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50";

  return (
    <section className="rounded-xl border border-border bg-card overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-muted/50 transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Sparkles size={16} className="shrink-0 text-[#4B9393]" />
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Contenu Page Produit (DTC)
            </h2>
            <p className="text-xs text-muted-foreground">
              Packs quantité, Story éditoriale, Showcase R2, Bandeau défilant, Spotlight &amp; Garanties
            </p>
          </div>
        </div>
        <ChevronDown
          size={18}
          className={cn(
            "shrink-0 text-muted-foreground transition-transform",
            expanded && "rotate-180"
          )}
        />
      </button>

      {expanded && (
        <div className="border-t border-border p-4 space-y-6">
          {/* 1. Packs / Offres Quantité */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <Layers size={14} className="text-[#4B9393]" />
                <span>Packs / Offres Quantité (Sélecteur Bundle)</span>
              </div>
              {!disabled && (
                <button
                  type="button"
                  onClick={addPack}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-semibold hover:bg-muted"
                >
                  <Plus size={13} />
                  Ajouter un pack
                </button>
              )}
            </div>

            {value.packs.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                Aucun pack configuré (optionnel — le produit affichera le sélecteur de quantité classique).
              </p>
            ) : (
              <div className="space-y-3">
                {value.packs.map((pack, idx) => (
                  <div
                    key={pack.id || idx}
                    className="rounded-xl border border-border bg-muted/20 p-3 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-foreground">
                        Pack #{idx + 1}
                      </span>
                      {!disabled && (
                        <button
                          type="button"
                          onClick={() => removePack(idx)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-destructive hover:underline"
                        >
                          <Trash2 size={12} />
                          Retirer
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2.5">
                      <label className="md:col-span-2 space-y-1 text-xs text-muted-foreground">
                        <span>Libellé (ex: 2x Duo Fratrie)</span>
                        <input
                          type="text"
                          disabled={disabled}
                          value={pack.label}
                          onChange={(e) =>
                            updatePack(idx, { label: e.target.value })
                          }
                          className={inputCls}
                        />
                      </label>
                      <label className="space-y-1 text-xs text-muted-foreground">
                        <span>Quantité</span>
                        <input
                          type="number"
                          min={1}
                          disabled={disabled}
                          value={pack.quantity}
                          onChange={(e) =>
                            updatePack(idx, {
                              quantity: Math.max(1, Number(e.target.value) || 1),
                            })
                          }
                          className={inputCls}
                        />
                      </label>
                      <label className="space-y-1 text-xs text-muted-foreground">
                        <span>Prix Pack (MAD)</span>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          disabled={disabled}
                          value={pack.price_mad}
                          onChange={(e) =>
                            updatePack(idx, {
                              price_mad: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className={inputCls}
                        />
                      </label>
                      <label className="space-y-1 text-xs text-muted-foreground">
                        <span>Prix comparé (MAD)</span>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          disabled={disabled}
                          value={pack.compare_at_price_mad ?? ""}
                          onChange={(e) =>
                            updatePack(idx, {
                              compare_at_price_mad: e.target.value
                                ? Number(e.target.value)
                                : null,
                            })
                          }
                          className={inputCls}
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                      <label className="space-y-1 text-xs text-muted-foreground">
                        <span>Badge (ex: Le plus populaire)</span>
                        <input
                          type="text"
                          disabled={disabled}
                          value={pack.badge || ""}
                          onChange={(e) =>
                            updatePack(idx, { badge: e.target.value })
                          }
                          className={inputCls}
                        />
                      </label>

                      <R2SingleImageField
                        label="Miniature Pack (optionnelle)"
                        value={pack.thumbnail_url || ""}
                        disabled={disabled}
                        onChange={(url) => updatePack(idx, { thumbnail_url: url })}
                        onNotify={onNotify}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 2. Story / Introduction Éditoriale */}
          <div className="space-y-3 border-t border-border pt-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <Type size={14} className="text-[#F67D56]" />
              <span>Story &amp; Introduction Éditoriale</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs text-muted-foreground">
                <span>Titre accrocheur (ex: Moins d&apos;écrans, plus de fierté)</span>
                <input
                  type="text"
                  disabled={disabled}
                  value={value.story_headline}
                  onChange={(e) => updateField("story_headline", e.target.value)}
                  className={inputCls}
                />
              </label>
              <label className="space-y-1 text-xs text-muted-foreground">
                <span>Idéal pour (ex: Jeunes de 9–14 ans qui souhaitent mieux s’organiser)</span>
                <input
                  type="text"
                  disabled={disabled}
                  value={value.story_ideal_for}
                  onChange={(e) => updateField("story_ideal_for", e.target.value)}
                  className={inputCls}
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs text-muted-foreground">
              <span>Paragraphe d&apos;introduction</span>
              <textarea
                rows={3}
                disabled={disabled}
                value={value.story_intro}
                onChange={(e) => updateField("story_intro", e.target.value)}
                className={inputCls}
              />
            </label>

            <label className="block space-y-1 text-xs text-muted-foreground">
              <span>Les bénéfices clés (1 par ligne, 4–6 puces)</span>
              <textarea
                rows={4}
                disabled={disabled}
                placeholder={"Développe l'autonomie sans cris\nRéduit le temps d'écran au quotidien\nRenforce la confiance en soi"}
                value={value.story_benefits.join("\n")}
                onChange={(e) =>
                  updateField(
                    "story_benefits",
                    e.target.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
                  )
                }
                className={inputCls}
              />
            </label>
          </div>

          {/* 3. Showcase Visuel & Caractéristiques */}
          <div className="space-y-3 border-t border-border pt-4">
            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Showcase Visuel &amp; Caractéristiques
            </p>

            <R2SingleImageField
              label="Image Showcase éditoriale / annotée (Cloudflare R2 WebP)"
              value={value.showcase_image_url}
              disabled={disabled}
              onChange={(url) => updateField("showcase_image_url", url)}
              onNotify={onNotify}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs text-muted-foreground">
                <span>Caractéristiques principales (1 par ligne)</span>
                <textarea
                  rows={4}
                  disabled={disabled}
                  value={value.showcase_features.join("\n")}
                  onChange={(e) =>
                    updateField(
                      "showcase_features",
                      e.target.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
                    )
                  }
                  className={inputCls}
                />
              </label>

              <label className="block space-y-1 text-xs text-muted-foreground">
                <span>Conseils d&apos;utilisation</span>
                <textarea
                  rows={4}
                  disabled={disabled}
                  value={value.showcase_usage_tips}
                  onChange={(e) =>
                    updateField("showcase_usage_tips", e.target.value)
                  }
                  className={inputCls}
                />
              </label>
            </div>
          </div>

          {/* 4. Bandeau Défilant (Marquee Ticker) */}
          <div className="space-y-2 border-t border-border pt-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Bandeau Défilant (Marquee Ticker — 1 puce par ligne)
              </span>
              {!disabled && (
                <button
                  type="button"
                  onClick={() =>
                    updateField("marquee_items", [...TEFLOOK_DEFAULT_MARQUEE])
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4B9393] hover:underline"
                >
                  <RotateCcw size={12} />
                  Valeurs TefLook
                </button>
              )}
            </div>
            <textarea
              rows={3}
              disabled={disabled}
              value={value.marquee_items.join("\n")}
              onChange={(e) =>
                updateField(
                  "marquee_items",
                  e.target.value
                    .split(/\r?\n/)
                    .map((s) => s.trim().toUpperCase())
                    .filter(Boolean)
                )
              }
              className={inputCls}
            />
          </div>

          {/* 5. Bloc Spotlight / Combo */}
          <div className="space-y-3 border-t border-border pt-4">
            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Bloc Spotlight / Combo (Optionnel)
            </p>
            <R2SingleImageField
              label="Image Spotlight / Combo (Cloudflare R2 WebP)"
              value={value.spotlight_image_url}
              disabled={disabled}
              onChange={(url) => updateField("spotlight_image_url", url)}
              onNotify={onNotify}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs text-muted-foreground">
                <span>Titre Spotlight</span>
                <input
                  type="text"
                  disabled={disabled}
                  value={value.spotlight_headline}
                  onChange={(e) =>
                    updateField("spotlight_headline", e.target.value)
                  }
                  className={inputCls}
                />
              </label>
              <label className="space-y-1 text-xs text-muted-foreground">
                <span>Texte bouton CTA (ex: Profiter du Pack)</span>
                <input
                  type="text"
                  disabled={disabled}
                  value={value.spotlight_cta_label}
                  onChange={(e) =>
                    updateField("spotlight_cta_label", e.target.value)
                  }
                  className={inputCls}
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs text-muted-foreground">
                <span>Description Spotlight</span>
                <textarea
                  rows={2}
                  disabled={disabled}
                  value={value.spotlight_description}
                  onChange={(e) =>
                    updateField("spotlight_description", e.target.value)
                  }
                  className={inputCls}
                />
              </label>
              <label className="space-y-1 text-xs text-muted-foreground">
                <span>Lien ou ancre CTA (défaut: #product-order-box)</span>
                <input
                  type="text"
                  disabled={disabled}
                  value={value.spotlight_cta_href}
                  onChange={(e) =>
                    updateField("spotlight_cta_href", e.target.value)
                  }
                  className={inputCls}
                />
              </label>
            </div>
          </div>

          {/* 6. Garanties (4 items) */}
          <div className="space-y-3 border-t border-border pt-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <ShieldCheck size={14} className="text-[#4B9393]" />
                <span>Garanties (4 éléments)</span>
              </div>
              {!disabled && (
                <button
                  type="button"
                  onClick={() =>
                    updateField(
                      "guarantees",
                      TEFLOOK_DEFAULT_GUARANTEES.map((g) => ({ ...g }))
                    )
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4B9393] hover:underline"
                >
                  <RotateCcw size={12} />
                  Réinitialiser
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(value.guarantees.length > 0
                ? value.guarantees
                : TEFLOOK_DEFAULT_GUARANTEES
              ).map((g, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2 rounded-lg border border-border bg-muted/20 p-2"
                >
                  <select
                    disabled={disabled}
                    value={g.icon}
                    onChange={(e) =>
                      updateGuarantee(idx, {
                        icon: e.target.value as ProductGuaranteeItem["icon"],
                      })
                    }
                    className="h-9 rounded-lg border border-input bg-background px-2 text-xs font-semibold"
                  >
                    <option value="truck">Livraison</option>
                    <option value="shield">Paiement sûr</option>
                    <option value="sparkles">Sans écran</option>
                    <option value="rotate">Échange</option>
                    <option value="heart">Famille</option>
                    <option value="check">Validé</option>
                  </select>
                  <input
                    type="text"
                    disabled={disabled}
                    value={g.label}
                    onChange={(e) =>
                      updateGuarantee(idx, { label: e.target.value })
                    }
                    className={inputCls}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
