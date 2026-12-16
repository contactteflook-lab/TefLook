"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, LoaderCircle, MessageCircle, Search, X } from "lucide-react";
import { ORDER_TIME_ZONE, orderAmount } from "@/components/admin/AdminOrderRow";
import { Button } from "@/components/ui/button";
import type { AdminClient, ClientOrder } from "@/lib/admin-clients";
import { adminFetch } from "@/lib/admin-offline";
import { whatsAppLink } from "@/lib/order-confirmation";
import { cn } from "@/lib/utils";
import { normalizeMoroccanPhone } from "@/lib/whatsapp-types";

const PAGE_SIZE = 25;
const filters = ["Tous", "Fidèles", "Nouveaux", "À surveiller"] as const;
type Filter = (typeof filters)[number];

const dateFormat = new Intl.DateTimeFormat("fr-FR", {
  timeZone: ORDER_TIME_ZONE,
  dateStyle: "medium",
});
const percentFormat = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 1 });
const orderStatuses: Record<ClientOrder["status"], string> = {
  pending: "En attente",
  confirmed: "Confirmée",
  preparing: "En préparation",
  shipped: "Expédiée",
  delivered: "Livrée",
  cancelled: "Annulée",
  returned: "Retournée",
  unknown: "Statut inconnu",
};

function ClientDate({ value }: { value: string }) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return <span>—</span>;
  return <time dateTime={date.toISOString()}>{dateFormat.format(date)}</time>;
}

function formatPhone(phone: string) {
  return `+212 ${phone[3]} ${phone.slice(4, 6)} ${phone.slice(6, 8)} ${phone.slice(8, 10)} ${phone.slice(10)}`;
}

function needsReview(client: AdminClient) {
  return client.returned + client.cancelled >= 2;
}

function ClientBadge({ client }: { client: AdminClient }) {
  const [label, color] = needsReview(client)
    ? ["À surveiller", "bg-(--admin-warning-soft) text-(--admin-warning)"]
    : client.orders.length >= 2
      ? ["Fidèle", "bg-(--admin-success-soft) text-(--admin-success)"]
      : ["Nouveau", "bg-(--admin-info-soft) text-(--admin-info)"];

  return <span className={cn("inline-flex w-fit rounded-full px-2.5 py-1 text-xs font-medium", color)}>{label}</span>;
}

function searchable(value: string) {
  return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();
}

function ClientDetails({ client, onClose }: { client: AdminClient; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const breakdown = [
    ["Livrées", client.delivered],
    ["Retournées", client.returned],
    ["Annulées", client.cancelled],
    ["Autres", client.orders.length - client.delivered - client.returned - client.cancelled],
  ] as const;
  const whatsAppMessage = client.name ? `Bonjour ${client.name}, c’est TefLook.` : "Bonjour, c’est TefLook.";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="client-detail-title"
      onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-2xl overflow-hidden rounded-xl border border-border bg-card text-foreground shadow-2xl backdrop:bg-black/50"
    >
      <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
        <header className="flex items-start justify-between gap-4 border-b border-border p-4 sm:p-5">
          <div className="min-w-0 space-y-1">
            <h2 id="client-detail-title" className="break-words text-lg font-semibold">{client.name || "Client sans nom"}</h2>
            <p className="break-words text-sm text-muted-foreground">
              <bdi className="tabular-nums">{formatPhone(client.phone)}</bdi>{client.city && <> · {client.city}</>}
            </p>
          </div>
          <Button type="button" variant="ghost" size="icon" className="shrink-0 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Fermer la fiche client" onClick={() => dialogRef.current?.close()}>
            <X size={18} aria-hidden="true" />
          </Button>
        </header>

        <div className="min-h-0 space-y-5 overflow-y-auto overscroll-contain p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ClientBadge client={client} />
            <Button asChild className="gap-2">
              <a href={whatsAppLink(client.phone, whatsAppMessage)} target="_blank" rel="noopener noreferrer">
                <MessageCircle size={16} aria-hidden="true" /> WhatsApp 1-Click
              </a>
            </Button>
          </div>

          <dl className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-muted p-3 tabular-nums sm:grid-cols-4">
            {breakdown.map(([label, count]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-lg font-semibold">{count}</dd>
              </div>
            ))}
          </dl>

          <section aria-labelledby="client-orders-title" className="space-y-2">
            <h3 id="client-orders-title" className="font-semibold">Historique des commandes ({client.orders.length})</h3>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {client.orders.map((order) => (
                <li key={order.id} className="space-y-1 px-3 py-3 text-sm tabular-nums">
                  <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 font-medium">
                    <span className="break-all">#{order.id}</span>
                    <span>{orderAmount.format(order.totalMad)}</span>
                  </div>
                  <p className="text-xs text-muted-foreground"><ClientDate value={order.createdAt} /> · {orderStatuses[order.status]}</p>
                  {order.items.length > 0 && (
                    <ul className="break-words text-xs text-muted-foreground">
                      {order.items.map((item, index) => (
                        <li key={index}>{item.quantity} × {item.title}{item.variantTitle && ` (${item.variantTitle})`}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </dialog>
  );
}

export default function AdminClientsPage() {
  const [clients, setClients] = useState<AdminClient[] | null>(null);
  const [error, setError] = useState("");
  const [requestAttempt, setRequestAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("Tous");
  const [page, setPage] = useState(1);
  const [selectedClient, setSelectedClient] = useState<AdminClient | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function loadClients() {
      try {
        const res = await adminFetch("/api/admin/clients", { cache: "no-store", signal: controller.signal });
        if (res.status === 401 || res.status === 403) throw new Error("Accès aux commandes requis.");
        if (!res.ok) throw new Error("Impossible de charger les clients.");
        const data: AdminClient[] = await res.json();
        if (!controller.signal.aborted) setClients(data);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Impossible de charger les clients.");
      }
    }
    void loadClients();
    return () => controller.abort();
  }, [requestAttempt]);

  const filteredClients = useMemo(() => {
    const term = searchable(query);
    const phoneTerm = /\p{L}/u.test(term) ? "" : term.replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15)).replace(/\D/g, "");
    const normalizedPhone = normalizeMoroccanPhone(phoneTerm);
    return (clients ?? []).filter((client) => {
      if (filter === "Fidèles" && client.orders.length < 2) return false;
      if (filter === "Nouveaux" && client.orders.length !== 1) return false;
      if (filter === "À surveiller" && !needsReview(client)) return false;
      return !term || searchable(client.name).includes(term) || searchable(client.city).includes(term) ||
        (phoneTerm.length > 0 && (
          client.phone === normalizedPhone || `0${client.phone.slice(3)}`.includes(phoneTerm) || `00${client.phone}`.includes(phoneTerm)
        ));
    });
  }, [clients, filter, query]);

  const total = clients?.length ?? 0;
  const loyal = clients?.filter((client) => client.orders.length >= 2).length ?? 0;
  const kpis = [
    ["Total clients", total],
    ["Nouveaux (1 cmd)", total - loyal],
    ["Fidèles (2+ cmds)", loyal],
    ["Taux de réachat", percentFormat.format(total ? loyal / total : 0)],
  ] as const;
  const pageCount = Math.ceil(filteredClients.length / PAGE_SIZE);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">Clients</h1>

      {clients && (
        <dl className="grid grid-cols-2 gap-3 tabular-nums lg:grid-cols-4" aria-label="Indicateurs clients">
          {kpis.map(([label, value]) => (
            <div key={label} className="admin-panel min-w-0 border border-border bg-card p-3.5 md:px-4 md:py-3">
              <dt className="text-xs font-medium text-muted-foreground sm:text-sm">{label}</dt>
              <dd className="mt-1 text-xl font-semibold text-foreground sm:text-2xl">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      <section className="admin-panel @container overflow-hidden border border-border bg-card" aria-label="Liste des clients">
        {clients ? (
          <>
            <div className="flex flex-wrap items-center gap-3 border-b border-border p-3 sm:p-4">
              <label className="relative block min-w-0 flex-[1_1_17rem]">
                <span className="sr-only">Rechercher par nom, téléphone ou ville</span>
                <Search size={16} aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => { setQuery(event.target.value); setPage(1); }}
                  placeholder="Nom, téléphone ou ville"
                  className="h-10 w-full rounded-lg border border-input pe-3 ps-9 text-sm focus-visible:outline-2 focus-visible:outline-ring"
                />
              </label>
              <div role="group" aria-label="Filtrer les clients" className="flex flex-wrap gap-1.5 max-md:gap-2">
                {filters.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={option === filter}
                    onClick={() => { setFilter(option); setPage(1); }}
                    className={cn(
                      "min-h-9 cursor-pointer rounded-full px-3 text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring max-md:py-1.5",
                      option === filter ? "bg-(--admin-accent-soft) text-(--admin-accent)" : "bg-muted text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>

            {filteredClients.length ? (
              <ul className="divide-y divide-border">
                {filteredClients.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((client) => (
                  <li key={client.phone}>
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      onClick={() => setSelectedClient(client)}
                      className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 px-3 py-3 text-start tabular-nums hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-4 md:gap-3 @3xl:grid-cols-[minmax(0,1fr)_7rem_minmax(0,2fr)_auto]"
                    >
                      <span className="min-w-0 space-y-0.5">
                        <span className="block break-words text-sm font-semibold text-foreground">{client.name || "Client sans nom"}</span>
                        <span className="block break-words text-xs text-muted-foreground">
                          <bdi className="whitespace-nowrap">{formatPhone(client.phone)}</bdi>{client.city && <> · {client.city}</>}
                        </span>
                      </span>
                      <ClientBadge client={client} />
                      <span className="grid grid-cols-2 gap-x-3 gap-y-2 min-[420px]:grid-cols-4">
                        {([
                          ["Commandes", client.orders.length],
                          ["Livrées", client.delivered],
                          ["Total dépensé", orderAmount.format(client.spentMad)],
                          ["Dernière cmd.", <ClientDate key="date" value={client.lastOrderAt} />],
                        ] as const).map(([label, value]) => (
                          <span key={label} className="flex flex-col text-xs text-muted-foreground">
                            {label}<span className="text-sm font-medium text-foreground">{value}</span>
                          </span>
                        ))}
                      </span>
                      <ChevronRight size={16} aria-hidden="true" className="justify-self-end text-muted-foreground" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p role="status" className="p-6 text-center text-sm text-muted-foreground">
                {total ? "Aucun client ne correspond à votre recherche." : "Aucun client avec un numéro marocain valide dans les commandes."}
              </p>
            )}

            {pageCount > 1 && (
              <nav aria-label="Pagination des clients" className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2 text-sm sm:px-4">
                <span className="tabular-nums text-muted-foreground">Page {page} sur {pageCount}</span>
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>Précédent</Button>
                  <Button type="button" size="sm" variant="outline" disabled={page === pageCount} onClick={() => setPage(page + 1)}>Suivant</Button>
                </div>
              </nav>
            )}
          </>
        ) : error ? (
          <div className="flex flex-wrap items-center justify-center gap-3 p-6 text-sm">
            <p role="alert" className="text-destructive">{error}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => { setError(""); setRequestAttempt(requestAttempt + 1); }}>Réessayer</Button>
          </div>
        ) : (
          <p role="status" className="flex items-center justify-center gap-2 p-6 text-sm text-muted-foreground">
            <LoaderCircle size={16} aria-hidden="true" className="animate-spin" /> Chargement des clients…
          </p>
        )}
      </section>

      {selectedClient && <ClientDetails client={selectedClient} onClose={() => setSelectedClient(null)} />}
    </div>
  );
}
