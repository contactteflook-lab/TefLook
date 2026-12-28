"use client";

import { RESTORE_MAX_BYTES, RESTORE_MAX_ROWS } from "@/lib/data-transfer";

import { adminFetch } from "@/lib/admin-offline";
import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileUp,
  Info,
  Loader2,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  downloadCsvTemplate,
  ENTITY_LABELS,
  type ImportMode,
  parseUploadedTransferFile,
  type TransferEntity,
  type TransferValidationResult,
  validateImportDataset,
} from "@/lib/data-transfer";

const ALL_ENTITIES: TransferEntity[] = [
  "orders",
  "products",
  "reviews",
  "faqs",
  "newsletter",
];

const ENTITY_HINTS: Record<TransferEntity, string> = {
  orders:
    "Importez un fichier CSV/JSON de votre transporteur (Colis / Code, Statut livré ou retour, Note) pour mettre à jour les commandes COD en masse.",
  products:
    "Importez ou mettez à jour votre catalogue par SKU / ID (nom, prix MAD, prix barré, coût, stock, statut).",
  reviews:
    "Ajoutez des avis clients vérifiés en masse (produit par SKU/nom, auteur, note 1-5, titre, commentaire).",
  faqs:
    "Importez vos questions/réponses bilingues (FR / AR) par scope (global, homepage, product) et ordre d'affichage.",
  newsletter:
    "Ajoutez ou réactivez des abonnés newsletter par adresse email avec langue et source.",
};

export interface ImportResultSummary {
  entity: TransferEntity;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  errors?: string[];
}

interface DataImportPanelProps {
  lockedEntity?: TransferEntity;
  defaultEntity?: TransferEntity;
  allowedEntities?: TransferEntity[];
  onImported?: (summary: ImportResultSummary) => void;
  onClose?: () => void;
}

export function DataImportPanel({
  lockedEntity,
  defaultEntity = "orders",
  allowedEntities,
  onImported,
  onClose,
}: DataImportPanelProps) {
  const selectableEntities = useMemo(() => {
    if (lockedEntity) return [lockedEntity];
    if (allowedEntities && allowedEntities.length > 0) return allowedEntities;
    return ALL_ENTITIES;
  }, [allowedEntities, lockedEntity]);

  const [entity, setEntity] = useState<TransferEntity>(
    lockedEntity ?? (selectableEntities.includes(defaultEntity) ? defaultEntity : selectableEntities[0])
  );
  const [mode, setMode] = useState<ImportMode>(
    (lockedEntity ?? defaultEntity) === "orders" ? "upsert" : "insert_only"
  );
  const [dragActive, setDragActive] = useState(false);
  const [selectedFileName, setSelectedFileName] = useState<string>("");
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string>("");
  const [validation, setValidation] = useState<TransferValidationResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string>("");
  const [submitResult, setSubmitResult] = useState<ImportResultSummary | null>(null);
  const [confirmReady, setConfirmReady] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resetFileState = useCallback(() => {
    setSelectedFileName("");
    setParseError("");
    setValidation(null);
    setSubmitError("");
    setSubmitResult(null);
    setConfirmReady(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, []);

  const handleEntityChange = (next: TransferEntity) => {
    setEntity(next);
    setMode(next === "orders" ? "upsert" : "insert_only");
    resetFileState();
  };

  const processFile = useCallback(
    async (file: File) => {
      setParsing(true);
      setParseError("");
      setSubmitError("");
      setSubmitResult(null);
      setConfirmReady(false);
      setSelectedFileName(file.name);

      try {
        const rawRows = await parseUploadedTransferFile(file, entity);
        if (!rawRows || rawRows.length === 0) {
          setValidation(null);
          setParseError("Le fichier est vide ou ne contient aucune ligne exploitable.");
          return;
        }
        const result = validateImportDataset(entity, rawRows);
        setValidation(result);
      } catch (err) {
        setValidation(null);
        setParseError(
          err instanceof Error ? err.message : "Impossible de lire ce fichier CSV/JSON."
        );
      } finally {
        setParsing(false);
      }
    },
    [entity]
  );

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const handleImportSubmit = async () => {
    if (!validation || validation.validCount === 0) return;

    if (!confirmReady) {
      setConfirmReady(true);
      return;
    }

    setSubmitting(true);
    setSubmitError("");

    try {
      const validRows = validation.rows
        .filter((r) => r.valid)
        .map((r) => r.normalized);

      const encoder = new TextEncoder();
      const prefix = JSON.stringify({ entity, mode }).slice(0, -1) + ',"rows":[';
      const overhead = encoder.encode(prefix + "]}").length;
      const serialized = validRows.map((row) => {
        const json = JSON.stringify(row);
        const size = encoder.encode(json).length;
        if (size + overhead > RESTORE_MAX_BYTES) {
          throw new Error("Une ligne dépasse la taille maximale d’envoi (2 Mo).");
        }
        return { json, size };
      });
      const summary: ImportResultSummary = { entity, insertedCount: 0, updatedCount: 0, skippedCount: 0, errors: [] };
      for (let offset = 0; offset < serialized.length;) {
        const first = offset;
        const batch: string[] = [];
        let byteLength = overhead;
        for (; offset < serialized.length && batch.length < RESTORE_MAX_ROWS; offset++) {
          const { json, size } = serialized[offset];
          const extra = size + (batch.length ? 1 : 0);
          if (byteLength + extra > RESTORE_MAX_BYTES) break;
          byteLength += extra;
          batch.push(json);
        }

        let data;
        try {
          const res = await adminFetch("/api/admin/data-backup", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: prefix + batch.join(",") + "]}",
          });
          data = await res.json().catch(() => ({}));
          if (!res.ok || !data.success) {
            throw new Error(data.error || "Une erreur est survenue lors de l'importation.");
          }
        } catch (error) {
          if (first === 0) throw error;
          const message = error instanceof Error ? error.message : "Erreur réseau.";
          summary.errors?.push(`Import interrompu à la ligne ${first + 1} : ${message}`);
          break;
        }
        summary.insertedCount += Number(data.insertedCount || 0);
        summary.updatedCount += Number(data.updatedCount || 0);
        summary.skippedCount += Number(data.skippedCount || 0);
        if (Array.isArray(data.errors)) {
          for (const error of data.errors) {
            summary.errors?.push(String(error).replace(/^Ligne (\d+)/, (_, line) => `Ligne ${first + Number(line)}`));
          }
        }
      }
      setSubmitResult(summary);
      setConfirmReady(false);
      onImported?.(summary);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Erreur réseau lors de l'import."
      );
      setConfirmReady(false);
    } finally {
      setSubmitting(false);
    }
  };

  const previewRows = useMemo(() => {
    if (!validation) return [];
    return validation.rows.slice(0, 15);
  }, [validation]);

  return (
    <div className="space-y-4">
      {/* Entity selector & Template download */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gray-50/80 border border-gray-200/80 rounded-xl p-3.5">
        <div className="space-y-1 flex-1">
          {!lockedEntity && selectableEntities.length > 1 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {selectableEntities.map((key) => {
                const active = entity === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleEntityChange(key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? "bg-[#2A7B7B] text-white shadow-xs"
                        : "bg-white text-gray-700 border border-gray-200 hover:border-[#2A7B7B]/40"
                    }`}
                  >
                    {ENTITY_LABELS[key]}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#2A7B7B]/10 text-[#2A7B7B] text-xs font-bold">
                <FileSpreadsheet size={14} />
                {ENTITY_LABELS[entity]}
              </span>
            </div>
          )}
          <p className="text-xs text-gray-500 pt-1">{ENTITY_HINTS[entity]}</p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => downloadCsvTemplate(entity)}
          className="rounded-xl text-xs gap-1.5 shrink-0 border-gray-300 hover:bg-white cursor-pointer"
        >
          <Download size={14} />
          Modèle CSV ({ENTITY_LABELS[entity].split(" ")[0]})
        </Button>
      </div>

      {/* Mode Selection */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            setMode("insert_only");
            setConfirmReady(false);
          }}
          className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
            mode === "insert_only"
              ? "border-[#2A7B7B] bg-[#2A7B7B]/5 ring-1 ring-[#2A7B7B]/30"
              : "border-gray-200 bg-white hover:border-gray-300"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-900">
              Ajouter uniquement (Ignorer les doublons)
            </span>
            <span
              className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center ${
                mode === "insert_only" ? "border-[#2A7B7B]" : "border-gray-300"
              }`}
            >
              {mode === "insert_only" && (
                <span className="w-2 h-2 rounded-full bg-[#2A7B7B]" />
              )}
            </span>
          </div>
          <p className="text-[11px] text-gray-500 mt-1">
            {entity === "orders"
              ? "Ne modifie aucune commande existante (recommandé plutôt en mode Fusion pour statuts COD)."
              : "Insère uniquement les nouvelles lignes sans écraser les données déjà enregistrées."}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setMode("upsert");
            setConfirmReady(false);
          }}
          className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
            mode === "upsert"
              ? "border-[#2A7B7B] bg-[#2A7B7B]/5 ring-1 ring-[#2A7B7B]/30"
              : "border-gray-200 bg-white hover:border-gray-300"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-900">
              Mettre à jour / Fusionner
            </span>
            <span
              className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center ${
                mode === "upsert" ? "border-[#2A7B7B]" : "border-gray-300"
              }`}
            >
              {mode === "upsert" && (
                <span className="w-2 h-2 rounded-full bg-[#2A7B7B]" />
              )}
            </span>
          </div>
          <p className="text-[11px] text-gray-500 mt-1">
            {entity === "orders"
              ? "Met à jour les statuts transporteur (Livrée, Retour, Expédiée...) des commandes correspondantes."
              : "Met à jour les enregistrements existants (SKU / Email / ID) et ajoute les nouveaux."}
          </p>
        </button>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragActive(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragActive(false);
        }}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        className={`relative border-2 border-dashed rounded-2xl p-6 text-center transition-all cursor-pointer ${
          dragActive
            ? "border-[#2A7B7B] bg-[#2A7B7B]/5"
            : "border-gray-300 hover:border-[#2A7B7B]/60 bg-gray-50/40"
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.json,text/csv,application/json"
          onChange={handleFileInputChange}
          className="hidden"
        />
        <div className="flex flex-col items-center gap-2">
          <div className="w-11 h-11 rounded-2xl bg-[#2A7B7B]/10 text-[#2A7B7B] flex items-center justify-center">
            {parsing ? (
              <Loader2 size={20} className="animate-spin" />
            ) : (
              <Upload size={20} />
            )}
          </div>
          <div>
            <p className="text-sm font-semibold text-gray-800">
              {selectedFileName
                ? `Fichier chargé : ${selectedFileName}`
                : "Glissez-déposez un fichier .csv ou .json ici"}
            </p>
            <p className="text-xs text-gray-500 mt-0.5">
              Fichiers CSV d’Excel ou Google Sheets et sauvegardes JSON
            </p>
          </div>
          {selectedFileName && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                resetFileState();
              }}
              className="text-xs text-[#2A7B7B] hover:underline font-medium cursor-pointer"
            >
              Changer de fichier
            </button>
          )}
        </div>
      </div>

      {/* Parse Error */}
      {parseError && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-red-600" />
          <div>
            <p className="font-bold">Erreur de lecture du fichier</p>
            <p className="mt-0.5">{parseError}</p>
          </div>
        </div>
      )}

      {/* Validation Preview */}
      {validation && (
        <div className="border border-gray-200 rounded-2xl overflow-hidden bg-white">
          <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-gray-800">
                Aperçu avant import ({validation.totalRows} ligne
                {validation.totalRows > 1 ? "s" : ""})
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold">
                <CheckCircle2 size={12} />
                {validation.validCount} valide{validation.validCount > 1 ? "s" : ""}
              </span>
              {validation.invalidCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">
                  <AlertCircle size={12} />
                  {validation.invalidCount} ignorée
                  {validation.invalidCount > 1 ? "s" : ""}
                </span>
              )}
            </div>
            {validation.totalRows > 15 && (
              <span className="text-[11px] text-gray-500">
                Affichage des 15 premières lignes
              </span>
            )}
          </div>

          <div className="admin-scroll-region max-h-64" role="region" aria-label="Aperçu de l’import" tabIndex={0}>
            <table role="table" className="admin-responsive-table w-full text-left border-collapse text-xs">
              <thead role="rowgroup" className="bg-gray-50/90 sticky top-0 border-b border-gray-200">
                <tr role="row">
                  <th role="columnheader" className="px-3 py-2 font-semibold text-gray-600 w-10">#</th>
                  <th role="columnheader" className="px-3 py-2 font-semibold text-gray-600">Statut</th>
                  {validation.previewColumns.map((col) => (
                    <th role="columnheader" key={col.key} className="px-3 py-2 font-semibold text-gray-600">
                      {col.label}
                    </th>
                  ))}
                  <th role="columnheader" className="px-3 py-2 font-semibold text-gray-600">Validation</th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="divide-y divide-gray-100">
                {previewRows.map((row) => (
                  <tr role="row"
                    key={row.index}
                    className={row.valid ? "bg-white" : "bg-red-50/50"}
                  >
                    <td role="cell" data-label="Ligne" className="px-3 py-2 text-gray-400 font-mono">
                      {row.index + 1}
                    </td>
                    <td role="cell" data-label="Statut" className="px-3 py-2">
                      {row.valid ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 font-medium">
                          Prêt
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-red-100 text-red-700 font-medium">
                          Invalide
                        </span>
                      )}
                    </td>
                    {validation.previewColumns.map((col) => {
                      const val =
                        row.normalized[col.key] ?? row.raw[col.key] ?? "";
                      const display = Array.isArray(val)
                        ? val.join(", ")
                        : String(val);
                      return (
                        <td role="cell" data-label={col.label}
                          key={col.key}
                          className="px-3 py-2 text-gray-700 max-w-[180px] truncate"
                          title={display}
                        >
                          {display || <span className="text-gray-300">—</span>}
                        </td>
                      );
                    })}
                    <td role="cell" data-label="Validation" className="px-3 py-2 text-gray-500 max-w-[200px] truncate">
                      {row.error ? (
                        <span className="text-red-600 font-medium">{row.error}</span>
                      ) : (
                        <span className="text-emerald-700">OK</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Submit Error */}
      {submitError && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-red-600" />
          <div>
            <p className="font-bold">Importation interrompue</p>
            <p className="mt-0.5">{submitError}</p>
          </div>
        </div>
      )}

      {/* Success Summary */}
      {submitResult && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs space-y-2">
          <div className="flex items-center gap-2 font-bold text-sm text-emerald-800">
            <CheckCircle2 size={18} className="text-emerald-600" />
            Importation terminée avec succès
          </div>
          <div className="flex flex-wrap gap-3 text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-white border border-emerald-200 font-semibold">
              Ajoutés : {submitResult.insertedCount}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white border border-emerald-200 font-semibold">
              Mis à jour : {submitResult.updatedCount}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white border border-emerald-200 font-semibold">
              Ignorés : {submitResult.skippedCount}
            </span>
          </div>
          {submitResult.errors && submitResult.errors.length > 0 && (
            <div className="mt-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 space-y-1">
              <p className="font-semibold">
                Remarques ({submitResult.errors.length}) :
              </p>
              <ul className="list-disc pl-4 space-y-0.5 max-h-24 overflow-y-auto">
                {submitResult.errors.slice(0, 8).map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Confirmation Notice before Final Write */}
      {confirmReady && validation && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs">
          <ShieldCheck size={17} className="shrink-0 mt-0.5 text-amber-600" />
          <div className="flex-1">
            <p className="font-bold">
              Confirmer l&apos;importation de {validation.validCount} ligne
              {validation.validCount > 1 ? "s" : ""} ?
            </p>
            <p className="mt-0.5 text-amber-800">
              Mode sélectionné :{" "}
              <span className="font-semibold">
                {mode === "upsert"
                  ? "Mettre à jour / Fusionner"
                  : "Ajouter uniquement (Ignorer les doublons)"}
              </span>
              . Cliquez à nouveau sur &quot;Confirmer l&apos;import&quot; pour exécuter.
            </p>
          </div>
        </div>
      )}

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-100">
        <div className="flex items-center gap-1.5 text-[11px] text-gray-500">
          <Info size={13} className="text-[#2A7B7B]" />
          <span>Les textes en arabe et en français sont conservés</span>
        </div>

        <div className="flex items-center gap-2">
          {onClose && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              className="rounded-xl text-xs cursor-pointer"
            >
              Fermer
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            disabled={
              !validation || validation.validCount === 0 || submitting
            }
            onClick={() => void handleImportSubmit()}
            className={`rounded-xl text-xs gap-1.5 text-white cursor-pointer ${
              confirmReady
                ? "bg-amber-600 hover:bg-amber-700"
                : "bg-[#2A7B7B] hover:bg-[#236666]"
            }`}
          >
            {submitting ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                Importation...
              </>
            ) : confirmReady ? (
              <>
                <ShieldCheck size={14} />
                Confirmer l&apos;import ({validation?.validCount ?? 0})
              </>
            ) : (
              <>
                <FileUp size={14} />
                Importer ({validation?.validCount ?? 0} valide
                {(validation?.validCount ?? 0) > 1 ? "s" : ""})
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

export interface DataImportModalProps extends DataImportPanelProps {
  open: boolean;
  onClose: () => void;
}

export function DataImportModal({
  open,
  onClose,
  lockedEntity,
  defaultEntity,
  allowedEntities,
  onImported,
}: DataImportModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-2xl border border-gray-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 bg-white border-b border-gray-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#2A7B7B]/10 text-[#2A7B7B] flex items-center justify-center">
              <FileUp size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">
                Importer des données ({lockedEntity ? ENTITY_LABELS[lockedEntity] : "CSV / JSON"})
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
            aria-label="Fermer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5">
          <DataImportPanel
            lockedEntity={lockedEntity}
            defaultEntity={defaultEntity}
            allowedEntities={allowedEntities}
            onImported={onImported}
            onClose={onClose}
          />
        </div>
      </div>
    </div>
  );
}
