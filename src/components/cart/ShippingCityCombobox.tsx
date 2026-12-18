"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, MapPin, PlusCircle, X } from "lucide-react";
import {
  calculateShippingFee,
  type ShippingSettings,
} from "@/lib/site-settings";
import { cn } from "@/lib/utils";

export interface ShippingCityComboboxProps {
  inputId: string;
  value: string;
  onChange: (cityValue: string, isCustomOther: boolean) => void;
  shippingSettings: ShippingSettings;
  subtotalAfterDiscount: number;
  required?: boolean;
  isAr?: boolean;
  placeholder?: string;
  addonIcon?: React.ReactNode;
  splitGroupClass: string;
  addonBoxClass: string;
  isOtherSelected: boolean;
  onOtherSelectedChange: (isOther: boolean) => void;
}

function normalizeSearchToken(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function ShippingCityCombobox({
  inputId,
  value,
  onChange,
  shippingSettings,
  subtotalAfterDiscount,
  required = true,
  isAr = false,
  placeholder,
  addonIcon,
  splitGroupClass,
  addonBoxClass,
  isOtherSelected,
  onOtherSelectedChange,
}: ShippingCityComboboxProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const customCityInputRef = useRef<HTMLInputElement>(null);
  const listboxId = `${inputId}-options`;
  const customCityId = `${inputId}-custom`;

  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState(value || "");
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  // Deduplicate admin-configured city_rates cleanly while preserving order
  const configuredCities = useMemo(() => {
    const seen = new Set<string>();
    const list: { city: string; fee: number }[] = [];
    for (const item of shippingSettings.city_rates || []) {
      const cleanName = item.city.trim();
      const token = normalizeSearchToken(cleanName);
      if (!cleanName || seen.has(token)) continue;
      seen.add(token);
      list.push({ city: cleanName, fee: item.fee });
    }
    return list;
  }, [shippingSettings.city_rates]);

  // Keep search input text synced when value changes externally (unless user selected Other)
  useEffect(() => {
    if (!isOtherSelected && !isOpen) {
      setSearchQuery(value);
    }
  }, [value, isOtherSelected, isOpen]);

  // Close dropdown cleanly on click outside
  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        if (!isOtherSelected) {
          setSearchQuery(value);
        }
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [isOtherSelected, value]);

  // Filter cities when user types (if input matches currently selected city, show full list on open)
  const effectiveQuery = useMemo(() => {
    const q = normalizeSearchToken(searchQuery);
    if (!isOtherSelected && q && q === normalizeSearchToken(value)) {
      return "";
    }
    return q;
  }, [searchQuery, isOtherSelected, value]);

  const filteredCities = useMemo(() => {
    if (!effectiveQuery) return configuredCities;
    return configuredCities.filter((item) =>
      normalizeSearchToken(item.city).includes(effectiveQuery)
    );
  }, [configuredCities, effectiveQuery]);

  // Calculate effective fee label for a city or standard fallback
  function formatFeeBadge(cityName?: string) {
    const calc = calculateShippingFee(
      subtotalAfterDiscount,
      shippingSettings,
      cityName
    );
    if (calc.isFree || calc.fee <= 0) {
      return {
        label: isAr ? "مجاني" : "Gratuite",
        isFree: true,
      };
    }
    return {
      label: `${calc.fee} MAD`,
      isFree: false,
    };
  }

  const standardFeeBadge = formatFeeBadge(undefined);

  // Total selectable options = filteredCities.length + 1 ("Autre ville")
  const totalOptionsCount = filteredCities.length + 1;

  function handleSelectConfiguredCity(cityName: string) {
    onOtherSelectedChange(false);
    setSearchQuery(cityName);
    onChange(cityName, false);
    setIsOpen(false);
  }

  function handleSelectOtherCity() {
    const typedHint =
      !isOtherSelected &&
      searchQuery.trim() &&
      normalizeSearchToken(searchQuery) !== normalizeSearchToken(value)
        ? searchQuery.trim()
        : isOtherSelected
          ? value
          : "";

    onOtherSelectedChange(true);
    setSearchQuery(
      isAr ? "مدينة أخرى (غير مدرجة)" : "Autre ville (non listée)"
    );
    onChange(typedHint, true);
    setIsOpen(false);

    requestAnimationFrame(() => {
      customCityInputRef.current?.focus();
    });
  }

  function handleClearSelection(e: React.MouseEvent) {
    e.stopPropagation();
    onOtherSelectedChange(false);
    setSearchQuery("");
    onChange("", false);
    setIsOpen(true);
    setHighlightedIndex(0);
    searchInputRef.current?.focus();
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!isOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      setIsOpen(true);
      setHighlightedIndex(0);
      return;
    }

    if (!isOpen) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % totalOptionsCount);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex(
        (prev) => (prev - 1 + totalOptionsCount) % totalOptionsCount
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (highlightedIndex >= 0 && highlightedIndex < filteredCities.length) {
        handleSelectConfiguredCity(filteredCities[highlightedIndex].city);
      } else {
        handleSelectOtherCity();
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setIsOpen(false);
      if (!isOtherSelected) {
        setSearchQuery(value);
      }
    }
  }

  const otherCityTitle = isAr
    ? "مدينة أخرى (غير مدرجة)"
    : "Autre ville (non listée)";

  return (
    <div ref={containerRef} className="relative space-y-2" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setIsOpen(false);
    }}>
      {/* Main Searchable City Combobox */}
      <div
        className={cn(
          splitGroupClass,
          isOpen && "border-[#4B9393] ring-2 ring-[#4B9393]/15"
        )}
      >
        <div className={addonBoxClass}>
          {addonIcon ?? <MapPin size={16} />}
        </div>

        <input
          ref={searchInputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          aria-controls={isOpen ? listboxId : undefined}
          aria-activedescendant={isOpen ? `${listboxId}-${highlightedIndex}` : undefined}
          required={required && !isOtherSelected}
          placeholder={
            placeholder ||
            (isAr ? "ابحث عن مدينتك أو اخترها..." : "Rechercher ou choisir votre ville...")
          }
          value={isOtherSelected && !isOpen ? otherCityTitle : searchQuery}
          onFocus={() => {
            if (isOtherSelected) {
              setSearchQuery("");
            }
            setIsOpen(true);
            setHighlightedIndex(0);
          }}
          onChange={(e) => {
            const nextText = e.target.value;
            if (isOtherSelected) {
              onOtherSelectedChange(false);
            }
            setSearchQuery(nextText);
            const exactMatch = configuredCities.find(
              (c) =>
                normalizeSearchToken(c.city) === normalizeSearchToken(nextText)
            );
            if (exactMatch) {
              onChange(exactMatch.city, false);
            } else if (!nextText.trim()) {
              onChange("", false);
            }
            setIsOpen(true);
            setHighlightedIndex(0);
          }}
          onKeyDown={handleKeyDown}
          className={cn(
            "flex-1 min-w-0 h-11 px-3.5 text-sm bg-transparent outline-none placeholder:text-[#1A3C34]/40",
            isOtherSelected && !isOpen
              ? "text-[#4B9393] font-semibold"
              : "text-[#1A3C34]"
          )}
        />

        {(searchQuery || value || isOtherSelected) && (
          <button
            type="button"
            onClick={handleClearSelection}
            aria-label={isAr ? "مسح" : "Effacer la ville"}
            className="grid size-7 mr-1 shrink-0 place-items-center rounded-full text-[#1A3C34]/45 hover:text-[#1A3C34] hover:bg-[#F3EFE6] transition-colors cursor-pointer"
          >
            <X size={14} />
          </button>
        )}

        <button
          type="button"
          tabIndex={-1}
          onClick={() => {
            setIsOpen((prev) => !prev);
            if (!isOpen) {
              searchInputRef.current?.focus();
            }
          }}
          aria-label={isAr ? "فتح قائمة المدن" : "Afficher les villes"}
          className="grid size-9 mr-1 shrink-0 place-items-center rounded-lg text-[#1A3C34]/60 hover:text-[#4B9393] transition-colors cursor-pointer"
        >
          <ChevronDown
            size={16}
            className={cn("transition-transform duration-200", isOpen && "rotate-180")}
          />
        </button>
      </div>

      {/* Searchable Dropdown Menu */}
      {isOpen && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={isAr ? "المدن" : "Villes"}
          className="absolute left-0 right-0 top-[calc(100%+4px)] z-50 max-h-64 overflow-y-auto rounded-xl border border-[#4B9393]/25 bg-white shadow-xl py-1.5 animate-in fade-in slide-in-from-top-1 duration-150"
        >
          {filteredCities.length > 0 ? (
            filteredCities.map((item, idx) => {
              const feeInfo = formatFeeBadge(item.city);
              const isSelected =
                !isOtherSelected &&
                normalizeSearchToken(value) === normalizeSearchToken(item.city);
              const isHighlighted = highlightedIndex === idx;

              return (
                <button
                  key={item.city}
                  type="button"
                  role="option"
                  id={`${listboxId}-${idx}`}
                  tabIndex={-1}
                  aria-selected={isSelected}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleSelectConfiguredCity(item.city)}
                  className={cn(
                    "w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs sm:text-sm transition-colors cursor-pointer text-start",
                    isHighlighted ? "bg-[#F3EFE6]/75" : "hover:bg-[#F3EFE6]/50",
                    isSelected && "bg-[#4B9393]/10 font-bold text-[#1A3C34]"
                  )}
                >
                  <span className="flex items-center gap-2 min-w-0 truncate">
                    <MapPin
                      size={14}
                      className={cn(
                        "shrink-0",
                        isSelected ? "text-[#4B9393]" : "text-[#1A3C34]/45"
                      )}
                    />
                    <span className="truncate text-[#1A3C34]">{item.city}</span>
                    {isSelected && (
                      <Check size={13} className="shrink-0 text-[#4B9393]" />
                    )}
                  </span>

                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums",
                      feeInfo.isFree
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : "bg-[#F3EFE6] text-[#1A3C34]/80 border border-[#4B9393]/15"
                    )}
                  >
                    {feeInfo.label}
                  </span>
                </button>
              );
            })
          ) : (
            <div className="px-3.5 py-2.5 text-xs text-[#1A3C34]/65">
              {configuredCities.length === 0
                ? isAr
                  ? "لا توجد مدن محددة حالياً — اختر « مدينة أخرى » أدناه."
                  : "Aucune ville spécifique configurée — sélectionnez « Autre ville » ci-dessous."
                : isAr
                  ? `لم يتم العثور على « ${searchQuery} » — اختر « مدينة أخرى » لإدخالها.`
                  : `Aucune ville trouvée pour « ${searchQuery} » — choisissez « Autre ville » ci-dessous.`}
            </div>
          )}

          {/* Always visible "Autre ville (non listée)" option at bottom */}
          <div className="mt-1 pt-1 border-t border-[#4B9393]/15">
            <button
              type="button"
              role="option"
              id={`${listboxId}-${filteredCities.length}`}
              tabIndex={-1}
              aria-selected={isOtherSelected}
              onMouseEnter={() => setHighlightedIndex(filteredCities.length)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleSelectOtherCity}
              className={cn(
                "w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs sm:text-sm transition-colors cursor-pointer text-start",
                highlightedIndex === filteredCities.length
                  ? "bg-[#F67D56]/10"
                  : "hover:bg-[#F3EFE6]/60",
                isOtherSelected && "bg-[#F67D56]/10 font-bold"
              )}
            >
              <span className="flex items-center gap-2 min-w-0 font-semibold text-[#F67D56]">
                <PlusCircle size={14} className="shrink-0" />
                <span className="truncate">{otherCityTitle}</span>
              </span>

              <span
                className={cn(
                  "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums",
                  standardFeeBadge.isFree
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    : "bg-[#F3EFE6] text-[#1A3C34]/80 border border-[#4B9393]/15"
                )}
              >
                {standardFeeBadge.label}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Custom City Text Input revealed when "Autre ville" is selected */}
      {isOtherSelected && (
        <div className="pt-1 space-y-1.5 animate-in fade-in slide-in-from-top-1 duration-200">
          <label
            htmlFor={customCityId}
            className="block text-xs font-bold text-[#1A3C34]"
          >
            {isAr
              ? "حدد اسم مدينتك *"
              : "Précisez le nom de votre ville *"}
          </label>
          <div className={splitGroupClass}>
            <div className={addonBoxClass}>
              <MapPin size={16} />
            </div>
            <input
              ref={customCityInputRef}
              id={customCityId}
              type="text"
              required={required}
              value={value}
              onChange={(e) => onChange(e.target.value, true)}
              placeholder={
                isAr
                  ? "مثال: تازة، الحسيمة، ورزازات..."
                  : "Ex: Taza, Al Hoceïma, Ouarzazate..."
              }
              className="flex-1 min-w-0 h-11 px-3.5 text-sm text-[#1A3C34] bg-transparent outline-none placeholder:text-[#1A3C34]/40"
            />
          </div>
        </div>
      )}
    </div>
  );
}
