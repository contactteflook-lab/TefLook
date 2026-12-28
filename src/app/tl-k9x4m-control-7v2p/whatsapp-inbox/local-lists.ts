import type { WhatsAppCustomList } from "@/lib/whatsapp-types";

export const LOCAL_LISTS_KEY = "teflook:admin:whatsapp-lists:v1";

type LocalLists = {
  lists: WhatsAppCustomList[];
  memberships: Record<string, string[]>;
};

export function readLocalLists(): LocalLists {
  const raw = localStorage.getItem(LOCAL_LISTS_KEY);
  return raw ? JSON.parse(raw) : { lists: [], memberships: {} };
}

export function writeLocalLists(change: (state: LocalLists) => void) {
  const state = readLocalLists();
  change(state);
  localStorage.setItem(LOCAL_LISTS_KEY, JSON.stringify(state));
}

export function localListsWithCounts(state: LocalLists) {
  const counts = new Map<string, number>();
  for (const ids of Object.values(state.memberships)) {
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return state.lists.map((list) => ({ ...list, count: counts.get(list.id) ?? 0 }));
}
