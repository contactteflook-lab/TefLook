"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Package, Search, Sparkles, X } from "lucide-react";
import type { AdminProduct } from "@/lib/cod-service";
import { cn } from "@/lib/utils";

function normalizeSearchText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export interface ProductComboboxProps {
  products: AdminProduct[];
  value: string;
  onChange: (productId: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  allowClear?: boolean;
  allOptionLabel?: string;
  className?: string;
  ariaLabel?: string;
}

export function ProductCombobox({
  products,
  value,
  onChange,
  placeholder = "Sélectionner un produit...",
  searchPlaceholder = "Rechercher un produit par nom...",
  allowClear = true,
  allOptionLabel,
  className,
  ariaLabel = "Sélectionner un produit",
}: ProductComboboxProps) {
  const popupId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === value) || null,
    [products, value]
  );

  const filteredProducts = useMemo(() => {
    const q = normalizeSearchText(query);
    if (!q) return products;
    return products.filter((p) => {
      const haystack = normalizeSearchText(
        `${p.title || ""} ${p.sku || ""} ${p.reference || ""} ${p.handle || ""}`
      );
      return haystack.includes(q);
    });
  }, [products, query]);

  const hasAllOption = Boolean(allOptionLabel && !query.trim());
  const totalNavigableCount =
    filteredProducts.length + (hasAllOption ? 1 : 0);

  // Close cleanly on outside click
  useEffect(() => {
    if (!isOpen) return;
    function handleOutsideMouseDown(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideMouseDown);
    return () =>
      document.removeEventListener("mousedown", handleOutsideMouseDown);
  }, [isOpen]);

  // Focus search input cleanly when opening
  useEffect(() => {
    if (isOpen) {
      setHighlightedIndex(0);
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
    } else {
      setQuery("");
    }
  }, [isOpen]);

  // Scroll highlighted item into view smoothly
  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const itemEl = listRef.current.querySelector(
      `[data-option-index="${highlightedIndex}"]`
    ) as HTMLElement | null;
    if (itemEl) {
      itemEl.scrollIntoView({ block: "nearest" });
    }
  }, [highlightedIndex, isOpen]);

  function handleSelectProduct(productId: string) {
    onChange(productId);
    setIsOpen(false);
  }

  function handleClear(e: React.MouseEvent) {
    e.stopPropagation();
    onChange("");
    setQuery("");
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (!isOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setIsOpen(true);
      }
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      setIsOpen(false);
      return;
    }

    if (totalNavigableCount === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % totalNavigableCount);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex(
        (prev) => (prev - 1 + totalNavigableCount) % totalNavigableCount
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (hasAllOption) {
        if (highlightedIndex === 0) {
          handleSelectProduct("");
          return;
        }
        const prod = filteredProducts[highlightedIndex - 1];
        if (prod) handleSelectProduct(prod.id);
      } else {
        const prod = filteredProducts[highlightedIndex];
        if (prod) handleSelectProduct(prod.id);
      }
    }
  }

  const selectedThumb = selectedProduct?.images?.[0];

  return (
    <div
      ref={containerRef}
      onKeyDown={handleKeyDown}
      className={cn("relative", className)}
    >
      {/* Combobox Trigger */}
      <div
        role="combobox"
        tabIndex={0}
        aria-expanded={isOpen}
        aria-controls={isOpen ? popupId : undefined}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        onClick={() => setIsOpen((prev) => !prev)}
        className={cn(
          "flex items-center justify-between gap-2 h-10 w-full rounded-xl border bg-card px-2.5 text-xs transition-all cursor-pointer select-none outline-none",
          isOpen
            ? "border-[#3D998A] ring-2 ring-[#3D998A]/15"
            : "border-border hover:border-[#3D998A]/60 focus-visible:border-[#3D998A]"
        )}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {selectedProduct ? (
            <>
              {selectedThumb ? (
                <img
                  src={selectedThumb}
                  alt=""
                  className="size-6 rounded-md object-cover border border-border shrink-0 bg-white"
                />
              ) : (
                <div className="size-6 rounded-md bg-[#3D998A]/12 text-[#3D998A] grid place-items-center shrink-0">
                  <Package size={13} />
                </div>
              )}
              <span className="font-semibold text-foreground truncate">
                {selectedProduct.title}
              </span>
              <span className="hidden sm:inline-block shrink-0 rounded-full bg-[#F3EFE6] px-2 py-0.5 text-[10px] font-bold text-[#1A3C34]/75 tabular-nums">
                {selectedProduct.priceMad} MAD
              </span>
            </>
          ) : (
            <span className="text-muted-foreground font-medium truncate flex items-center gap-1.5">
              <Package size={14} className="text-[#3D998A] shrink-0" />
              <span className="truncate">{placeholder}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {allowClear && value && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Réinitialiser la sélection"
              title="Effacer la sélection"
              className="grid size-6 place-items-center rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
            >
              <X size={13} />
            </button>
          )}
          <ChevronDown
            size={15}
            className={cn(
              "text-muted-foreground transition-transform duration-200",
              isOpen && "rotate-180 text-[#3D998A]"
            )}
          />
        </div>
      </div>

      {/* Dropdown Panel */}
      {isOpen && (
        <div
          id={popupId}
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-[70] md:min-w-[270px] rounded-2xl border border-[#3D998A]/25 bg-white shadow-2xl overflow-hidden animate-in fade-in slide-in-from-top-1 duration-150"
        >
          {/* Sticky Search Input */}
          <div className="p-2 border-b border-border bg-[#F9F8F6]">
            <div className="relative">
              <Search
                size={14}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#3D998A] pointer-events-none"
              />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlightedIndex(0);
                }}
                placeholder={searchPlaceholder}
                className="w-full h-9 pl-8 pr-7 rounded-xl border border-border bg-white text-xs text-[#1A3C34] outline-none focus:border-[#3D998A] placeholder:text-slate-400"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setHighlightedIndex(0);
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Effacer la recherche"
                  className="absolute right-2 top-1/2 -translate-y-1/2 grid size-5 place-items-center rounded-full text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>

          {/* Options List */}
          <div
            ref={listRef}
            className="max-h-64 overflow-y-auto py-1 divide-y divide-slate-100"
          >
            {hasAllOption && (
              <button
                type="button"
                role="option"
                data-option-index={0}
                aria-selected={value === ""}
                onMouseEnter={() => setHighlightedIndex(0)}
                onClick={() => handleSelectProduct("")}
                className={cn(
                  "w-full px-3 py-2.5 flex items-center justify-between gap-2 text-xs font-semibold text-left transition-colors cursor-pointer",
                  highlightedIndex === 0 ? "bg-[#F3EFE6]/70" : "hover:bg-[#F3EFE6]/40",
                  value === "" && "bg-[#3D998A]/10 text-[#2E7D70] font-bold"
                )}
              >
                <span>{allOptionLabel}</span>
                {value === "" && <Check size={14} className="text-[#3D998A]" />}
              </button>
            )}

            {filteredProducts.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-muted-foreground">
                Aucun produit trouvé
              </div>
            ) : (
              filteredProducts.map((prod, idx) => {
                const navIdx = hasAllOption ? idx + 1 : idx;
                const isSelected = prod.id === value;
                const isHighlighted = highlightedIndex === navIdx;
                const thumb = prod.images?.[0];
                const skuLabel = prod.sku || prod.reference;

                return (
                  <button
                    key={prod.id}
                    type="button"
                    role="option"
                    data-option-index={navIdx}
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightedIndex(navIdx)}
                    onClick={() => handleSelectProduct(prod.id)}
                    className={cn(
                      "w-full px-3 py-2 flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer",
                      isHighlighted
                        ? "bg-[#F3EFE6]/75"
                        : "hover:bg-[#F3EFE6]/45",
                      isSelected && "bg-[#3D998A]/10"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt=""
                          loading="lazy"
                          className="size-9 rounded-lg object-cover border border-border shrink-0 bg-white"
                        />
                      ) : (
                        <div className="size-9 rounded-lg bg-[#F3EFE6] text-[#3D998A] grid place-items-center shrink-0 border border-border/60">
                          <Package size={16} />
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <p
                          className={cn(
                            "text-xs truncate leading-snug",
                            isSelected
                              ? "font-bold text-[#2E7D70]"
                              : "font-semibold text-[#1A3C34]"
                          )}
                        >
                          {prod.title}
                        </p>
                        <div className="flex items-center gap-2 mt-0.5 text-[10px] text-slate-500">
                          <span className="font-bold text-[#F67D56] tabular-nums">
                            {prod.priceMad} MAD
                          </span>
                          {skuLabel && (
                            <span className="font-mono truncate max-w-[110px]">
                              • {skuLabel}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {isSelected && (
                      <Check size={14} className="shrink-0 text-[#3D998A]" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export interface ProductMultiSelectPickerProps {
  products: AdminProduct[];
  selectedIds: string[];
  applyToAll: boolean;
  onChange: (next: { selectedIds: string[]; applyToAll: boolean }) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  className?: string;
  ariaLabel?: string;
}

export function ProductMultiSelectPicker({
  products,
  selectedIds,
  applyToAll,
  onChange,
  placeholder = "Sélectionner des produits...",
  searchPlaceholder = "Rechercher un produit par nom...",
  className,
  ariaLabel = "Sélectionner un ou plusieurs produits",
}: ProductMultiSelectPickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");

  const filteredProducts = useMemo(() => {
    const q = normalizeSearchText(query);
    if (!q) return products;
    return products.filter((p) => {
      const haystack = normalizeSearchText(
        `${p.title || ""} ${p.sku || ""} ${p.reference || ""} ${p.handle || ""}`
      );
      return haystack.includes(q);
    });
  }, [products, query]);

  const showMasterOption = useMemo(() => {
    const q = normalizeSearchText(query);
    if (!q) return true;
    return (
      normalizeSearchText("Tous les produits (Appliquer à tout le catalogue)").includes(
        q
      ) || "catalogue".includes(q)
    );
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    function handleOutsideMouseDown(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
    } else {
      setQuery("");
    }
  }, [isOpen]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const singleProduct =
    !applyToAll && selectedIds.length === 1
      ? products.find((p) => p.id === selectedIds[0]) || null
      : null;

  function handleToggleMasterAll() {
    if (applyToAll) {
      onChange({ selectedIds: [], applyToAll: false });
    } else {
      onChange({ selectedIds: [], applyToAll: true });
    }
  }

  function handleToggleProduct(productId: string) {
    const nextIds = selectedSet.has(productId)
      ? selectedIds.filter((id) => id !== productId)
      : [...selectedIds, productId];
    onChange({ selectedIds: nextIds, applyToAll: false });
  }

  function handleClearAll(e?: React.MouseEvent) {
    e?.stopPropagation();
    onChange({ selectedIds: [], applyToAll: false });
  }

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      {/* Trigger Bar */}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        onClick={() => setIsOpen((prev) => !prev)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
            e.preventDefault();
            setIsOpen((prev) => !prev);
          }
        }}
        className={cn(
          "flex items-center justify-between gap-2 h-10 w-full rounded-xl border bg-background px-2.5 text-xs transition-all cursor-pointer select-none outline-none",
          isOpen
            ? "border-[#3D998A] ring-2 ring-[#3D998A]/15"
            : "border-border hover:border-[#3D998A]/60 focus-visible:border-[#3D998A]"
        )}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {applyToAll ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300 truncate">
              <Sparkles aria-hidden="true" size={15} strokeWidth={1.75} className="shrink-0" />
              <span className="truncate">Tous les produits</span>
            </span>
          ) : singleProduct ? (
            <>
              {singleProduct.images?.[0] ? (
                <img
                  src={singleProduct.images[0]}
                  alt=""
                  className="size-6 rounded-md object-cover border border-border shrink-0 bg-white"
                />
              ) : (
                <div className="size-6 rounded-md bg-[#3D998A]/12 text-[#3D998A] grid place-items-center shrink-0">
                  <Package size={13} />
                </div>
              )}
              <span className="font-semibold text-foreground truncate">
                {singleProduct.title}
              </span>
            </>
          ) : selectedIds.length > 1 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#3D998A]/15 border border-[#3D998A]/30 px-2.5 py-0.5 text-[11px] font-bold text-[#2E7D70] dark:text-[#63C7B6]">
              <Package size={12} className="shrink-0" />
              <span>{selectedIds.length} produits sélectionnés</span>
            </span>
          ) : (
            <span className="text-muted-foreground font-medium truncate flex items-center gap-1.5">
              <Package size={14} className="text-[#3D998A] shrink-0" />
              <span className="truncate">{placeholder}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {(applyToAll || selectedIds.length > 0) && (
            <button
              type="button"
              onClick={handleClearAll}
              aria-label="Tout désélectionner"
              title="Tout désélectionner"
              className="grid size-6 place-items-center rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
            >
              <X size={13} />
            </button>
          )}
          <ChevronDown
            size={15}
            className={cn(
              "text-muted-foreground transition-transform duration-200",
              isOpen && "rotate-180 text-[#3D998A]"
            )}
          />
        </div>
      </div>

      {/* Multi-Select Dropdown Panel */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="Sélection multiple de produits"
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-[70] md:min-w-[290px] rounded-2xl border border-[#3D998A]/30 bg-white shadow-2xl overflow-hidden animate-in fade-in slide-in-from-top-1 duration-150"
        >
          {/* Search Bar */}
          <div className="p-2 border-b border-border bg-[#F9F8F6] space-y-1.5">
            <div className="relative">
              <Search
                size={14}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#3D998A] pointer-events-none"
              />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full h-9 pl-8 pr-7 rounded-xl border border-border bg-white text-xs text-[#1A3C34] outline-none focus:border-[#3D998A] placeholder:text-slate-400"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Effacer la recherche"
                  className="absolute right-2 top-1/2 -translate-y-1/2 grid size-5 place-items-center rounded-full text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>

          {/* Master Option + Product Checkboxes */}
          <div className="max-h-60 overflow-y-auto py-1 divide-y divide-slate-100">
            {showMasterOption && (
              <button
                type="button"
                onClick={handleToggleMasterAll}
                className={cn(
                  "w-full px-3 py-2.5 flex items-center gap-2.5 text-left transition-colors cursor-pointer",
                  applyToAll
                    ? "bg-amber-50 hover:bg-amber-100/70"
                    : "bg-[#F3EFE6]/45 hover:bg-[#F3EFE6]/80"
                )}
              >
                <span
                  className={cn(
                    "grid size-4 shrink-0 place-items-center rounded border transition-colors",
                    applyToAll
                      ? "bg-amber-600 border-amber-600 text-white"
                      : "bg-white border-slate-300"
                  )}
                >
                  {applyToAll && <Check size={11} strokeWidth={3} />}
                </span>
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1A3C34] leading-snug">
                  <Sparkles aria-hidden="true" size={15} strokeWidth={1.75} className="shrink-0" />
                  Tous les produits (Appliquer à tout le catalogue)
                </span>
              </button>
            )}

            {filteredProducts.length === 0 ? (
              <div className="px-4 py-5 text-center text-xs text-muted-foreground">
                Aucun produit trouvé
              </div>
            ) : (
              filteredProducts.map((prod) => {
                const isChecked = !applyToAll && selectedSet.has(prod.id);
                const thumb = prod.images?.[0];
                const skuLabel = prod.sku || prod.reference;

                return (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => handleToggleProduct(prod.id)}
                    className={cn(
                      "w-full px-3 py-2 flex items-center gap-2.5 text-left transition-colors cursor-pointer",
                      isChecked
                        ? "bg-[#3D998A]/10"
                        : "hover:bg-[#F3EFE6]/45"
                    )}
                  >
                    <span
                      className={cn(
                        "grid size-4 shrink-0 place-items-center rounded border transition-colors",
                        isChecked
                          ? "bg-[#3D998A] border-[#3D998A] text-white"
                          : "bg-white border-slate-300"
                      )}
                    >
                      {isChecked && <Check size={11} strokeWidth={3} />}
                    </span>

                    {thumb ? (
                      <img
                        src={thumb}
                        alt=""
                        loading="lazy"
                        className="size-8 rounded-lg object-cover border border-border shrink-0 bg-white"
                      />
                    ) : (
                      <div className="size-8 rounded-lg bg-[#F3EFE6] text-[#3D998A] grid place-items-center shrink-0 border border-border/60">
                        <Package size={14} />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <p
                        className={cn(
                          "text-xs truncate leading-snug",
                          isChecked
                            ? "font-bold text-[#2E7D70]"
                            : "font-semibold text-[#1A3C34]"
                        )}
                      >
                        {prod.title}
                      </p>
                      <div className="flex items-center gap-2 text-[10px] text-slate-500">
                        <span className="font-bold text-[#F67D56] tabular-nums">
                          {prod.priceMad} MAD
                        </span>
                        {skuLabel && (
                          <span className="font-mono truncate max-w-[100px]">
                            • {skuLabel}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Sticky Footer with Count + Deselect + Done */}
          <div className="px-3 py-2 border-t border-border bg-[#F9F8F6] flex items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-[#1A3C34]/75">
              {applyToAll
                ? "Catalogue complet"
                : `${selectedIds.length} produit${selectedIds.length > 1 ? "s" : ""} sélectionné${selectedIds.length > 1 ? "s" : ""}`}
            </span>

            <div className="flex items-center gap-2">
              {(applyToAll || selectedIds.length > 0) && (
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="font-bold text-rose-600 hover:underline cursor-pointer"
                >
                  Tout désélectionner
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="rounded-lg bg-[#3D998A] text-white px-2.5 py-1 font-bold hover:bg-[#2E7D70] transition-colors cursor-pointer"
              >
                Valider
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

