"use client";

import { useRef, useState } from "react";
import { Plug, X } from "lucide-react";
import { Action, Outbound } from "./market-fields";
import type { Market, MarketScope } from "./market-model";
import { marketEndpoint, marketRequest } from "./use-market-workspace";

export function ExtensionSettings({ scope }: { scope: MarketScope }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [key, setKey] = useState("");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);

  async function open() {
    dialog.current?.showModal();
    setStatus("");
    setLoading(true);
    try {
      const credential = await marketRequest<{ key: string }>(marketEndpoint.replace(/market-data$/, "extension-key"), "POST");
      if (dialog.current?.open) setKey(credential.key);
    } catch (error) {
      setStatus((error as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(key);
      setStatus("Clé copiée.");
    } catch {
      setStatus("Sélectionnez la clé affichée et copiez-la manuellement.");
    }
  }

  return <>
    <Action onClick={() => void open()} disabled={loading}><Plug size={16} aria-hidden /> Connecter l’Extension Chrome</Action>
    <dialog ref={dialog} className="market-dialog" aria-labelledby="extension-title" onClose={() => { setKey(""); setStatus(""); }}>
      <div className="market-flow">
        <div className="market-heading">
          <h2 id="extension-title">Connecter l’Extension Chrome</h2>
          <Action aria-label="Fermer" onClick={() => dialog.current?.close()}><X size={17} /></Action>
        </div>
        <label className="market-field"><span>URL de l’API</span>
          <input readOnly value="https://www.teflook.com/api/admin/hunter/extension-import" />
        </label>
        <ol>
          <li>Ouvrez <code>chrome://extensions</code> et activez le Mode développeur.</li>
          <li>Cliquez sur Charger l’extension non empaquetée et sélectionnez <code>D:\teflook-spy-extension</code>.</li>
          <li>Ouvrez l’extension, collez la clé et sélectionnez {scope.track} · {scope.country} · {scope.topic === "teflook" ? "TefLook" : "Mix E-commerce"}.</li>
        </ol>
        <label className="market-field"><span>Clé Extension</span>
          <input readOnly value={key} placeholder={loading ? "Chargement…" : "Clé indisponible"} />
        </label>
        <Action disabled={!key || loading} onClick={() => void copy()}>Copier la clé Extension</Action>
        <p className="market-muted" role="status">{status}</p>
      </div>
    </dialog>
  </>;
}

export function ExtensionCompetitors({ competitors }: { competitors: NonNullable<Market["competitors"]> }) {
  return <section className="market-panel market-flow">
    <h2>Produits concurrents</h2>
    {!competitors.length && <p className="market-muted">Les produits capturés avec l’extension apparaîtront ici.</p>}
    {competitors.map((item) => <article className="market-record market-flow" key={item.websiteUrl}>
      <div className="market-heading">
        <div><h3>{item.productName}</h3><p>{[item.competitor, item.pricing, item.keyword].filter(Boolean).join(" · ")}</p></div>
        <Outbound href={item.websiteUrl}>Page produit</Outbound>
      </div>
      {item.images.length > 0 && <div className="market-actions">
        {item.images.map((url, index) => <Outbound key={url} href={url}>Image {index + 1}</Outbound>)}
      </div>}
      {item.reviews && <details><summary>Avis clients · USP</summary><div style={{ whiteSpace: "pre-wrap" }}>{item.reviews}</div></details>}
    </article>)}
  </section>;
}
