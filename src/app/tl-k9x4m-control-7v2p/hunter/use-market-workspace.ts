"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { adminFetch } from "@/lib/admin-offline";
import { marketSchema, scopeKey, type Market, type MarketScope, type Snapshot } from "./market-model";

export const marketEndpoint = "/tl-k9x4m-control-7v2p/hunter/market-data";

export async function marketRequest<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const response = await adminFetch(url, {
    method, cache: "no-store",
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw Object.assign(new Error(data?.error || "La recherche est indisponible."), { current: data?.current as Snapshot | undefined });
  }
  return data as T;
}

type Draft = { market: Market; revision: number; receipt: string; predecessor?: string };

export function useMarketWorkspace(scope: MarketScope, userId: string, canEdit: boolean) {
  const storageKey = `teflook:hunter:phase1:${userId}:${scopeKey(scope)}`;
  const query = new URLSearchParams(scope).toString();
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
        const remote = await marketRequest<Snapshot>(`${marketEndpoint}?${query}`);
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
            if (marketSchema.safeParse(stored.market).success && Number.isInteger(stored.revision) && typeof stored.receipt === "string") pending = stored;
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
  }, [canEdit, loadingAttempt, query, storageKey]);

  useEffect(() => {
    if (!draft || !canEdit || saving || failure || conflict) return;
    const timer = window.setTimeout(() => {
      const pending = session.current.draft;
      if (!pending || session.current.sending) return;
      session.current.sending = pending;
      setSaving(true);
      marketRequest<Pick<Snapshot, "revision" | "receipt">>(marketEndpoint, "PUT", {
        action: "workspace", scope: Object.fromEntries(new URLSearchParams(query)), ...pending,
      }).then((receipt) => {
        const saved = { ...receipt, market: pending.market };
        session.current.snapshot = saved;
        session.current.uncertainReceipt = undefined;
        setSnapshot(saved);
        const latest = session.current.draft;
        journal(latest && latest.receipt !== pending.receipt
          ? { ...latest, revision: receipt.revision, predecessor: undefined }
          : undefined);
      }).catch((error: Error & { current?: Snapshot }) => {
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
      }).finally(() => {
        session.current.sending = undefined;
        setSaving(false);
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [canEdit, conflict, draft, failure, journal, query, saving]);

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
