"use client";

import { useState } from "react";
import { MapPin, Plus, RotateCcw } from "lucide-react";
import { Action, Editor, Outbound, ReadList, StepHeading, useMarketPage, type AutoFillProps, type UpdateMarket } from "./market-fields";
import {
  cityRows, citySources, extractedTerms, filterRows, finalCityTerms, keyOf, trackDate,
  trendsLink, upsertKeyword, validGeo, type City, type CityResearch, type CitySource, type Market, type MarketScope,
} from "./market-model";

type Props = { market: Market; scope: MarketScope; update: UpdateMarket } & AutoFillProps;
const cityTabs: Record<CitySource, string> = {
  trends: "Cities - TRENDS", monthly: "Cities - Keyword 1m", final: "Cities - FINALY Keyword 1m",
};

function CityEditor({ city, scope, patch }: { city: City; scope: MarketScope; patch: (data: Partial<City>) => void }) {
  const scoped = validGeo(scope.country, city.geo);
  const related = new Map(city.related.map((item) => [keyOf(item.keyword), item.value]));
  return <div className="market-city">
    <h4><MapPin size={15} aria-hidden /> {city.name.trim() || "Nouvelle ville"}</h4>
    <div className="market-two">
      <Editor compact label="Ville" value={city.name} maxLength={150} onChange={(name) => patch({ name })} />
      <Editor compact label="Code géographique Google Trends" value={city.geo} maxLength={30}
        onChange={(geo) => patch({ geo: geo.toUpperCase() })} placeholder={`${scope.country}-…`} />
    </div>
    {city.geo && !scoped && <p className="market-muted">Utilisez un code de région Google Trends commençant par {scope.country}-.</p>}
    <Editor label={`Keyword Cities · ${city.name || "ville"}`} value={city.keywords}
      onChange={(keywords) => patch({ keywords })} placeholder="mot-clé | importance ou volume (une ligne par mot-clé)" />
    {extractedTerms(city.keywords).length > 0 && <div className="market-flow">
      <h4>Keyword Cities KEY · {city.name || "ville"}</h4>
      {extractedTerms(city.keywords).map((keyword) => <div className="market-city-key" key={keyOf(keyword)}>
        {scoped
          ? <Outbound href={trendsLink(city.geo.trim(), keyword, trackDate(scope.track))}>{keyword} · {scope.track}</Outbound>
          : <p className="market-muted">{keyword} · renseignez le code de la ville ou de sa région.</p>}
        <Editor label={`Recherches liées à « ${keyword} »`} value={related.get(keyOf(keyword)) ?? ""}
          onChange={(value) => patch({ related: upsertKeyword(city.related, { keyword, value }) })}
          placeholder="mot-clé lié | importance ou volume" />
      </div>)}
    </div>}
  </div>;
}

function CityResearchCard({ row, scope, patch }: { row: CityResearch; scope: MarketScope; patch: (change: Partial<CityResearch>) => void }) {
  const merged = finalCityTerms(row);
  return <article className="market-record market-flow">
    <div className="market-heading">
      <div><p className="market-caption">Country · {scope.country} / Keyword Officiel</p><h3>{row.keyword}</h3></div>
      <Outbound href={trendsLink(scope.country, row.keyword, trackDate(scope.track))}>Voir les villes · {scope.track}</Outbound>
    </div>
    <div className="market-flow">
      <h4>Cities · {scope.track}</h4>
      <div className="market-two">
        {row.cities.map((city) => <CityEditor key={city.id} city={city} scope={scope}
          patch={(data) => patch({ cities: row.cities.map((item) => item.id === city.id ? { ...item, ...data } : item) })} />)}
      </div>
      <Action onClick={() => patch({ cities: [
        ...row.cities, { id: crypto.randomUUID(), name: "", geo: "", keywords: "", related: [] },
      ] })}><Plus size={15} /> Ajouter une ville</Action>
    </div>
    <div className="market-two">
      <div className="market-flow">
        {row.ordered === null ? <>
          <h4>Finaly - Keyword Cities Key</h4>
          <ReadList items={merged} />
          <Action onClick={() => patch({ ordered: merged.join("\n") })}>Modifier l’ordre ou les mots-clés</Action>
        </> : <>
          <Editor label="Finaly - Keyword Cities Key · ordre manuel" value={row.ordered}
            onChange={(ordered) => patch({ ordered })} placeholder="Un mot-clé par ligne, du plus important au moins important" />
          <Action onClick={() => patch({ ordered: null })}><RotateCcw size={15} /> Reprendre la fusion automatique</Action>
        </>}
      </div>
      <div className="market-flow">
        <Editor label="Noted Product" value={row.product} onChange={(product) => patch({ product })} />
        <label className="market-field">
          <span>Filter Keyword</span>
          <select value={row.status} onChange={(event) => patch({ status: event.target.value as CityResearch["status"] })}>
            <option value="">À qualifier</option>{["Win", "Test", "Drop"].map((status) => <option key={status}>{status}</option>)}
          </select>
        </label>
      </div>
    </div>
  </article>;
}

export function CitiesStep({ market, scope, update, ...heading }: Props) {
  const [source, setSource] = useState<CitySource>("trends");
  const rows = cityRows(market, source);
  const page = useMarketPage(rows);
  return <section className="market-panel">
    <StepHeading title={`Cities Google Trends Keyword · ${scope.track}`} {...heading} />
    <p className="market-muted">Les pistes automatiques sont des hypothèses à vérifier dans Trends pour chaque région.</p>
    <nav aria-label="Sources Cities" className="market-nav">
      {citySources.map((key) => <Action key={key} aria-pressed={source === key} onClick={() => { setSource(key); page.reset(); }}>{cityTabs[key]}</Action>)}
    </nav>
    {rows.length === 0 && <p className="market-muted">Les mots-clés de la colonne source seront synchronisés ici.</p>}
    {page.controls}
    {page.rows.map((row) => <CityResearchCard key={`${source}:${keyOf(row.keyword)}`} row={row} scope={scope} patch={(change) => {
      update((current) => ({ ...current, cities: { ...current.cities, [source]: upsertKeyword(current.cities[source], { ...row, ...change }) } }));
    }} />)}
  </section>;
}

export function FilterStep({ market, scope, update, ...heading }: Props) {
  const rows = filterRows(market);
  const page = useMarketPage(rows);
  const curated = new Map(market.curated.map((row) => [keyOf(row.keyword), row]));
  return <section className="market-panel">
    <StepHeading title={`FILTRE ${scope.track === "24h" ? "24H" : "7j"}`} {...heading} />
    {rows.length === 0 && <p className="market-muted">Les mots-clés finaux des trois sources Cities apparaîtront ici.</p>}
    {page.controls}
    {page.rows.map((row) => {
      const note = curated.get(keyOf(row.keyword)) ?? { keyword: row.keyword, questions: "", product: "" };
      const patch = (change: Partial<typeof note>) =>
        update((current) => ({ ...current, curated: upsertKeyword(current.curated, { ...note, ...change }) }));
      return <article className="market-record market-record-filter" key={keyOf(row.keyword)}>
        <div><p className="market-caption">KEYWORD</p><h3>{row.keyword}</h3></div>
        <div><p className="market-caption">CITIES</p><ReadList items={row.cities} /></div>
        <div className="market-flow">
          <div><p className="market-caption">QUESTION</p><ReadList items={row.questions} /></div>
          <Editor label="Questions complémentaires" value={note.questions} onChange={(questions) => patch({ questions })} />
        </div>
        <div className="market-flow">
          {row.products.length > 0 && <div><p className="market-caption">Produits Win</p><ReadList items={row.products} /></div>}
          <Editor label="NOTED PRODUCT / NICHE" value={note.product} onChange={(product) => patch({ product })}
            placeholder="Idées de produits ou niches à vérifier" />
        </div>
      </article>;
    })}
  </section>;
}
