"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { adminFetch } from "@/lib/admin-offline";
import { marketSchema, mergeResearchSection, researchSectionSchema, scopeKey, type Market, type MarketScope,
  type ResearchRow, type ResearchSection, type ResearchSectionKey, type Snapshot } from "./market-model";
import { appendResearchImport, normalizeResearchSection } from "./market-research-import";
import { readLocalSession, writeLocalLibrary } from "./market-library-local";
import type { SessionSave } from "./market-library-model";

export const marketEndpoint = "/tl-k9x4m-control-7v2p/hunter/market-data";
export const libraryEndpoint = `${marketEndpoint}/library`;

export async function marketRequest<T>(url: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await adminFetch(url, {
    method, cache: "no-store", signal,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw Object.assign(new Error(data?.error || `La recherche est indisponible (HTTP ${response.status}).`), {
      status: response.status, current: data?.current as Snapshot | undefined,
      retryable: data?.retryable ?? (!data && [429, 502, 503, 504].includes(response.status)),
      retryAfterMs: data?.retryAfterMs, fallback: data?.fallback,
    });
  }
  return data as T;
}

type Draft = { revision: number; receipt: string; predecessor?: string } &
  ({ market: Market; research_details?: never } | { market?: never; research_details: ResearchSection });

export function useMarketWorkspace(scope: MarketScope, userId: string, canEdit: boolean, id?: string, local = false) {
  const storageKey = id ? `teflook:hunter:session:${userId}:${local ? "local" : "supabase"}:${id}`
    : `teflook:hunter:phase1:${userId}:${scopeKey(scope)}`;
  const query = new URLSearchParams(scope).toString();
  const loadSnapshot = useCallback(() => {
    if (id && local) return readLocalSession(userId, id);
    return marketRequest<Snapshot>(id ? `${libraryEndpoint}?id=${id}` : `${marketEndpoint}?${query}`);
  }, [id, local, query, userId]);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [draft, setDraft] = useState<Draft>();
  const [failure, setFailure] = useState("");
  const [storageFailure, setStorageFailure] = useState(false);
  const [conflict, setConflict] = useState<Snapshot>();
  const [loadingAttempt, reload] = useState(0);
  const [saving, setSaving] = useState(false);
  const session = useRef<{ draft?: Draft; sending?: Draft; snapshot?: Snapshot; conflict?: Snapshot; uncertainReceipt?: string }>({});

  const journal = useCallback((next?: Draft) => {
    session.current.draft = next;
    setDraft(next);
    try {
      if (next) localStorage.setItem(storageKey, JSON.stringify(next));
      else localStorage.removeItem(storageKey);
      setStorageFailure(false);
    } catch {
      setStorageFailure(Boolean(next));
    }
  }, [storageKey]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const remote = await loadSnapshot();
        if (!active) return;
        session.current.snapshot = remote;
        setSnapshot(remote);
        setFailure("");
        if (!canEdit) return;
        let pending: Draft | undefined;
        try {
          const raw = localStorage.getItem(storageKey);
          if (raw) {
            const stored = JSON.parse(raw) as Draft;
            const valid = stored.research_details === undefined
              ? marketSchema.safeParse(stored.market).success
              : researchSectionSchema.safeParse(stored.research_details).success;
            if (valid && Number.isInteger(stored.revision) && typeof stored.receipt === "string") pending = stored;
          }
        } catch {
          setStorageFailure(true);
        }
        if (!pending) return;
        if (pending.receipt === remote.receipt) {
          try { localStorage.removeItem(storageKey); } catch { /* The receipt deduplicates stale drafts. */ }
          return;
        }
        if (pending.predecessor === remote.receipt) pending = { ...pending, revision: remote.revision, predecessor: undefined };
        session.current.draft = pending;
        setDraft(pending);
        if (pending.revision !== remote.revision) {
          session.current.conflict = remote;
          setConflict(remote);
        }
      } catch (error) {
        if (active) setFailure((error as Error).message);
      }
    }
    void load();
    return () => { active = false; };
  }, [canEdit, loadingAttempt, loadSnapshot, storageKey]);

  const persist = useCallback(async (pending: Draft) => {
    const base = session.current.snapshot;
    if (!base) throw new Error("Attendez la synchronisation Supabase avant de poursuivre.");
    session.current.sending = pending;
    setSaving(true);
    try {
      const action = pending.research_details ? "research-section" : "workspace";
      const receipt = id
        ? await (local ? writeLocalLibrary(userId, { ...pending, action, id } as SessionSave)
          : marketRequest<Pick<Snapshot, "revision" | "receipt">>(libraryEndpoint, "PUT", { ...pending, action, id }))
        : await marketRequest<Pick<Snapshot, "revision" | "receipt">>(marketEndpoint, "PUT", {
          action, scope: Object.fromEntries(new URLSearchParams(query)), ...pending,
        });
      if (!receipt) throw new Error("La sauvegarde n’a pas été confirmée.");
      const saved = pending.research_details
        ? { ...base, ...receipt, research_details: mergeResearchSection(base.research_details, pending.research_details) }
        : { ...base, ...receipt, market: pending.market };
      session.current.snapshot = saved;
      session.current.uncertainReceipt = undefined;
      setSnapshot(saved);
      const latest = session.current.draft;
      journal(latest && latest.receipt !== pending.receipt
        ? { ...latest, revision: receipt.revision, predecessor: undefined }
        : undefined);
    } catch (failure) {
      const error = failure as Error & { current?: Snapshot };
      const latest = session.current.draft;
      if (error.current && latest?.predecessor === error.current.receipt) {
        journal({ ...latest, revision: error.current.revision, predecessor: undefined });
      } else if (error.current) {
        session.current.conflict = error.current;
        setConflict(error.current);
      } else {
        session.current.uncertainReceipt = pending.receipt;
        setFailure(error.message);
      }
      throw error;
    } finally {
      session.current.sending = undefined;
      setSaving(false);
    }
  }, [id, journal, local, query, userId]);

  useEffect(() => {
    if (!draft || !canEdit || saving || failure || conflict) return;
    const timer = window.setTimeout(() => {
      const pending = session.current.draft;
      if (pending && !session.current.sending) void persist(pending).catch(() => { /* Save status owns the error. */ });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [canEdit, conflict, draft, failure, persist, saving]);

  useEffect(() => {
    if (!draft) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [draft]);

  function update(transform: (market: Market) => Market) {
    const base = session.current.snapshot;
    if (!base || !canEdit || session.current.conflict) return;
    const current = session.current.draft;
    if (current?.research_details) return;
    const previous = current?.market ?? base.market;
    const market = transform(previous);
    if (market === previous) return;
    journal({
      market, revision: current?.revision ?? base.revision, receipt: crypto.randomUUID(),
      predecessor: session.current.sending?.receipt ?? session.current.uncertainReceipt ?? current?.predecessor,
    });
  }

  return {
    market: draft?.market ?? snapshot?.market, draft, conflict, failure, storageFailure, saving, update,
    researchRevision: snapshot?.revision ?? 0,
    researchDetails: draft?.research_details
      ? mergeResearchSection(snapshot?.research_details, draft.research_details)
      : snapshot?.research_details,
    saveResearchSection(details: ResearchSection, expectedRevision: number) {
      const { snapshot: base, draft, sending, conflict } = session.current;
      if (!canEdit || !base || draft || sending || conflict || base.revision !== expectedRevision) return false;
      const patch = normalizeResearchSection(researchSectionSchema.parse(details), base.research_details);
      journal({ research_details: patch, revision: expectedRevision, receipt: crypto.randomUUID() });
      return true;
    },
    async importResearchSection(section: ResearchSectionKey, incoming: ResearchRow[]) {
      const { snapshot: base, draft, sending, conflict } = session.current;
      if (!canEdit || !base || draft || sending || conflict) {
        throw new Error("Attendez la synchronisation Supabase avant de poursuivre.");
      }
      const { rows, added } = appendResearchImport(base.research_details, section, incoming);
      if (!added) return 0;
      const patch = normalizeResearchSection(researchSectionSchema.parse({ [section]: rows }), base.research_details);
      const pending = { research_details: patch, revision: base.revision, receipt: crypto.randomUUID() };
      journal(pending);
      await persist(pending);
      return added;
    },
    async refresh() {
      const before = session.current.snapshot;
      const remote = await loadSnapshot();
      const current = session.current;
      if (current.draft || current.sending || current.snapshot !== before) return;
      current.snapshot = remote;
      setSnapshot(remote);
    },
    async saveCheckpoint(market: Market) {
      const base = session.current.snapshot;
      if (!canEdit || !base || session.current.draft || session.current.sending || session.current.conflict) {
        throw new Error("Attendez la synchronisation Supabase avant de poursuivre.");
      }
      if (base.market === market) return;
      const pending = { market, revision: base.revision, receipt: crypto.randomUUID() };
      journal(pending);
      await persist(pending);
    },
    retry() {
      setFailure("");
      if (!snapshot) reload((attempt) => attempt + 1);
    },
    useServerVersion() {
      if (!conflict) return;
      session.current.snapshot = conflict;
      session.current.conflict = undefined;
      session.current.uncertainReceipt = undefined;
      setSnapshot(conflict);
      journal();
      setConflict(undefined);
    },
  };
}
