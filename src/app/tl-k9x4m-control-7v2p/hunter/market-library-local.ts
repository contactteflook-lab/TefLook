import { emptyMarket, mergeResearchSection, type Snapshot } from "./market-model";
import { libraryCommand, type LibraryCommand, type ResearchCatalog, type ResearchSession } from "./market-library-model";
import { normalizeResearchSection } from "./market-research-import";

type LocalSession = ResearchSession & Snapshot;
type LocalCatalog = { folders: ResearchCatalog["folders"]; sessions: LocalSession[] };

async function localTransaction<T>(userId: string, mode: IDBTransactionMode, apply: (catalog: LocalCatalog) => T): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("teflook-hunter-library", 1);
    open.onupgradeneeded = () => { open.result.createObjectStore("catalogs"); };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction("catalogs", mode);
      const store = transaction.objectStore("catalogs");
      const read = store.get(userId);
      let result: T;
      let failure: unknown;
      read.onsuccess = () => {
        try {
          const catalog: LocalCatalog = read.result ?? { folders: [], sessions: [] };
          result = apply(catalog);
          if (mode === "readwrite") store.put(catalog, userId);
        } catch (error) {
          failure = error;
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(failure ?? transaction.error ?? new Error("Sauvegarde locale indisponible."));
    });
  } finally {
    db.close();
  }
}

export const readLocalCatalog = (userId: string) => localTransaction<ResearchCatalog>(userId, "readonly", (catalog) => ({
  folders: catalog.folders,
  sessions: catalog.sessions.map(({ id, name, track, country, topic, folder_id, created_at, updated_at, archived_at }) => ({
    id, name, track, country, topic, folder_id, created_at, updated_at, archived_at,
  })),
}));

function findSession(catalog: LocalCatalog, id: string) {
  const session = catalog.sessions.find((item) => item.id === id);
  if (!session) throw new Error("Cette recherche est introuvable.");
  return session;
}

function snapshot({ market, revision, receipt, research_details }: LocalSession): Snapshot {
  return { market, revision, receipt, research_details };
}

export const readLocalSession = (userId: string, id: string) =>
  localTransaction(userId, "readonly", (catalog) => snapshot(findSession(catalog, id)));

export function writeLocalLibrary(userId: string, input: LibraryCommand) {
  const command = libraryCommand.parse(input);
  return localTransaction<Pick<Snapshot, "revision" | "receipt"> | undefined>(userId, "readwrite", (catalog) => {
    const now = new Date().toISOString();
    if ("folder_id" in command && command.folder_id && !catalog.folders.some(({ id }) => id === command.folder_id)) {
      throw new Error("Le dossier sélectionné n’existe plus.");
    }
    switch (command.action) {
      case "create":
      case "duplicate": {
        if (catalog.sessions.some(({ id }) => id === command.id)) throw new Error("Identifiant déjà utilisé.");
        const source = command.action === "duplicate" ? findSession(catalog, command.source) : {
          ...command.scope, folder_id: command.folder_id, market: command.content?.market ?? emptyMarket,
          research_details: command.content?.research_details,
        };
        catalog.sessions.push({
          ...source, id: command.id, name: command.name, created_at: now, updated_at: now,
          archived_at: command.action === "create" && command.archived ? now : null,
          revision: 1, receipt: null,
        });
        break;
      }
      case "rename":
      case "archive": {
        const session = findSession(catalog, command.id);
        if (command.action === "rename") session.name = command.name;
        else session.archived_at = command.archived ? now : null;
        session.updated_at = now;
        break;
      }
      case "move":
        for (const session of catalog.sessions) {
          if (!command.ids.includes(session.id)) continue;
          session.folder_id = command.folder_id;
          session.updated_at = now;
        }
        break;
      case "delete":
        catalog.sessions = catalog.sessions.filter(({ id }) => id !== command.id);
        break;
      case "create-folder":
        catalog.folders.push({ id: command.id, name: command.name });
        break;
      case "rename-folder": {
        const folder = catalog.folders.find(({ id }) => id === command.id);
        if (!folder) throw new Error("Ce dossier est introuvable.");
        folder.name = command.name;
        break;
      }
      case "delete-folder":
        catalog.folders = catalog.folders.filter(({ id }) => id !== command.id);
        for (const session of catalog.sessions) {
          if (session.folder_id !== command.id) continue;
          session.folder_id = null;
          session.updated_at = now;
        }
        break;
      case "workspace":
      case "research-section": {
        const session = findSession(catalog, command.id);
        if (session.receipt === command.receipt) return { revision: session.revision, receipt: session.receipt };
        if (session.archived_at) throw new Error("Restaurez cette recherche avant de la modifier.");
        if (session.revision !== command.revision) {
          throw Object.assign(new Error("Cette recherche a été modifiée dans un autre onglet."), { current: snapshot(session) });
        }
        if (command.action === "workspace") session.market = command.market;
        else {
          const patch = normalizeResearchSection(command.research_details, session.research_details);
          session.research_details = mergeResearchSection(session.research_details, patch);
        }
        session.revision++;
        session.receipt = command.receipt;
        session.updated_at = now;
        return { revision: session.revision, receipt: session.receipt };
      }
    }
  });
}
