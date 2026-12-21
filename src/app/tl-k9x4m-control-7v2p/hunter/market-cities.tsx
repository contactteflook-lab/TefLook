"use client";

import { useState } from "react";
import { Plus, RotateCcw } from "lucide-react";
import { Action, Editor, Outbound, ReadList, StepHeading, useMarketPage, type AutoFillProps, type UpdateMarket } from "./market-fields";
import { MarketTable, noMarketMatches, useMarketSearch, type MarketColumn } from "./market-grid";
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
  return <>
    <td><Editor compact label="Ville" value={city.name} maxLength={150} onChange={(name) => patch({ name })} placeholder="Nouvelle ville" /></td>
    <td><div className="market-flow market-cell-field">
      <Editor compact label="Code géographique Google Trends" value={city.geo} maxLength={30}
        onChange={(geo) => patch({ geo: geo.toUpperCase() })} placeholder={`${scope.country}-…`} />
      {city.geo && !scoped && <p className="market-muted">Utilisez un code de région Google Trends commençant par {scope.country}-.</p>}
    </div></td>
    <td><Editor label={`Keyword Cities · ${city.name || "ville"}`} value={city.keywords}
      onChange={(keywords) => patch({ keywords })} placeholder="mot-clé | importance ou volume (une ligne par mot-clé)" /></td>
    <td><div className="market-flow">
      {extractedTerms(city.keywords).map((keyword) => <div className="market-city-key" key={keyOf(keyword)}>
        {scoped
          ? <Outbound href={trendsLink(city.geo.trim(), keyword, trackDate(scope.track))}>{keyword} · {scope.track}</Outbound>
          : <p className="market-muted">{keyword} · renseignez le code de la ville ou de sa région.</p>}
        <Editor label={`Recherches liées à « ${keyword} »`} value={related.get(keyOf(keyword)) ?? ""}
          onChange={(value) => patch({ related: upsertKeyword(city.related, { keyword, value }) })}
          placeholder="mot-clé lié | importance ou volume" />
      </div>)}
    </div></td>
  </>;
}

function CityResearchRows({ row, cities, scope, patch }: {
  row: CityResearch; cities: City[]; scope: MarketScope; patch: (change: Partial<CityResearch>) => void;
}) {
  const merged = finalCityTerms(row);
  const rowSpan = Math.max(1, cities.length);
  return <tbody>{(cities.length ? cities : [null]).map((city, index) => <tr key={city?.id ?? "empty"}>
    {index === 0 && <>
      <th scope="rowgroup" rowSpan={rowSpan}>{row.keyword}</th>
      <td rowSpan={rowSpan}>{scope.country}</td>
    </>}
    {city ? <CityEditor city={city} scope={scope}
      patch={(data) => patch({ cities: row.cities.map((item) => item.id === city.id ? { ...item, ...data } : item) })} />
      : <td colSpan={4} className="market-muted">Aucune ville renseignée.</td>}
    {index === 0 && <>
      <td rowSpan={rowSpan}><div className="market-flow">
        {row.ordered === null ? <>
          <ReadList items={merged} />
          <Action onClick={() => patch({ ordered: merged.join("\n") })}>Modifier l’ordre ou les mots-clés</Action>
        </> : <>
          <Editor label="Finaly - Keyword Cities Key · ordre manuel" value={row.ordered}
            onChange={(ordered) => patch({ ordered })} placeholder="Un mot-clé par ligne, du plus important au moins important" />
          <Action onClick={() => patch({ ordered: null })}><RotateCcw size={15} /> Reprendre la fusion automatique</Action>
        </>}
      </div></td>
      <td rowSpan={rowSpan}><Editor label="Noted Product" value={row.product} onChange={(product) => patch({ product })} /></td>
      <td rowSpan={rowSpan}><label className="market-field">
        <span>Filter Keyword</span>
        <select value={row.status} onChange={(event) => patch({ status: event.target.value as CityResearch["status"] })}>
          <option value="">À qualifier</option>{["Win", "Test", "Drop"].map((status) => <option key={status}>{status}</option>)}
        </select>
      </label></td>
      <td rowSpan={rowSpan}><div className="market-flow">
        <Outbound href={trendsLink(scope.country, row.keyword, trackDate(scope.track))}>Voir les villes · {scope.track}</Outbound>
        <Action onClick={() => patch({ cities: [
          ...row.cities, { id: crypto.randomUUID(), name: "", geo: "", keywords: "", related: [] },
        ] })}><Plus size={15} /> Ajouter une ville</Action>
      </div></td>
    </>}
  </tr>)}</tbody>;
}

export function CitiesStep({ market, scope, update, ...heading }: Props) {
  const [source, setSource] = useState<CitySource>("trends");
  const rows = cityRows(market, source);
  const columns: MarketColumn<{ row: CityResearch; city?: City }>[] = [
    { label: "Keyword Officiel", value: ({ row }) => row.keyword },
    { label: "Country", value: () => scope.country },
    { label: "Ville", value: ({ city }) => city?.name },
    { label: "Code géographique Google Trends", value: ({ city }) => city?.geo },
    { label: "Keyword Cities", value: ({ city }) => city?.keywords },
    { label: "Keyword Cities KEY", value: ({ city }) => {
      if (!city) return undefined;
      const related = new Map(city.related.map((item) => [keyOf(item.keyword), item.value]));
      return extractedTerms(city.keywords).flatMap((keyword) => [keyword, related.get(keyOf(keyword)) ?? ""]);
    } },
    { label: "Finaly - Keyword Cities Key", value: ({ row }) => row.ordered ?? finalCityTerms(row) },
    { label: "Noted Product", value: ({ row }) => row.product },
    { label: "Filter Keyword", value: ({ row }) => row.status || "À qualifier" },
    { label: "Actions" },
  ];
  const search = useMarketSearch(columns);
  const visible = rows.flatMap((row) => {
    if (search.matches({ row })) return [{ row, cities: row.cities }];
    const cities = row.cities.filter((city) => search.matches({ row, city }));
    return cities.length ? [{ row, cities }] : [];
  });
  const page = useMarketPage(visible);
  return <section className="market-panel">
    <StepHeading title={`Cities Google Trends Keyword · ${scope.track}`} {...heading} />
    <p className="market-muted">Les pistes automatiques sont des hypothèses à vérifier dans Trends pour chaque région.</p>
    <nav aria-label="Sources Cities" className="market-nav">
      {citySources.map((key) => <Action key={key} aria-pressed={source === key} onClick={() => { setSource(key); page.reset(); }}>{cityTabs[key]}</Action>)}
    </nav>
    {search.controls(page.reset)}
    <MarketTable title={cityTabs[source]} columns={columns}
      empty={!rows.length ? "Les mots-clés de la colonne source seront synchronisés ici." : !visible.length ? noMarketMatches : undefined}>
      {page.rows.map(({ row, cities }) => <CityResearchRows key={`${source}:${keyOf(row.keyword)}`} row={row} cities={cities} scope={scope} patch={(change) => {
        update((current) => ({ ...current, cities: { ...current.cities, [source]: upsertKeyword(current.cities[source], { ...row, ...change }) } }));
      }} />)}
    </MarketTable>
    {page.controls}
  </section>;
}

export function FilterStep({ market, scope, update, ...heading }: Props) {
  const rows = filterRows(market);
  const curated = new Map(market.curated.map((row) => [keyOf(row.keyword), row]));
  const columns: MarketColumn<typeof rows[number]>[] = [
    { label: "KEYWORD", value: (row) => row.keyword },
    { label: "CITIES", value: (row) => row.cities },
    { label: "QUESTION", value: (row) => row.questions },
    { label: "Questions complémentaires", value: (row) => curated.get(keyOf(row.keyword))?.questions },
    { label: "Produits Win", value: (row) => row.products },
    { label: "NOTED PRODUCT / NICHE", value: (row) => curated.get(keyOf(row.keyword))?.product },
  ];
  const search = useMarketSearch(columns);
  const visible = rows.filter(search.matches);
  const page = useMarketPage(visible);
  return <section className="market-panel">
    <StepHeading title={`FILTRE ${scope.track === "24h" ? "24H" : "7j"}`} {...heading} />
    {search.controls(page.reset)}
    <MarketTable title="FILTRE" columns={columns}
      empty={!rows.length ? "Les mots-clés finaux des trois sources Cities apparaîtront ici." : !visible.length ? noMarketMatches : undefined}>
      <tbody>{page.rows.map((row) => {
        const note = curated.get(keyOf(row.keyword)) ?? { keyword: row.keyword, questions: "", product: "" };
        const patch = (change: Partial<typeof note>) =>
          update((current) => ({ ...current, curated: upsertKeyword(current.curated, { ...note, ...change }) }));
        return <tr key={keyOf(row.keyword)}>
          <th scope="row">{row.keyword}</th>
          <td><ReadList items={row.cities} /></td>
          <td><ReadList items={row.questions} /></td>
          <td><Editor label="Questions complémentaires" value={note.questions} onChange={(questions) => patch({ questions })} /></td>
          <td><ReadList items={row.products} /></td>
          <td><Editor label="NOTED PRODUCT / NICHE" value={note.product} onChange={(product) => patch({ product })}
            placeholder="Idées de produits ou niches à vérifier" /></td>
        </tr>;
      })}</tbody>
    </MarketTable>
    {page.controls}
  </section>;
}
