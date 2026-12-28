"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Archive, Database, Folder, FolderPlus, Plus } from "lucide-react";
import { Action } from "./market-fields";
import { readLocalCatalog, readLocalSession, writeLocalLibrary } from "./market-library-local";
import { researchName, type CatalogCommand, type LibraryAccess, type ResearchCatalog, type ResearchFolder,
  type ResearchSession } from "./market-library-model";
import { countries, defaultScope, keyOf, scopeSchema, type Snapshot } from "./market-model";
import { libraryEndpoint, marketEndpoint, marketRequest } from "./use-market-workspace";

export type OpenResearch = { session: ResearchSession; userId: string; canEdit: boolean; local: boolean };
type Dialog =
  | { kind: "create" | "create-folder"; title: string }
  | { kind: "rename" | "rename-folder" | "duplicate" | "delete" | "delete-folder" | "upload"; title: string; item: ResearchSession | ResearchFolder }
  | { kind: "move"; title: string; ids: string[]; folder?: string | null };

const blank: ResearchCatalog = { folders: [], sessions: [] };
const dateKey = (date: Date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
  .map((part) => String(part).padStart(2, "0")).join("-");

export function MarketLibrary({ ar, visible, onOpen, onLegacy }: {
  ar: boolean; visible: boolean; onOpen: (research: OpenResearch) => void; onLegacy: () => void;
}) {
  const t = (fr: string, arabic: string) => ar ? arabic : fr;
  const locale = ar ? "ar" : "fr";
  const regions = new Intl.DisplayNames([locale], { type: "region" });
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const labelFolder = t("Dossier", "المجلد");
  const withoutFolder = t("Sans dossier", "بدون مجلد");
  const all = t("Tous", "الكل");
  const active = t("Actif", "نشط");
  const archived = t("Archivé", "مؤرشف");
  const [access, setAccess] = useState<LibraryAccess>();
  const [catalog, setCatalog] = useState<ResearchCatalog>(blank);
  const [localAvailable, setLocalAvailable] = useState(false);
  const [preferLocal, setPreferLocal] = useState(false);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [search, setSearch] = useState("");
  const [country, setCountry] = useState("");
  const [folderFilter, setFolderFilter] = useState("");
  const [status, setStatus] = useState("active");
  const [since, setSince] = useState("");
  const [until, setUntil] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [dialog, setDialog] = useState<Dialog>();
  const modal = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const local = Boolean(access && (!access.available || preferLocal));

  useEffect(() => {
    if (!visible) return;
    let current = true;
    async function load() {
      try {
        const next = await marketRequest<LibraryAccess>(libraryEndpoint);
        const useLocal = !next.available || preferLocal;
        let stored = blank;
        try { stored = await readLocalCatalog(next.userId); } catch (error) { if (useLocal) throw error; }
        if (!current) return;
        setAccess(next);
        setLocalAvailable(Boolean(stored.sessions.length || stored.folders.length));
        setCatalog(useLocal ? stored : next.available ? next : blank);
      } catch (error) {
        if (current) setError((error as Error).message);
      } finally {
        if (current) setLoading(false);
      }
    }
    void load();
    return () => { current = false; };
  }, [visible, reload, preferLocal]);

  useEffect(() => {
    if (dialog && !modal.current?.open) modal.current?.showModal();
  }, [dialog]);

  const folders = [...catalog.folders].sort((a, b) => a.name.localeCompare(b.name, locale));
  const folderNames = new Map(folders.map(({ id, name }) => [id, name]));
  const folderValue = folderNames.has(folderFilter) || folderFilter === "none" ? folderFilter : "";
  const query = keyOf(search);
  const rows = catalog.sessions.filter((session) => {
    const updated = dateKey(new Date(session.updated_at));
    return (!query || [session.name, session.country, regions.of(session.country), folderNames.get(session.folder_id ?? "")]
      .some((value) => value && keyOf(value).includes(query)))
      && (!country || session.country === country)
      && (!folderValue || (session.folder_id ?? "none") === folderValue)
      && (status === "all" || Boolean(session.archived_at) === (status === "archived"))
      && (!since || updated >= since) && (!until || updated <= until);
  }).sort((a, b) => b.updated_at.localeCompare(a.updated_at) || a.name.localeCompare(b.name, locale));
  const selectedIds = rows.filter(({ id }) => selected.includes(id)).map(({ id }) => id);
  const countryCodes = Array.from(new Set([...countries.map(([code]) => String(code)), ...catalog.sessions.map(({ country }) => country)]));
  const disabled = busy || loading || Boolean(error);
  const edit = Boolean(access?.canEdit);

  function show(next: Dialog) {
    setDialogError("");
    setDialog(next);
  }

  function open(session: ResearchSession) {
    if (!access) return;
    setLoading(true);
    onOpen({ session, userId: access.userId, canEdit: access.canEdit, local });
  }

  function refreshCatalog() {
    setLoading(true);
    setError("");
    setReload((count) => count + 1);
  }

  async function mutate(command: CatalogCommand, inDialog = false) {
    if (!access?.canEdit) return false;
    setBusy(true);
    try {
      if (local) await writeLocalLibrary(access.userId, command);
      else await marketRequest(libraryEndpoint, "PUT", command);
      setSelected([]);
      refreshCatalog();
      return true;
    } catch (error) {
      (inDialog ? setDialogError : setError)((error as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog || !access?.canEdit || busy) return;
    setDialogError("");
    const data = new FormData(event.currentTarget);
    const folder_id = String(data.get("folder") ?? "") || null;
    const name = researchName.safeParse(data.get("name"));
    const needsName = ["create", "create-folder", "rename", "rename-folder", "duplicate"].includes(dialog.kind);
    if (needsName && !name.success) {
      setDialogError(t("Saisissez un nom de 1 à 160 caractères.", "أدخل اسمًا من حرف واحد إلى 160 حرفًا."));
      return;
    }
    const value = name.data ?? "";
    let command: CatalogCommand;
    switch (dialog.kind) {
      case "create": {
        const scope = scopeSchema.parse(Object.fromEntries(data));
        setBusy(true);
        try {
          const content = data.has("copy") ? await marketRequest<Snapshot>(
            `${marketEndpoint}?${new URLSearchParams(scope)}`) : undefined;
          command = { action: "create", id: crypto.randomUUID(), name: value, scope, folder_id, content };
        } catch (error) {
          setDialogError((error as Error).message);
          return;
        } finally {
          setBusy(false);
        }
        break;
      }
      case "upload": {
        if (!access.available || !("country" in dialog.item)) return;
        setBusy(true);
        try {
          const { id, name, track, country, topic, archived_at } = dialog.item;
          const content = await readLocalSession(access.userId, id);
          await marketRequest(libraryEndpoint, "PUT", {
            action: "create", id: crypto.randomUUID(), name, scope: { track, country, topic }, folder_id, content,
            archived: Boolean(archived_at),
          });
          modal.current?.close();
          setPreferLocal(false);
          setStatus(archived_at ? "archived" : "active");
          setFolderFilter("");
          refreshCatalog();
        } catch (error) {
          setDialogError((error as Error).message);
        } finally {
          setBusy(false);
        }
        return;
      }
      case "create-folder":
        command = { action: dialog.kind, id: crypto.randomUUID(), name: value };
        break;
      case "rename":
      case "rename-folder":
        command = { action: dialog.kind, id: dialog.item.id, name: value };
        break;
      case "duplicate":
        command = { action: "duplicate", source: dialog.item.id, id: crypto.randomUUID(), name: value };
        break;
      case "move":
        command = { action: "move", ids: dialog.ids, folder_id };
        break;
      case "delete":
      case "delete-folder":
        command = { action: dialog.kind, id: dialog.item.id };
        break;
    }
    if (!await mutate(command, true)) return;
    modal.current?.close();
    if (command.action === "create" || command.action === "duplicate") {
      setStatus("active");
      setSearch("");
      setCountry("");
      setFolderFilter("");
      setSince("");
      setUntil("");
    }
  }

  const title = t("Bibliothèque des recherches", "مكتبة أبحاث السوق");
  const rename = t("Renommer", "إعادة التسمية");
  const remove = t("Supprimer", "حذف");
  const move = t("Déplacer", "نقل");
  const duplicate = t("Dupliquer", "تكرار");
  const upload = t("Copier dans Supabase", "النسخ إلى Supabase");
  const create = t("Nouvelle recherche", "بحث جديد");
  const createFolder = t("Nouveau dossier", "مجلد جديد");

  return <section className="market-panel" aria-label={title}>
    <div className="market-heading">
      <h2>{title}</h2>
      {access && !loading && !error && <p className="market-save" role="status"><Database size={15} aria-hidden />{local
        ? t("Enregistré sur cet appareil", "محفوظ على هذا الجهاز")
        : t("Synchronisé avec Supabase", "تمت المزامنة مع Supabase")}</p>}
    </div>
    <div className="market-actions">
      {edit && <>
        <Action className="market-action-primary" disabled={disabled} onClick={() => show({ kind: "create", title: create })}><Plus size={16} aria-hidden />{create}</Action>
        <Action disabled={disabled} onClick={() => show({ kind: "create-folder", title: createFolder })}><FolderPlus size={16} aria-hidden />{createFolder}</Action>
      </>}
      <Action disabled={busy} onClick={() => { setLoading(true); setError(""); onLegacy(); }}>
        {t("Espace par sélection · imports Chrome", "مساحة حسب الإعدادات · استيراد Chrome")}
      </Action>
      {access && !error && <Action disabled={disabled} onClick={refreshCatalog}>{t("Actualiser", "تحديث")}</Action>}
      {access?.available && (localAvailable || local) && <Action disabled={busy || loading} onClick={() => {
        setPreferLocal(!local);
        setSelected([]);
        setFolderFilter("");
        refreshCatalog();
      }}>{local ? t("Bibliothèque Supabase", "مكتبة Supabase") : t("Recherches sur cet appareil", "الأبحاث على هذا الجهاز")}</Action>}
    </div>
    {local && !access?.available && <p className="market-alert" role="status">{t(
      "La migration Supabase est en attente. Les recherches et dossiers de cette bibliothèque restent sur cet appareil.",
      "ترحيل Supabase قيد الانتظار. تبقى أبحاث هذه المكتبة ومجلداتها على هذا الجهاز.")}</p>}
    {loading && <p role="status">{t("Chargement des recherches…", "جارٍ تحميل الأبحاث…")}</p>}
    {error && <div className="market-alert" role="alert">{error} <Action disabled={loading} onClick={refreshCatalog}>{t("Réessayer", "إعادة المحاولة")}</Action></div>}
    {access && !error && <>
      <div className="market-controls market-library-filters">
        <label className="market-field">{t("Rechercher", "بحث")}<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <label className="market-field">{t("Pays", "البلد")}<select value={country} onChange={(event) => setCountry(event.target.value)}>
          <option value="">{all}</option>
          {countryCodes.map((code) => <option key={code} value={code}>{regions.of(code)} ({code})</option>)}
        </select></label>
        <label className="market-field">{labelFolder}<select value={folderValue} onChange={(event) => setFolderFilter(event.target.value)}>
          <option value="">{all}</option><option value="none">{withoutFolder}</option>
          {folders.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <label className="market-field">{t("Statut", "الحالة")}<select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="active">{t("Actives", "نشطة")}</option>
          <option value="archived">{t("Archivées", "مؤرشفة")}</option>
          <option value="all">{t("Toutes", "الكل")}</option>
        </select></label>
        <label className="market-field">{t("Mises à jour depuis le", "محدّثة من")}<input type="date" value={since} max={until || undefined} onChange={(event) => setSince(event.target.value)} /></label>
        <label className="market-field">{t("Mises à jour jusqu’au", "محدّثة حتى")}<input type="date" value={until} min={since || undefined} onChange={(event) => setUntil(event.target.value)} /></label>
      </div>
      {edit && folders.length > 0 && <details>
        <summary>{t("Gérer les dossiers", "إدارة المجلدات")}</summary>
        <ul className="market-library-folders">
          {folders.map((item) => <li key={item.id} className="market-actions">
            <Folder size={16} aria-hidden /><bdi>{item.name}</bdi>
            <Action disabled={disabled} onClick={() => show({ kind: "rename-folder", title: rename, item })}>{rename}</Action>
            <Action disabled={disabled} onClick={() => show({ kind: "delete-folder", title: remove, item })}>{remove}</Action>
          </li>)}
        </ul>
      </details>}
      {edit && selectedIds.length > 0 && <div className="market-actions">
        <Action disabled={disabled || selectedIds.length > 200} onClick={() => show({ kind: "move", title: move, ids: selectedIds })}>
          {t(`Déplacer la sélection (${selectedIds.length})`, `نقل الأبحاث المحددة (${selectedIds.length})`)}
        </Action>
        {selectedIds.length > 200 && <span>{t("Sélectionnez au plus 200 recherches par déplacement.", "حدّد 200 بحث كحد أقصى لكل عملية نقل.")}</span>}
        <Action onClick={() => setSelected([])}>{t("Effacer la sélection", "مسح التحديد")}</Action>
      </div>}
      {!loading && !rows.length && <p>{t("Aucune recherche pour ces filtres.", "لا توجد أبحاث تطابق هذه المرشحات.")}</p>}
      {rows.map((session) => <article className="market-record market-library-record" key={session.id}>
        <div className="market-heading">
          <div className="market-actions">
            {edit && <input type="checkbox" disabled={disabled} checked={selected.includes(session.id)}
              aria-label={t(`Sélectionner ${session.name}`, `تحديد ${session.name}`)}
              onChange={(event) => setSelected(event.target.checked ? [...selected, session.id] : selected.filter((id) => id !== session.id))} />}
            <h3><bdi>{session.name}</bdi></h3>
          </div>
          <span className="market-library-status" data-archived={Boolean(session.archived_at)}>
            {session.archived_at && <Archive size={14} aria-hidden />}{session.archived_at ? archived : active}
          </span>
        </div>
        <div className="market-actions market-muted">
          <span>{regions.of(session.country)} ({session.country})</span>
          <span>· <bdi>{folderNames.get(session.folder_id ?? "") ?? withoutFolder}</bdi></span>
          <span>· {t("Créée le", "أُنشئت في")} <time dateTime={session.created_at}>{dateFormat.format(new Date(session.created_at))}</time></span>
          <span>· {t("Modifiée le", "عُدّلت في")} <time dateTime={session.updated_at}>{dateFormat.format(new Date(session.updated_at))}</time></span>
        </div>
        <div className="market-actions">
          <Action disabled={disabled} onClick={() => open(session)}>{t("Ouvrir", "فتح")}</Action>
          {edit && <>
            <Action disabled={disabled} onClick={() => show({ kind: "rename", title: rename, item: session })}>{rename}</Action>
            <Action disabled={disabled} onClick={() => show({ kind: "duplicate", title: duplicate, item: session })}>{duplicate}</Action>
            <Action disabled={disabled} onClick={() => show({ kind: "move", title: move, ids: [session.id], folder: session.folder_id })}>{move}</Action>
            <Action disabled={disabled} onClick={() => void mutate({ action: "archive", id: session.id, archived: !session.archived_at })}>
              {session.archived_at ? t("Restaurer", "استعادة") : t("Archiver", "أرشفة")}
            </Action>
            {local && access?.available && <Action disabled={disabled} onClick={() => show({ kind: "upload", title: upload, item: session })}>{upload}</Action>}
            <Action disabled={disabled} onClick={() => show({ kind: "delete", title: remove, item: session })}>{remove}</Action>
          </>}
        </div>
      </article>)}
    </>}
    <dialog ref={modal} className="market-dialog" aria-labelledby={titleId} onClose={() => setDialog(undefined)}
      onCancel={(event) => { if (busy) event.preventDefault(); }}>
      {dialog && <form className="market-flow" onSubmit={(event) => void submit(event)}>
        <h2 id={titleId}>{dialog.title}</h2>
        <fieldset className="market-stage market-flow" disabled={busy}>
          {["create", "create-folder", "rename", "rename-folder", "duplicate"].includes(dialog.kind) && <label className="market-field">
            {t("Nom", "الاسم")}
            <input name="name" dir="auto" required maxLength={160}
              defaultValue={"item" in dialog ? dialog.kind === "duplicate"
                ? t(`Copie de ${dialog.item.name}`, `نسخة من ${dialog.item.name}`).slice(0, 160) : dialog.item.name : ""} />
          </label>}
          {dialog.kind === "create" && <>
            <label className="market-field">{t("Pays", "البلد")}<select name="country" defaultValue={country || defaultScope.country}>
              {countryCodes.map((code) => <option key={code} value={code}>{regions.of(code)} ({code})</option>)}
            </select></label>
            <label className="market-field">{t("Track", "المسار")}<select name="track" defaultValue={defaultScope.track}>
              <option value="24h">{t("Dernières 24 heures", "آخر 24 ساعة")}</option>
              <option value="7j">{t("7 derniers jours", "آخر 7 أيام")}</option>
            </select></label>
            <label className="market-field">{t("Mode thématique", "وضع الموضوع")}<select name="topic" defaultValue={defaultScope.topic}>
              <option value="teflook">TefLook</option><option value="mixed">{t("Mix e-commerce", "تجارة إلكترونية متنوعة")}</option>
            </select></label>
            <label className="market-actions"><input type="checkbox" name="copy" />
              {t("Copier les données Hunter existantes pour cette sélection", "نسخ بيانات Hunter الحالية لهذه الإعدادات")}
            </label>
          </>}
          {(dialog.kind === "create" || dialog.kind === "move" || dialog.kind === "upload") && <label className="market-field">
            {labelFolder}
            <select name="folder" defaultValue={dialog.kind === "move" ? dialog.folder ?? "" : dialog.kind === "create" && folderNames.has(folderValue) ? folderValue : ""}>
              <option value="">{withoutFolder}</option>
              {(dialog.kind === "upload" && access?.available ? access.folders : folders)
                .map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>}
          {(dialog.kind === "delete" || dialog.kind === "delete-folder") && <p>
            <bdi>{dialog.item.name}</bdi> · {dialog.kind === "delete-folder"
              ? t("Les recherches du dossier passeront dans « Sans dossier ».", "ستُنقل أبحاث هذا المجلد إلى «بدون مجلد».")
              : t("Cette recherche sera supprimée définitivement.", "سيُحذف هذا البحث نهائيًا.")}
          </p>}
          {dialogError && <p className="market-alert" role="alert">{dialogError}</p>}
          <div className="market-actions">
            <Action className="market-action-primary" type="submit">{dialog.kind === "create" || dialog.kind === "create-folder"
              ? t("Créer", "إنشاء") : dialog.title}</Action>
            <Action onClick={() => modal.current?.close()}>{t("Annuler", "إلغاء")}</Action>
          </div>
        </fieldset>
      </form>}
    </dialog>
  </section>;
}
