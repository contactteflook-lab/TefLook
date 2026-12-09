"use client";

import { useEffect, useState } from "react";
import { FileJson, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AI_BRIDGE_SCOPES, type AiBridgePermissions, type AiBridgeScope } from "@/lib/ai-bridge";

const API_PATH = "/api/admin/ai-access";
const SCOPE_DETAILS: Record<AiBridgeScope, { label: string; description: string }> = {
  orders_cod: {
    label: "Commandes COD",
    description: "Volume, confirmation, livraison et panier moyen sur 7 et 30 jours.",
  },
  products_margins: {
    label: "Produits et marges",
    description: "Top 10 des produits livrés sur 30 jours, avec ventes, marge brute et stock actuel.",
  },
  traffic_analytics: {
    label: "Analyse du trafic",
    description: "Sessions, pages vues et ouvertures du checkout sur 7 et 30 jours.",
  },
};

async function requestBridge<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...options, cache: "no-store" });
  if (!response.ok) throw new Error(`AI Access request failed (${response.status})`);
  return response.json();
}

export default function AiAccessPage() {
  const [permissions, setPermissions] = useState<AiBridgePermissions | null>(null);
  const [pending, setPending] = useState<"load" | "save" | "preview" | null>("load");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState<string | null>(null);

  async function loadPermissions(signal?: AbortSignal) {
    setPending("load");
    setError("");
    try {
      const saved = await requestBridge<AiBridgePermissions>(API_PATH, { signal });
      if (!signal?.aborted) setPermissions(saved);
    } catch {
      if (!signal?.aborted) setError("Impossible de charger les autorisations.");
    } finally {
      if (!signal?.aborted) setPending(null);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadPermissions(controller.signal);
    return () => controller.abort();
  }, []);

  async function changePermission(key: AiBridgeScope, enabled: boolean) {
    setPending("save");
    setError("");
    setNotice("");
    setPreview(null);
    try {
      await requestBridge(API_PATH, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, enabled }),
      });
      setPermissions((current) => current && { ...current, [key]: enabled });
      setNotice("Autorisation enregistrée.");
    } catch {
      // A failed response can follow a committed write. Reload the source of truth.
      setPermissions(null);
      await loadPermissions();
      setError("Impossible de confirmer l’enregistrement. Vérifiez l’état de l’autorisation.");
    } finally {
      setPending(null);
    }
  }

  async function showPreview() {
    setPending("preview");
    setError("");
    setNotice("");
    setPreview(null);
    try {
      const snapshot = await requestBridge<Record<string, unknown>>(`${API_PATH}?preview=1`);
      setPreview(JSON.stringify(snapshot, null, 2));
    } catch {
      setError("Impossible de charger l’aperçu JSON.");
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="max-w-4xl space-y-6">
      <header className="flex items-start gap-4">
        <div className="rounded-2xl bg-[#2B7A6E]/10 p-3 text-[#2B7A6E]">
          <ShieldCheck size={24} aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Accès IA</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Choisissez les indicateurs agrégés qu’AI Experts Hub peut consulter en lecture seule.
          </p>
        </div>
      </header>

      <section aria-labelledby="bridge-permissions" className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="border-b border-border px-5 py-4">
          <h2 id="bridge-permissions" className="font-semibold text-foreground">Autorisations de partage</h2>
          <p className="mt-1 text-sm text-muted-foreground">Chaque modification est enregistrée immédiatement.</p>
        </div>
        {permissions ? (
          <ul className="divide-y divide-border">
            {AI_BRIDGE_SCOPES.map((key) => (
              <li key={key} className="flex items-center justify-between gap-4 px-5 py-4">
                <div>
                  <label htmlFor={key} className="text-sm font-semibold text-foreground">
                    {SCOPE_DETAILS[key].label}
                  </label>
                  <p id={`${key}-description`} className="mt-1 text-sm text-muted-foreground">
                    {SCOPE_DETAILS[key].description}
                  </p>
                </div>
                <div className="relative h-6 w-11 shrink-0">
                  <input
                    id={key}
                    type="checkbox"
                    role="switch"
                    aria-describedby={`${key}-description`}
                    className="peer sr-only"
                    checked={permissions[key]}
                    disabled={pending !== null}
                    onChange={(event) => void changePermission(key, event.target.checked)}
                  />
                  <label
                    htmlFor={key}
                    className="block size-full cursor-pointer rounded-full bg-slate-500 transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-5 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-[#2B7A6E] peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-[#2B7A6E] peer-focus-visible:ring-offset-2 peer-disabled:cursor-wait peer-disabled:opacity-60 motion-reduce:transition-none motion-reduce:after:transition-none"
                  />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="px-5 py-4">
            {pending === "load" ? (
              <p role="status" className="text-sm text-muted-foreground">Chargement des autorisations…</p>
            ) : (
              <Button variant="outline" onClick={() => void loadPermissions()}>Réessayer</Button>
            )}
          </div>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" disabled={!permissions || pending !== null} onClick={() => void showPreview()}>
          <FileJson size={16} aria-hidden="true" />
          Preview Snapshot JSON
        </Button>
        <p role="status" className="text-sm text-muted-foreground">
          {pending === "save" ? "Enregistrement…" : pending === "preview" ? "Chargement de l’aperçu…" : notice}
        </p>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {preview !== null && (
        <pre tabIndex={0} aria-label="Aperçu du snapshot JSON" className="max-h-96 overflow-auto rounded-2xl bg-slate-950 p-5 text-xs leading-relaxed text-slate-100">
          {preview}
        </pre>
      )}
    </div>
  );
}
