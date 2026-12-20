"use client";

import { useEffect, useState, type FormEvent } from "react";
import { securityLimits, type BlockType, type SecurityBlock, type SecuritySettings } from "@/lib/security-settings";

const endpoint = "/api/admin/security";
const fields = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm";
const panel = "space-y-4 rounded-xl border border-border bg-card p-4 md:p-5";
const button = "min-h-10 rounded-lg border border-border px-3 py-2 text-sm font-semibold hover:bg-muted disabled:opacity-50";
const primaryButton = "min-h-10 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-primary-foreground disabled:opacity-50";
const blockLabels: Record<BlockType, string> = { phone: "Téléphone", ip: "IP", device: "Appareil" };

async function securityRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Une erreur est survenue.");
  return body;
}

export default function AdminSecurityPage() {
  const [settings, setSettings] = useState<SecuritySettings | null>(null);
  const [blocks, setBlocks] = useState<SecurityBlock[]>([]);
  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingBlock, setSavingBlock] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    securityRequest<{ settings: SecuritySettings; blocks: SecurityBlock[]; hasNext: boolean }>(
      `${endpoint}?page=${page}`, { signal: controller.signal },
    ).then((data) => {
      if (controller.signal.aborted) return;
      setSettings((current) => current ?? data.settings);
      setBlocks(data.blocks);
      setHasNext(data.hasNext);
    }).catch((cause: Error) => {
      if (!controller.signal.aborted) setError(cause.message);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [page, reload]);

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const data = {
      country_restriction_enabled: form.has("country_restriction_enabled"),
      country_restriction_mode: form.get("country_restriction_mode"),
      allowed_countries: String(form.get("allowed_countries")).split(/[\s,]+/).filter(Boolean),
      ...Object.fromEntries(securityLimits.map(({ key }) => [key, Number(form.get(key))])),
      block_fake_ma_phones: form.has("block_fake_ma_phones"),
    };
    setSavingSettings(true);
    setNotice("");
    setError("");
    try {
      await securityRequest(endpoint, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
      });
      setNotice("Paramètres enregistrés.");
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSavingSettings(false);
    }
  }

  async function updateBlock(init: RequestInit, success: string, nextPage: number, id?: string) {
    setSavingBlock(true);
    setNotice("");
    setError("");
    try {
      await securityRequest(id ? `${endpoint}?id=${encodeURIComponent(id)}` : endpoint, init);
      setNotice(success);
      setPage(nextPage);
      setReload((current) => current + 1);
      return true;
    } catch (cause) {
      setError((cause as Error).message);
      return false;
    } finally {
      setSavingBlock(false);
    }
  }

  async function addBlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    const added = await updateBlock({
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
    }, "Entrée bloquée.", 0);
    if (added) form.reset();
  }

  return (
    <div className="space-y-4 md:space-y-5 lg:space-y-6">
      <h1 className="border-b border-border pb-4 font-display text-2xl font-black text-foreground sm:text-3xl">
        Sécurité & Anti-fraude
      </h1>
      {notice && <p role="status" className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">{notice}</p>}
      {error && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>}
      {!settings && (
        loading ? <p role="status" className="text-sm text-muted-foreground">Chargement…</p>
          : <button type="button" className={button} onClick={() => { setError(""); setReload(reload + 1); }}>Réessayer</button>
      )}
      {settings && (
        <div className="admin-settings-cards grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <form className={panel} onSubmit={saveSettings}>
            <h2 className="font-display text-lg font-bold">Restriction par pays</h2>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" name="country_restriction_enabled" defaultChecked={settings.country_restriction_enabled} />
              Activer la restriction par pays
            </label>
            <label className="block space-y-1 text-sm font-medium">
              <span>Appliquer à</span>
              <select name="country_restriction_mode" className={fields} defaultValue={settings.country_restriction_mode}>
                <option value="checkout_only">Checkout uniquement</option>
                <option value="full_site">Site complet</option>
              </select>
            </label>
            <label className="block space-y-1 text-sm font-medium">
              <span>Codes pays autorisés</span>
              <input name="allowed_countries" className={fields} defaultValue={settings.allowed_countries.join(", ")} placeholder="MA, FR" maxLength={1250} required />
            </label>
            <h2 className="border-t border-border pt-4 font-display text-lg font-bold">Limites de commande</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {securityLimits.map(({ key, label, min, max }) => (
                <label key={key} className="block space-y-1 text-sm font-medium">
                  <span>{label}</span>
                  <input type="number" name={key} className={fields} defaultValue={settings[key]} min={min} max={max} required />
                </label>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Un délai de 0 min désactive le contrôle des doublons.</p>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" name="block_fake_ma_phones" defaultChecked={settings.block_fake_ma_phones} />
              Exiger un numéro mobile marocain valide
            </label>
            <button type="submit" className={primaryButton} disabled={savingSettings}>
              {savingSettings ? "Enregistrement…" : "Enregistrer"}
            </button>
          </form>

          <section className={panel}>
            <h2 className="font-display text-lg font-bold">Liste de blocage</h2>
            <form onSubmit={addBlock} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-[auto_1fr]">
                <label className="block space-y-1 text-sm font-medium">
                  <span>Type</span>
                  <select name="type" className={fields}>
                    {Object.entries(blockLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label className="block space-y-1 text-sm font-medium">
                  <span>Téléphone, IP ou identifiant d’appareil</span>
                  <input name="value" className={fields} maxLength={80} required />
                </label>
              </div>
              <label className="block space-y-1 text-sm font-medium">
                <span>Motif (facultatif)</span>
                <input name="reason" className={fields} maxLength={250} />
              </label>
              <button className={primaryButton} type="submit" disabled={savingBlock || loading}>Ajouter au blocage</button>
            </form>
            {loading && <p role="status" className="text-sm text-muted-foreground">Chargement de la liste…</p>}
            {!loading && blocks.length === 0 && <p className="text-sm text-muted-foreground">Aucune entrée bloquée.</p>}
            {!loading && blocks.length > 0 && (
              <ul className="divide-y divide-border border-t border-border">
                {blocks.map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0 text-sm">
                      <p className="font-semibold">{blockLabels[entry.type]}</p>
                      <p className="break-all">{entry.value}</p>
                      {entry.reason && <p className="break-words text-xs text-muted-foreground">{entry.reason}</p>}
                    </div>
                    <button
                      type="button" className={button} disabled={savingBlock}
                      aria-label={`Débloquer ${entry.value}`}
                      onClick={() => void updateBlock({ method: "DELETE" }, "Entrée débloquée.",
                        blocks.length === 1 && page > 0 ? page - 1 : page, entry.id)}
                    >
                      Débloquer
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {(page > 0 || hasNext) && (
              <div className="flex gap-2">
                <button type="button" className={button} disabled={page === 0 || loading || savingBlock} onClick={() => setPage(page - 1)}>Précédent</button>
                <button type="button" className={button} disabled={!hasNext || loading || savingBlock} onClick={() => setPage(page + 1)}>Suivant</button>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
