"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  LoaderCircle,
  MapPin,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Truck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { MOROCCAN_CITIES_OPTIONS } from "@/lib/checkout-fields";
import {
  DEFAULT_SHIPPING_SETTINGS,
  fetchSiteSettings,
  saveSiteSettings,
  type CityShippingRate,
  type ShippingSettings,
} from "@/lib/site-settings";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { useResetConfirm } from "@/components/admin/ResetConfirmBanner";
import { cn } from "@/lib/utils";

const CITY_AUTOCOMPLETE_SUGGESTIONS = Array.from(
  new Set([
    ...MOROCCAN_CITIES_OPTIONS,
    "Safi",
    "Essaouira",
    "Laâyoune",
    "Settat",
    "Dakhla",
    "Taza",
    "Al Hoceïma",
    "Ouarzazate",
    "Khouribga",
    "Béni Mellal",
    "Nador",
    "Mohammedia",
    "El Jadida",
    "Kénitra",
  ])
);

function normalizeCityKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function formatCustomCityName(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((word) =>
      word.length > 0
        ? word.charAt(0).toLocaleUpperCase("fr-FR") + word.slice(1)
        : ""
    )
    .join(" ");
}

export function AdminShippingSettingsCard() {
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const { requestReset } = useResetConfirm();
  const canEdit = isSuperAdmin || permissions.whatsapp_support.edit || permissions.orders.edit;

  const [shipping, setShipping] = useState<ShippingSettings>(DEFAULT_SHIPPING_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingCityAction, setSavingCityAction] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  const [newCity, setNewCity] = useState("");
  const [newCityFee, setNewCityFee] = useState("20");

  const showToast = (message: string, type: "success" | "error" = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4500);
  };

  useEffect(() => {
    fetchSiteSettings()
      .then((s) => {
        if (s?.shipping_settings) {
          setShipping(s.shipping_settings);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  async function handleAddCityRate() {
    const cleanCity = formatCustomCityName(newCity);
    const fee = Math.round(Number(newCityFee) * 100) / 100;
    if (!cleanCity || !Number.isFinite(fee) || fee < 0) {
      showToast("Veuillez saisir une ville et un tarif valide (>= 0 MAD).", "error");
      return;
    }

    const prevShipping = shipping;
    const existingIdx = prevShipping.city_rates.findIndex(
      (r) => normalizeCityKey(r.city) === normalizeCityKey(cleanCity)
    );
    const nextRates: CityShippingRate[] = [...prevShipping.city_rates];
    if (existingIdx >= 0) {
      nextRates[existingIdx] = { city: cleanCity, fee };
    } else {
      nextRates.push({ city: cleanCity, fee });
    }
    const nextShipping: ShippingSettings = {
      ...prevShipping,
      city_rates: nextRates,
    };

    setShipping(nextShipping);
    setNewCity("");
    setSavingCityAction(true);

    try {
      const res = await saveSiteSettings({ shipping_settings: nextShipping });
      if (res.success && res.data?.shipping_settings) {
        setShipping(res.data.shipping_settings);
        showToast(
          existingIdx >= 0
            ? `Tarif pour « ${cleanCity} » mis à jour (${fee <= 0 ? "Gratuit" : `${fee} MAD`}).`
            : `Ville « ${cleanCity} » ajoutée (${fee <= 0 ? "Gratuit" : `${fee} MAD`}) et synchronisée avec le checkout !`
        );
      } else {
        setShipping(prevShipping);
        showToast(
          res.error || "Erreur lors de l'enregistrement de la ville dans Supabase.",
          "error"
        );
      }
    } finally {
      setSavingCityAction(false);
    }
  }

  async function handleRemoveCityRate(cityName: string) {
    const prevShipping = shipping;
    const nextShipping: ShippingSettings = {
      ...prevShipping,
      city_rates: prevShipping.city_rates.filter((r) => r.city !== cityName),
    };

    setShipping(nextShipping);
    setSavingCityAction(true);
    try {
      const res = await saveSiteSettings({ shipping_settings: nextShipping });
      if (res.success && res.data?.shipping_settings) {
        setShipping(res.data.shipping_settings);
        showToast(`Tarif pour « ${cityName} » supprimé.`);
      } else {
        setShipping(prevShipping);
        showToast(res.error || "Erreur lors de la suppression.", "error");
      }
    } finally {
      setSavingCityAction(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || saving) return;
    setSaving(true);
    try {
      const res = await saveSiteSettings({ shipping_settings: shipping });
      if (res.success && res.data?.shipping_settings) {
        setShipping(res.data.shipping_settings);
        showToast("Paramètres de livraison enregistrés avec succès !");
      } else {
        showToast(res.error || "Erreur lors de la sauvegarde.", "error");
      }
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="rounded-2xl sm:rounded-3xl border border-border bg-card p-8 grid place-items-center">
        <LoaderCircle size={26} className="animate-spin text-[#3D998A]" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {toast && (
        <div
          className={cn(
            "fixed top-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold text-white",
            toast.type === "error" ? "bg-rose-600" : "bg-emerald-700"
          )}
        >
          <CheckCircle2 size={16} />
          <span>{toast.message}</span>
        </div>
      )}

      <form onSubmit={handleSave}>
        <fieldset
          disabled={!canEdit}
          className="rounded-2xl sm:rounded-3xl border border-border bg-card p-6 sm:p-8 shadow-xs space-y-6"
        >
          {/* Card Header */}
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-border">
            <div className="flex items-center gap-3">
              <div className="grid size-11 place-items-center rounded-2xl bg-[#3D998A]/15 text-[#3D998A] shrink-0">
                <Truck size={22} />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-foreground">
                  Paramètres de Livraison
                </h2>
                <p className="text-xs text-muted-foreground">
                  Tarifs COD, seuil de livraison gratuite et frais personnalisés par ville marocaine.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                setShipping((prev) => ({
                  ...prev,
                  is_shipping_enabled: !prev.is_shipping_enabled,
                }))
              }
              className={cn(
                "inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold border transition-colors cursor-pointer",
                shipping.is_shipping_enabled
                  ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                  : "bg-slate-200 border-slate-300 text-slate-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300"
              )}
            >
              <span>
                {shipping.is_shipping_enabled
                  ? "Frais de livraison ACTIVÉS"
                  : "Livraison 100% GRATUITE (Frais désactivés)"}
              </span>
            </button>
          </div>

          {/* Standard Fee & Free Shipping Threshold */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-border bg-background/60 p-4 space-y-2.5">
              <label className="block text-xs font-bold text-foreground">
                Tarif de livraison standard (MAD)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0"
                  step="1"
                  disabled={!shipping.is_shipping_enabled}
                  value={shipping.standard_shipping_fee}
                  onChange={(e) =>
                    setShipping((prev) => ({
                      ...prev,
                      standard_shipping_fee: Math.max(0, Number(e.target.value || 0)),
                    }))
                  }
                  className="w-full h-11 px-3.5 rounded-xl border border-border bg-card text-sm font-bold outline-none focus:border-[#3D998A] disabled:opacity-50"
                />
                <span className="text-xs font-bold text-muted-foreground shrink-0">MAD</span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Appliqué par défaut sous le seuil de livraison gratuite (sauf tarif ville spécifique).
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-background/60 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Sparkles size={13} className="text-[#F47B56]" />
                  <span>Seuil de livraison gratuite (MAD)</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shipping.free_shipping_enabled}
                    onChange={(e) =>
                      setShipping((prev) => ({
                        ...prev,
                        free_shipping_enabled: e.target.checked,
                      }))
                    }
                    className="size-3.5 accent-[#3D998A]"
                  />
                  Activer
                </label>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0"
                  step="1"
                  disabled={!shipping.is_shipping_enabled || !shipping.free_shipping_enabled}
                  value={shipping.free_shipping_threshold}
                  onChange={(e) =>
                    setShipping((prev) => ({
                      ...prev,
                      free_shipping_threshold: Math.max(0, Number(e.target.value || 0)),
                    }))
                  }
                  className="w-full h-11 px-3.5 rounded-xl border border-border bg-card text-sm font-bold outline-none focus:border-[#3D998A] disabled:opacity-50"
                />
                <span className="text-xs font-bold text-muted-foreground shrink-0">MAD</span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Sous-total minimum (après code promo) pour déclencher la livraison gratuite et la barre de progression.
              </p>
            </div>
          </div>

          {/* Estimated Delivery Delay Text */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <Clock size={14} className="text-[#3D998A]" />
              <span>Délai de livraison affiché aux clients</span>
            </label>
            <input
              type="text"
              value={shipping.estimated_delivery_text}
              onChange={(e) =>
                setShipping((prev) => ({
                  ...prev,
                  estimated_delivery_text: e.target.value,
                }))
              }
              placeholder="Ex: 24h à 48h partout au Maroc"
              className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm outline-none focus:border-[#3D998A]"
            />
          </div>

          {/* Optional City-Specific Rates */}
          <div className="rounded-2xl border border-border bg-background/40 p-4 sm:p-5 space-y-4">
            <div>
              <h3 className="text-xs sm:text-sm font-bold text-foreground flex items-center gap-1.5">
                <MapPin size={14} className="text-[#F47B56]" />
                <span>Tarifs personnalisés par ville (Optionnel)</span>
              </h3>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Remplace le tarif standard lorsque le client choisit une de ces villes au checkout.
              </p>
            </div>

            {canEdit && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <MapPin
                      size={14}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
                    />
                    <input
                      type="text"
                      list="moroccan-cities-datalist"
                      value={newCity}
                      onChange={(e) => setNewCity(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleAddCityRate();
                        }
                      }}
                      placeholder="Ex: Safi, Essaouira, Laâyoune, Settat..."
                      aria-label="Nom de la ville personnalisée"
                      className="w-full h-10 pl-8 pr-3 rounded-xl border border-border bg-card text-xs font-semibold text-foreground outline-none focus:border-[#3D998A]"
                    />
                    <datalist id="moroccan-cities-datalist">
                      {CITY_AUTOCOMPLETE_SUGGESTIONS.map((city) => (
                        <option key={city} value={city} />
                      ))}
                    </datalist>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={newCityFee}
                      onChange={(e) => setNewCityFee(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleAddCityRate();
                        }
                      }}
                      placeholder="Tarif"
                      aria-label="Tarif de livraison (MAD)"
                      className="w-24 h-10 px-3 rounded-xl border border-border bg-card text-xs font-bold text-center outline-none focus:border-[#3D998A]"
                    />
                    <span className="text-xs font-bold text-muted-foreground">MAD</span>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={savingCityAction || !newCity.trim()}
                    onClick={() => void handleAddCityRate()}
                    className="h-10 px-3.5 rounded-xl text-xs font-bold cursor-pointer border-[#3D998A]/35 hover:border-[#3D998A] hover:text-[#3D998A]"
                  >
                    {savingCityAction ? (
                      <LoaderCircle size={14} className="animate-spin mr-1" />
                    ) : (
                      <Plus size={14} className="mr-1" />
                    )}
                    Ajouter ville
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Saisissez librement <strong>n&apos;importe quelle ville</strong> ou choisissez une suggestion : elle sera ajoutée immédiatement au sélecteur de livraison du checkout.
                </p>
              </div>
            )}

            {shipping.city_rates.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {shipping.city_rates.map((rate) => (
                  <div
                    key={rate.city}
                    className="inline-flex items-center gap-2 rounded-xl border border-[#3D998A]/30 bg-card px-3 py-1.5 text-xs font-bold"
                  >
                    <span>{rate.city} :</span>
                    <span className="text-[#F47B56]">
                      {rate.fee <= 0 ? "Gratuit" : `${rate.fee} MAD`}
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        disabled={savingCityAction}
                        onClick={() => void handleRemoveCityRate(rate.city)}
                        aria-label={`Supprimer tarif ${rate.city}`}
                        className="text-rose-500 hover:text-rose-700 cursor-pointer disabled:opacity-40"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground italic">
                Aucun tarif spécifique par ville — le tarif standard ({shipping.standard_shipping_fee} MAD) s&apos;applique à toutes les villes.
              </p>
            )}
          </div>

          {/* Actions Bar */}
          {canEdit && (
            <div className="pt-4 border-t border-border flex flex-wrap items-center justify-between gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  requestReset({
                    message:
                      "Voulez-vous vraiment réinitialiser les tarifs de livraison par défaut ? Vos réglages actuels seront remplacés.",
                    successMessage: "Paramètres réinitialisés par défaut",
                    onConfirm: async () => {
                      setShipping(DEFAULT_SHIPPING_SETTINGS);
                      const res = await saveSiteSettings({
                        shipping_settings: DEFAULT_SHIPPING_SETTINGS,
                      });
                      if (!res.success) {
                        throw new Error(
                          res.error || "Erreur lors de la réinitialisation de la livraison."
                        );
                      }
                      if (res.data?.shipping_settings) {
                        setShipping(res.data.shipping_settings);
                      }
                    },
                  })
                }
                className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <RotateCcw size={14} className="mr-1.5" />
                Réinitialiser par défaut
              </Button>

              <Button
                type="submit"
                disabled={saving}
                className="bg-brand-orange text-white hover:bg-brand-orange/90 font-bold px-6 rounded-xl cursor-pointer"
              >
                {saving ? (
                  <>
                    <LoaderCircle size={15} className="animate-spin mr-2" />
                    Enregistrement...
                  </>
                ) : (
                  <>
                    <Save size={15} className="mr-2" />
                    Enregistrer la livraison
                  </>
                )}
              </Button>
            </div>
          )}
        </fieldset>
      </form>
    </div>
  );
}
