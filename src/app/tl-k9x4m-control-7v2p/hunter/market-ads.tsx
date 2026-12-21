"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, ClipboardPaste, Link2, Plus, X } from "lucide-react";
import { adDays, adDetailUrl, adFormats, adObjectives, adSearchUrl, imageUrl, likeRanges, likesRange, webUrl,
  type AdPlatform, type AdVerification, type FacebookAd, type LinkStatus, type TikTokAd } from "./market-ad-model";
import { parseFacebookPaste, parseTikTokPaste } from "./market-ad-paste";
import { adScopeLabels, type AdScopeChoice, type AdTargetScope } from "./market-ad-targets";
import { Action, Editor, Outbound, StepHeading, useMarketPage, type UpdateMarket } from "./market-fields";
import { MarketTable, noMarketMatches, useMarketSearch, type MarketColumn } from "./market-grid";
import { filterRows, keyOf, upsertKeyword, type Market, type MarketScope } from "./market-model";
import { marketEndpoint, marketRequest } from "./use-market-workspace";

const titles = { tiktok: "TikTok Top Ads", facebook: "Facebook Library" };
const pasteLabels = { tiktok: "Coller depuis TikTok Top Ads", facebook: "Coller depuis Meta Ads Library" };
const dayLabels = { "7": "Last 7 days", "30": "Last 30 days", "180": "Last 180 days" };
const fallbackLabels = { "7": "Priorité 1", "30": "Premier repli", "180": "Second repli" };
type FormatFilter = "All" | typeof adFormats[number];
type Days = typeof adDays[number];
type UpdateAd<T> = (change: (ad: T) => T) => void;
type PasteTarget = { keyword: string; days: Days };
type AdSearchRow = { keyword: string; ad?: TikTokAd | FacebookAd };
type AdRowContext = { keyword: string; country: string };

const tiktokColumns: MarketColumn<AdSearchRow>[] = [
  { label: "Ad Format", value: ({ ad }) => ad && "brandName" in ad ? ad.format ?? "Format non renseigné" : undefined },
  { label: "Objective", value: ({ ad }) => ad && "brandName" in ad ? ad.objective : undefined },
  { label: "Days", value: ({ ad }) => ad && "brandName" in ad && ad.days ? dayLabels[ad.days] : undefined },
  { label: "Likes", value: ({ ad }) => ad && "brandName" in ad ? ad.likes : undefined },
  { label: "Likes · Nombre exact", value: ({ ad }) => ad && "brandName" in ad ? ad.exactLikes : undefined },
  { label: "Brand Name", value: ({ ad }) => ad && "brandName" in ad ? ad.brandName : undefined },
  { label: "Store Name", value: ({ ad }) => ad?.storeName },
  { label: "Product Name", value: ({ ad }) => ad?.productName },
  { label: "Link AD", value: ({ ad }) => ad?.adLink },
];

const facebookColumns: MarketColumn<AdSearchRow>[] = [
  { label: "Store Name", value: ({ ad }) => ad?.storeName },
  { label: "Product page Link", value: ({ ad }) => ad && "productLink" in ad ? ad.productLink : undefined },
  { label: "Product Name", value: ({ ad }) => ad?.productName },
  { label: "Product Imgbb · 1 à 3 URL", value: ({ ad }) => ad && "productLink" in ad ? ad.images : undefined },
  { label: "Link AD", value: ({ ad }) => ad?.adLink },
  { label: "Visuel de l’annonce", value: ({ ad }) => ad && "productLink" in ad ? ad.thumbnail : undefined },
  { label: "Duplications", value: ({ ad }) => ad && "productLink" in ad ? ad.duplicationCount : undefined },
];

function Dialog({ title, children, onClose, onArrow, wide = false }: {
  title: string; children: ReactNode; onClose: () => void; onArrow?: (direction: number) => void; wide?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return <dialog ref={dialog} aria-label={title} className={`market-dialog${wide ? " market-lightbox" : ""}`}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onKeyDown={(event) => {
      if (onArrow && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        event.preventDefault();
        onArrow(event.key === "ArrowLeft" ? -1 : 1);
      }
    }}
    onClick={(event) => {
      if (event.target !== event.currentTarget) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
    }}>
    <div className="market-flow">
      <div className="market-heading">
        <h2>{title}</h2>
        <Action onClick={onClose}><X size={17} aria-hidden /> Fermer</Action>
      </div>
      {children}
    </div>
  </dialog>;
}

function SmartPaste({ platform, keyword, onClose, onApply }: {
  platform: AdPlatform; keyword: string; onClose: () => void; onApply: (text: string) => void;
}) {
  const [value, setValue] = useState("");
  const parsed = platform === "tiktok" ? parseTikTokPaste(value) : parseFacebookPaste(value);
  const recognized = Object.entries(parsed);
  const fieldLabels: Record<string, string> = {
    brandName: "Brand Name", storeName: "Store Name", productName: "Product Name", adLink: "Link AD",
    productLink: "Product page Link", images: "Product Imgbb", format: "Ad Format", days: "Days",
    objective: "Objective", likes: "Likes", exactLikes: "Nombre exact",
  };
  return <Dialog title={pasteLabels[platform]} onClose={onClose}>
    <p>{keyword}</p>
    <Editor label="Texte copié" value={value} onChange={setValue}
      placeholder={platform === "tiktok" ? "Brand Name: …\nObjective: Product Sales\nLink AD: https://ads.tiktok.com/…"
        : "Store Name: …\nLibrary ID: …\nProduct page Link: https://…"} />
    {value.trim() && <div aria-live="polite">
      {recognized.length ? <ul className="market-list">{recognized.map(([key, field]) =>
        <li key={key}><strong>{fieldLabels[key]}</strong> · {key === "days" ? dayLabels[field as Days]
          : Array.isArray(field) ? field.join(" · ") : field}</li>)}</ul>
        : <p className="market-muted">Aucun champ reconnu. Collez un lien d’annonce ou du texte avec ses intitulés.</p>}
    </div>}
    <Action className="market-action-primary" disabled={!recognized.length} onClick={() => onApply(value)}>
      <Plus size={16} aria-hidden /> Ajouter la pub
    </Action>
  </Dialog>;
}

/* eslint-disable @next/next/no-img-element -- External product images load directly in the browser. */
function ProductImages({ images, product }: { images: string[]; product: string }) {
  const [active, show] = useState<number>();
  const index = active === undefined ? undefined : Math.min(active, images.length - 1);
  const alt = (i: number) => `${product || "Image produit"} · ${i + 1}/${images.length}`;
  function move(direction: number) {
    if (index !== undefined) show((index + images.length + direction) % images.length);
  }
  if (!images.length) return null;
  return <>
    <div className="market-actions" role="group" aria-label="Images produit">
      {images.map((image, i) => <Action key={image} className="market-ad-thumbnail" aria-label={`Agrandir · ${alt(i)}`} onClick={() => show(i)}>
        <img src={image} alt={alt(i)} loading="lazy" referrerPolicy="no-referrer" />
      </Action>)}
    </div>
    {index !== undefined && <Dialog wide title="Image produit · Plein écran" onClose={() => show(undefined)} onArrow={move}>
      <img className="market-ad-full-image" src={images[index]} alt={alt(index)} referrerPolicy="no-referrer" />
      <div className="market-actions market-image-controls">
        <Action disabled={images.length < 2} onClick={() => move(-1)}><ChevronLeft size={16} aria-hidden /> Précédente</Action>
        <span role="status">{index + 1} / {images.length}</span>
        <Action disabled={images.length < 2} onClick={() => move(1)}>Suivante <ChevronRight size={16} aria-hidden /></Action>
      </div>
    </Dialog>}
  </>;
}
/* eslint-enable @next/next/no-img-element */

function ImageLinks({ images, onChange }: { images: string[]; onChange: (images: string[]) => void }) {
  const [draft, setDraft] = useState<string>();
  const lines = [...new Set((draft ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean))];
  const valid = lines.length <= 3 && lines.every((line) => imageUrl(line));
  return <label className="market-field">
    <span>Product Imgbb · 1 à 3 URL</span>
    <textarea rows={3} maxLength={3 * 4097} placeholder="https://… (une image par ligne)"
      value={draft ?? images.join("\n")} aria-invalid={!valid}
      onChange={(event) => setDraft(event.target.value)} onBlur={() => {
        if (draft === undefined || !valid) return;
        setDraft(undefined);
        if (lines.join("\n") !== images.join("\n")) onChange(lines);
      }} />
    {!valid && <span className="market-muted">Saisissez jusqu’à 3 URL HTTP(S) publiques.</span>}
  </label>;
}

function LinkBadge({ label, status }: { label: string; status: LinkStatus }) {
  return <span className="market-link-status" data-status={status}>
    {label} · {status === "verified" ? "Lien accessible ✓" : status === "invalid" ? "Lien invalide" : "Accès bloqué"}
  </span>;
}

function AdLink({ discovery, href, status }: { discovery?: TikTokAd["discovery"]; href: string; status?: LinkStatus }) {
  const target = webUrl(href);
  if (discovery === "search-ready" && target) return <Outbound href={target.href}>Recherche prête</Outbound>;
  return <>
    {discovery === "verified" && target && <Outbound href={target.href}>Vérifié ✓</Outbound>}
    {status && <LinkBadge label="Link AD" status={status} />}
  </>;
}

function useAdVerification(platform: AdPlatform, adLink: string, productLink = "") {
  const [checked, setChecked] = useState<{ adLink: string; productLink: string; result: AdVerification }>();
  const [failure, setFailure] = useState("");
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function verify(apply?: (result: AdVerification) => void) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setFailure("");
    try {
      const result = await marketRequest<AdVerification>(`${marketEndpoint}/verify-ad`, "POST", { platform, adLink, productLink }, controller.signal);
      if (controller.signal.aborted) return;
      setChecked({ adLink, productLink, result });
      apply?.(result);
    } catch (error) {
      if (!controller.signal.aborted) setFailure((error as Error).message);
    } finally {
      if (!controller.signal.aborted) setPending(false);
      request.current = null;
    }
  }
  return {
    verify, pending, failure,
    adStatus: checked?.adLink === adLink ? checked.result.adStatus : undefined,
    productStatus: checked?.productLink === productLink ? checked.result.productStatus : undefined,
  };
}

function SelectField<T extends string>({ label, options, value, change, labels, optional }: {
  label: string; options: readonly T[]; value?: T; change: (value: T | undefined) => void; labels?: Record<T, string>; optional?: boolean;
}) {
  return <label className="market-field">
    <span>{label}</span>
    <select value={value ?? ""} onChange={(event) => change(options.find((option) => option === event.target.value))}>
      {optional && <option value="">—</option>}
      {options.map((option) => <option key={option} value={option}>{labels?.[option] ?? option}</option>)}
    </select>
  </label>;
}

function AdFieldCell({ canEdit, children }: { canEdit: boolean; children: ReactNode }) {
  return <td><fieldset className="market-stage market-ad-fields market-cell-field" disabled={!canEdit}>{children}</fieldset></td>;
}

function TikTokEntry({ ad, change, remove, canEdit, keyword, country }: AdRowContext & {
  ad: TikTokAd; change: UpdateAd<TikTokAd>; remove: () => void; canEdit: boolean;
}) {
  const verification = useAdVerification("tiktok", ad.adLink);
  const detail = adDetailUrl("tiktok", ad.adLink);
  const status = ad.adLink.trim() && !detail ? "invalid" : verification.adStatus;
  const patch = (fields: Partial<TikTokAd>) => change((current) => ({ ...current, ...fields }));
  return <tr>
    <th scope="row">{keyword}</th>
    <td>{country}</td>
    <td><div className="market-actions">
      <Action disabled={!canEdit || !detail || verification.pending} onClick={() => void verification.verify(({ adStatus }) =>
        change((current) => current.adLink === ad.adLink
          ? { ...current, discovery: adStatus === "verified" ? "verified" : undefined } : current))}>
        <Link2 size={16} aria-hidden /> {verification.pending ? "Vérification…" : "Vérifier Link AD"}
      </Action>
      <Action disabled={!canEdit} onClick={remove}>Supprimer la pub</Action>
      <span className="market-actions" aria-live="polite"><AdLink discovery={ad.discovery} href={ad.adLink} status={status} /></span>
    </div>
    {verification.failure && <p className="market-alert" role="alert">{verification.failure}</p>}</td>
    <AdFieldCell canEdit={canEdit}><SelectField label="Ad Format" options={adFormats} value={ad.format} change={(format) => patch({ format })} optional /></AdFieldCell>
    <AdFieldCell canEdit={canEdit}><SelectField label="Objective" options={adObjectives} value={ad.objective} change={(objective) => patch({ objective })} optional /></AdFieldCell>
    <AdFieldCell canEdit={canEdit}><SelectField label="Days" options={adDays} labels={dayLabels} value={ad.days} change={(days) => patch({ days })} optional /></AdFieldCell>
    <AdFieldCell canEdit={canEdit}><SelectField label="Likes" options={likeRanges} value={ad.likes} change={(likes) => patch({ likes })} optional /></AdFieldCell>
    <AdFieldCell canEdit={canEdit}><label className="market-field">
      <span>Likes · Nombre exact</span>
      <input inputMode="numeric" value={ad.exactLikes ?? ""} onChange={(event) => {
        const value = event.target.value;
        if (!value) patch({ exactLikes: undefined });
        else if (/^\d+$/.test(value) && Number.isSafeInteger(Number(value))) {
          patch({ exactLikes: Number(value), likes: likesRange(Number(value)) });
        }
      }} />
    </label></AdFieldCell>
    <AdFieldCell canEdit={canEdit}><Editor label="Brand Name" compact maxLength={500} value={ad.brandName} onChange={(brandName) => patch({ brandName })} /></AdFieldCell>
    <AdFieldCell canEdit={canEdit}><Editor label="Store Name" compact maxLength={500} value={ad.storeName} onChange={(storeName) => patch({ storeName })} /></AdFieldCell>
    <AdFieldCell canEdit={canEdit}><Editor label="Product Name" compact maxLength={500} value={ad.productName} onChange={(productName) => patch({ productName })} /></AdFieldCell>
    <AdFieldCell canEdit={canEdit}><Editor label="Link AD" compact maxLength={4096} value={ad.adLink} onChange={(adLink) => patch({ adLink, discovery: undefined })} /></AdFieldCell>
  </tr>;
}

function FacebookEntry({ ad, change, remove, canEdit, keyword, country }: AdRowContext & {
  ad: FacebookAd; change: UpdateAd<FacebookAd>; remove: () => void; canEdit: boolean;
}) {
  const verification = useAdVerification("facebook", ad.adLink, ad.productLink);
  const detail = adDetailUrl("facebook", ad.adLink);
  const status = ad.adLink.trim() && !detail ? "invalid" : verification.adStatus;
  const patch = (fields: Partial<FacebookAd>) => change((current) => ({ ...current, ...fields }));
  return <tr>
    <th scope="row">{keyword}</th>
    <td>{country}</td>
    <td><div className="market-actions">
      <Action disabled={!canEdit || !(ad.productLink.trim() || detail) || verification.pending}
        onClick={() => void verification.verify((result) => change((current) => {
          const discovery = current.adLink === ad.adLink && detail && result.adStatus
            ? (result.adStatus === "verified" ? "verified" : undefined) : current.discovery;
          if (current.productLink !== ad.productLink || !result.productStatus) return { ...current, discovery };
          if (result.productStatus !== "verified") return { ...current, discovery, productVerified: undefined };
          return {
            ...current, discovery, productVerified: true,
            productName: current.productName === ad.productName ? result.productName ?? current.productName : current.productName,
            storeName: current.storeName.trim() ? current.storeName : result.storeName ?? "",
            images: current.images === ad.images && result.images?.length ? result.images : current.images,
          };
        }))}>
        <Link2 size={16} aria-hidden /> {verification.pending ? "Vérification…" : "Vérifier liens & extraire images"}
      </Action>
      <Action disabled={!canEdit} onClick={remove}>Supprimer la pub</Action>
      <div className="market-actions" aria-live="polite">
        {(verification.productStatus || ad.productVerified) && <span className="market-link-status" data-status={verification.productStatus ?? "verified"}>
          {ad.productVerified && (!verification.productStatus || verification.productStatus === "verified")
            ? "Page produit vérifiée ✓" : "Page produit · Lien invalide / bloqué"}
        </span>}
        <AdLink discovery={ad.discovery} href={ad.adLink} status={status} />
      </div>
    </div>
    {verification.failure && <p className="market-alert" role="alert">{verification.failure}</p>}</td>
    <AdFieldCell canEdit={canEdit}><Editor label="Store Name" compact maxLength={500} value={ad.storeName} onChange={(storeName) => patch({ storeName })} /></AdFieldCell>
    <AdFieldCell canEdit={canEdit}><Editor label="Product page Link" compact maxLength={4096} value={ad.productLink} onChange={(productLink) => patch({ productLink, productVerified: undefined })} /></AdFieldCell>
    <AdFieldCell canEdit={canEdit}><Editor label="Product Name" compact maxLength={500} value={ad.productName} onChange={(productName) => patch({ productName })} /></AdFieldCell>
    <td><div className="market-flow">
      <fieldset className="market-stage market-ad-fields market-cell-field" disabled={!canEdit}>
        <ImageLinks images={ad.images} onChange={(images) => patch({ images })} />
      </fieldset>
      <ProductImages images={ad.images} product={ad.productName} />
    </div></td>
    <AdFieldCell canEdit={canEdit}><Editor label="Link AD" compact maxLength={4096} value={ad.adLink} onChange={(adLink) => patch({ adLink, discovery: undefined })} /></AdFieldCell>
    <td>{ad.thumbnail && <Outbound href={ad.thumbnail}>Visuel de l’annonce</Outbound>}</td>
    <td>{ad.duplicationCount !== undefined && <p className="market-muted">{ad.duplicationCount} annonces utilisent ce visuel ou ce texte</p>}</td>
  </tr>;
}

function KeywordAds({ platform, keyword, country, canEdit, onPaste, onAdd, children, columns }: AdRowContext & {
  platform: AdPlatform; canEdit: boolean; children: ReactNode; columns: number;
  onPaste: (days: Days) => void; onAdd: (days: Days) => void;
}) {
  const [days, setDays] = useState<Days>("7");
  const [clipboard, setClipboard] = useState("");
  async function copyKeyword() {
    try {
      await navigator.clipboard.writeText(keyword);
      setClipboard("Mot-clé copié. Collez-le dans la recherche TikTok.");
    } catch {
      setClipboard("Copiez le mot-clé affiché pour le rechercher dans TikTok.");
    }
  }
  return <tbody>
    <tr className="market-grid-group">
      <th scope="rowgroup">{keyword}</th>
      <td>{country}</td>
      <td colSpan={columns - 2}><div className="market-flow">
        <Outbound href={adSearchUrl(platform, keyword, country, days)} onClick={platform === "tiktok" ? () => void copyKeyword() : undefined}>
          {platform === "tiktok" ? "Ouvrir TikTok Top Ads" : "Ouvrir Meta Ads Library"}
        </Outbound>
        {platform === "tiktok" && <div className="market-actions" role="group" aria-label="Période de recherche TikTok">
          {adDays.map((period) => <Action key={period} aria-pressed={days === period} onClick={() => setDays(period)}>
            Last {period}d
          </Action>)}
          <span className="market-muted">{fallbackLabels[days]}</span>
          <Action onClick={() => void copyKeyword()}><ClipboardPaste size={15} aria-hidden /> Copier le mot-clé</Action>
          {clipboard && <span className="market-muted" role="status">{clipboard}</span>}
        </div>}
        <div className="market-actions">
          <Action disabled={!canEdit} onClick={() => onPaste(days)}><ClipboardPaste size={16} aria-hidden /> {pasteLabels[platform]}</Action>
          <Action disabled={!canEdit} onClick={() => onAdd(days)}><Plus size={16} aria-hidden /> Ajouter une pub</Action>
        </div>
      </div></td>
    </tr>
    {children}
  </tbody>;
}

function changeAds<T>(rows: { keyword: string; ads: T[] }[] | undefined, keyword: string, change: (ads: T[]) => T[]) {
  const existing = rows?.find((row) => keyOf(row.keyword) === keyOf(keyword));
  const ads = change(existing?.ads ?? []);
  if (existing?.ads === ads) return rows;
  return ads.length ? upsertKeyword(rows ?? [], { keyword, ads }) : rows?.filter((row) => row !== existing);
}

function verifiedProductAd(ad: FacebookAd) {
  if (ad.source === "extension") return ad.discovery === "verified";
  return ad.discovery === "verified" && ad.productVerified && ad.storeName.trim() && ad.productName.trim() && ad.images.length > 0;
}

export function MarketAdsStep({ market, scope, update, platform, canEdit, autoFill, autoFillDisabled }: {
  market: Market; scope: MarketScope; update: UpdateMarket; platform: AdPlatform; canEdit: boolean;
  autoFill: (scope: AdTargetScope) => void; autoFillDisabled: boolean;
}) {
  const [adScope, setAdScope] = useState<AdScopeChoice>("top");
  const [filter, setFilter] = useState<FormatFilter>("All");
  const [foundOnly, setFoundOnly] = useState(false);
  const [pasting, setPasting] = useState<PasteTarget>();
  const { trends, monthly, cities } = market;
  const imported = platform === "tiktok" ? market.tiktokAds : market.facebookAds;
  const rows = useMemo(() => {
    const filtered = filterRows({ trends, monthly, cities });
    const keywords = new Set(filtered.map(({ keyword }) => keyOf(keyword)));
    return [...filtered, ...(imported ?? []).filter(({ keyword }) => !keywords.has(keyOf(keyword)))
      .map(({ keyword }) => ({ keyword, cities: [], questions: [], products: [] }))];
  }, [trends, monthly, cities, imported]);
  const tiktokByKeyword = useMemo(() => new Map(market.tiktokAds?.map((row) => [keyOf(row.keyword), row.ads])), [market.tiktokAds]);
  const facebookByKeyword = useMemo(() => new Map(market.facebookAds?.map((row) => [keyOf(row.keyword), row.ads])), [market.facebookAds]);
  const formats = filter === "All" ? [...adFormats, undefined] : [filter];
  const visibleRows = !foundOnly ? rows : rows.filter(({ keyword }) => platform === "tiktok"
    ? tiktokByKeyword.get(keyOf(keyword))?.some((ad) => ad.discovery === "verified" && formats.includes(ad.format))
    : facebookByKeyword.get(keyOf(keyword))?.some(verifiedProductAd));
  const page = useMarketPage(visibleRows);
  const columns: MarketColumn<AdSearchRow>[] = [
    { label: "Keyword", value: (row) => row.keyword },
    { label: "Region", value: () => scope.country },
    { label: "Actions" },
    ...(platform === "tiktok" ? tiktokColumns : facebookColumns),
  ];
  const search = useMarketSearch(columns);

  function matchingTikTokAds(keyword: string) {
    return (tiktokByKeyword.get(keyOf(keyword)) ?? []).filter((ad) =>
      (!foundOnly || ad.discovery === "verified") && formats.includes(ad.format) && search.matches({ keyword, ad }));
  }

  function matchingFacebookAds(keyword: string) {
    return (facebookByKeyword.get(keyOf(keyword)) ?? []).filter((ad) =>
      (!foundOnly || verifiedProductAd(ad)) && search.matches({ keyword, ad }));
  }

  const searchRows = search.active ? visibleRows.filter(({ keyword }) => search.matches({ keyword }) ||
    (platform === "tiktok" ? matchingTikTokAds(keyword).length : matchingFacebookAds(keyword).length) > 0) : [];
  const searchPage = useMarketPage(searchRows, "mots-clés trouvés");
  const displayedPage = search.active ? searchPage : page;

  function updateTikTok(keyword: string, change: (ads: TikTokAd[]) => TikTokAd[]) {
    update((current) => {
      const tiktokAds = changeAds(current.tiktokAds, keyword, change);
      return tiktokAds === current.tiktokAds ? current : { ...current, tiktokAds };
    });
  }
  function updateFacebook(keyword: string, change: (ads: FacebookAd[]) => FacebookAd[]) {
    update((current) => {
      const facebookAds = changeAds(current.facebookAds, keyword, change);
      return facebookAds === current.facebookAds ? current : { ...current, facebookAds };
    });
  }
  function add(keyword: string, days: Days, text = "") {
    const base = { id: crypto.randomUUID(), storeName: "", productName: "", adLink: "" };
    if (platform === "tiktok") {
      const format = filter === "All" ? "Spark Ads" : filter;
      const ad: TikTokAd = { ...base, days, brandName: "", format, ...parseTikTokPaste(text) };
      if (filter !== "All" && ad.format && filter !== ad.format) setFilter(ad.format);
      updateTikTok(keyword, (ads) => [...ads, ad]);
    } else {
      const ad: FacebookAd = { ...base, productLink: "", images: [], ...parseFacebookPaste(text) };
      updateFacebook(keyword, (ads) => [...ads, ad]);
    }
  }

  return <section className="market-panel">
    <StepHeading title={`${titles[platform]} · ${scope.track}`}
      autoFill={() => autoFill(adScope === "page" ? { mode: "page", keywords: page.rows.map(({ keyword }) => keyword) } : { mode: adScope })}
      autoFillDisabled={autoFillDisabled || !(adScope === "page" ? page.rows.length : rows.length)}>
      {platform === "tiktok" && <div className="market-actions" role="group" aria-label="Filtrer par Ad Format">
        {(["All", ...adFormats] as const).map((format) => <Action key={format} aria-pressed={filter === format} onClick={() => {
          setFilter(format);
          page.reset();
          searchPage.reset();
        }}>
          {format}
        </Action>)}
      </div>}
      <Action aria-pressed={foundOnly} onClick={() => {
        setFoundOnly(!foundOnly);
        page.reset();
        searchPage.reset();
      }}>Avec pubs trouvées uniquement</Action>
      <label className="market-field">
        <select aria-label="Mots-clés à rechercher" value={adScope} disabled={autoFillDisabled}
          onChange={(event) => setAdScope(event.target.value as AdScopeChoice)}>
          {Object.entries(adScopeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
    </StepHeading>
    {search.controls(searchPage.reset)}
    {search.active && adScope === "page" && <>
      <p className="market-muted">Périmètre de l’auto-remplissage · {page.rows.length} mot(s)-clé(s) de la page avant recherche</p>
      {page.controls}
    </>}
    <MarketTable title={titles[platform]} columns={columns} empty={
      !rows.length ? `Les mots-clés de FILTRE ${scope.track === "24h" ? "24H" : "7j"} apparaîtront ici.` :
        !visibleRows.length ? "Aucune annonce vérifiée avec ces filtres." :
          search.active && !searchRows.length ? noMarketMatches : undefined
    }>
      {displayedPage.rows.map(({ keyword }) => {
        const key = keyOf(keyword);
        const tiktokAds = platform === "tiktok" ? matchingTikTokAds(keyword) : [];
        return <KeywordAds key={key} platform={platform} keyword={keyword} country={scope.country} canEdit={canEdit} columns={columns.length}
          onPaste={(days) => setPasting({ keyword, days })} onAdd={(days) => add(keyword, days)}>
          {platform === "tiktok" ? formats.map((format) => {
            const ads = tiktokAds.filter((ad) => ad.format === format);
            if (!ads.length && (!format || search.active)) return null;
            const label = format ?? "Format non renseigné";
            return <Fragment key={label}>
              <tr><td colSpan={columns.length}><strong>{label} · {ads.length}</strong></td></tr>
              {ads.map((ad) => <TikTokEntry key={ad.id} ad={ad} canEdit={canEdit} keyword={keyword} country={scope.country}
                change={(change) => updateTikTok(keyword, (current) => current.map((item) => item.id === ad.id ? change(item) : item))}
                remove={() => updateTikTok(keyword, (current) => current.filter((item) => item.id !== ad.id))} />)}
            </Fragment>;
          }) : matchingFacebookAds(keyword).map((ad) => <FacebookEntry key={ad.id} ad={ad} canEdit={canEdit} keyword={keyword} country={scope.country}
            change={(change) => updateFacebook(keyword, (current) => {
              const next = current.map((item) => item.id === ad.id ? change(item) : item);
              return next.some((item, index) => item !== current[index]) ? next : current;
            })}
            remove={() => updateFacebook(keyword, (current) => current.filter((item) => item.id !== ad.id))} />)}
        </KeywordAds>;
      })}
    </MarketTable>
    {displayedPage.controls}
    {pasting && canEdit && <SmartPaste platform={platform} keyword={pasting.keyword} onClose={() => setPasting(undefined)} onApply={(value) => {
      add(pasting.keyword, pasting.days, value);
      setPasting(undefined);
    }} />}
  </section>;
}
