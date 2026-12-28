"use client";

import { useId, useState, type ReactNode } from "react";
import { keyOf } from "./market-model";

type SearchValue = string | number | readonly string[] | undefined;

export type MarketColumn<Row> = {
  label: string;
  value?: (row: Row) => SearchValue;
};

export function useMarketSearch<Row>(columns: readonly MarketColumn<Row>[]) {
  const [query, setQuery] = useState("");
  const [column, setColumn] = useState("");
  const term = keyOf(query);
  const searchable = columns.filter(({ value }) => value);
  const selected = searchable.find(({ label }) => label === column);
  const scoped = selected ? [selected] : searchable;

  return {
    active: Boolean(term),
    matches: (row: Row) => !term || scoped.some(({ value }) => {
      const cell = value?.(row);
      const text = typeof cell === "object" ? cell.join(" ") : String(cell ?? "");
      return keyOf(text).includes(term);
    }),
    controls: (resetPage: () => void) => <div className="market-actions market-add" role="group" aria-label="Recherche dans le tableau">
      <label className="market-field market-grid-query">
        <span>Rechercher dans les cellules</span>
        <input type="search" value={query} onChange={(event) => { setQuery(event.target.value); resetPage(); }} />
      </label>
      <label className="market-field">
        <span>Colonne</span>
        <select value={selected?.label ?? ""} onChange={(event) => { setColumn(event.target.value); resetPage(); }}>
          <option value="">Toutes les colonnes</option>
          {searchable.map(({ label }) => <option key={label}>{label}</option>)}
        </select>
      </label>
    </div>,
  };
}

export function MarketTable({ title, columns, empty, children }: {
  title: string;
  columns: readonly { label: string }[];
  empty?: string;
  children: ReactNode;
}) {
  const id = useId();
  return <div className="admin-scroll-region market-research-scroll market-grid-scroll" role="region" aria-labelledby={id} tabIndex={0}>
    <table className="market-research-table market-grid-table">
      <caption id={id} className="sr-only">{title}</caption>
      <thead><tr>{columns.map(({ label }) => <th key={label} scope="col">{label}</th>)}</tr></thead>
      {children}
      {empty && <tbody><tr><td colSpan={columns.length} className="market-muted">{empty}</td></tr></tbody>}
    </table>
  </div>;
}

export const noMarketMatches = "Aucune ligne ne correspond à la recherche.";
