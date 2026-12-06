"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { CornerDownLeft, Delete, Keyboard, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/utils";

const ARABIC_LETTER_ROWS: string[][] = [
  ["ض", "ص", "ث", "ق", "ف", "غ", "ع", "ه", "خ", "ح", "ج", "د"],
  ["ش", "س", "ي", "ب", "ل", "ا", "ت", "ن", "م", "ك", "ط"],
  ["ئ", "ء", "ؤ", "ر", "لا", "ى", "ة", "و", "ز", "ظ"],
];

const ARABIC_EXTRA_HAMZA_KEYS = ["أ", "إ", "آ"];

const NUMBER_AND_PUNCT_KEYS = [
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "0",
  "؟",
  "،",
  "؛",
];

const DIACRITICS_KEYS = ["َ", "ُ", "ِ", "ً", "ٌ", "ٍ", "ّ", "ْ"];

const LATIN_TO_ARABIC_MAP: Record<string, string> = {
  a: "ا",
  A: "أ",
  b: "ب",
  B: "ب",
  c: "ش",
  C: "ش",
  d: "د",
  D: "ض",
  e: "ه",
  E: "ع",
  f: "ف",
  F: "ف",
  g: "غ",
  G: "غ",
  h: "ح",
  H: "ه",
  i: "ي",
  I: "إ",
  j: "ج",
  J: "ج",
  k: "ك",
  K: "خ",
  l: "ل",
  L: "ل",
  m: "م",
  M: "م",
  n: "ن",
  N: "ن",
  o: "و",
  O: "آ",
  p: "ب",
  P: "ب",
  q: "ق",
  Q: "ق",
  r: "ر",
  R: "ر",
  s: "س",
  S: "ص",
  t: "ت",
  T: "ط",
  u: "و",
  U: "ؤ",
  v: "ف",
  V: "ف",
  w: "و",
  W: "ؤ",
  x: "خ",
  X: "خ",
  y: "ي",
  Y: "ى",
  z: "ز",
  Z: "ظ",
  "'": "ء",
  "`": "ئ",
  "~": "ة",
  "?": "؟",
  ",": "،",
  ";": "؛",
  "é": "ي",
  "è": "ه",
  "à": "أ",
  "ç": "ش",
};

const AUTO_OPEN_STORAGE_KEY = "teflook_arabic_kbd_auto_open";
const PHYSICAL_MAP_STORAGE_KEY = "teflook_arabic_kbd_physical_map";

type EditableElement = HTMLInputElement | HTMLTextAreaElement;

function isArabicEditableElement(el: EventTarget | null): el is EditableElement {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) {
    if (el.readOnly || el.disabled) return false;
  } else if (el instanceof HTMLInputElement) {
    if (el.readOnly || el.disabled) return false;
    const type = (el.type || "text").toLowerCase();
    if (!["text", "search", "url", ""].includes(type)) return false;
  } else {
    return false;
  }

  return (
    el.getAttribute("dir") === "rtl" ||
    el.getAttribute("lang") === "ar" ||
    el.dataset.arabic === "true"
  );
}

function resolveFieldLabel(el: EditableElement): string {
  const aria = el.getAttribute("aria-label")?.trim();
  if (aria) return aria;
  const placeholder = el.getAttribute("placeholder")?.trim();
  if (placeholder) return placeholder;
  if (el.id) {
    const labelEl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (labelEl?.textContent?.trim()) return labelEl.textContent.trim();
  }
  const wrapperLabel = el.closest("div")?.querySelector("label")?.textContent?.trim();
  if (wrapperLabel) return wrapperLabel;
  return "Champ Arabe (عربي)";
}

/**
 * Triggers native DOM value setter + input event so React controlled inputs/textareas
 * synchronize state cleanly when inserting or deleting characters programmatically.
 */
function mutateElementValue(
  el: EditableElement,
  compute: (
    current: string,
    start: number,
    end: number
  ) => { nextValue: string; nextCursor: number }
) {
  const current = el.value ?? "";
  const start =
    typeof el.selectionStart === "number" ? el.selectionStart : current.length;
  const end =
    typeof el.selectionEnd === "number" ? el.selectionEnd : current.length;

  const { nextValue, nextCursor } = compute(current, start, end);

  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const nativeSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set;

  if (nativeSetter) {
    nativeSetter.call(el, nextValue);
  } else {
    el.value = nextValue;
  }

  el.dispatchEvent(new Event("input", { bubbles: true }));

  requestAnimationFrame(() => {
    try {
      el.focus({ preventScroll: true });
      el.setSelectionRange(nextCursor, nextCursor);
    } catch {}
  });
}

interface ArabicKeyboardContextValue {
  isOpen: boolean;
  autoOpenOnFocus: boolean;
  physicalMapEnabled: boolean;
  activeElement: EditableElement | null;
  activeLabel: string;
  openForElement: (el?: EditableElement | null) => void;
  toggleForElement: (el?: EditableElement | null) => void;
  closeKeyboard: () => void;
  setAutoOpenOnFocus: (enabled: boolean) => void;
  setPhysicalMapEnabled: (enabled: boolean) => void;
}

const ArabicKeyboardContext = createContext<ArabicKeyboardContextValue | null>(null);

export function useArabicKeyboard() {
  return useContext(ArabicKeyboardContext);
}

export function ArabicKeyboardProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [autoOpenOnFocus, setAutoOpenOnFocusState] = useState(true);
  const [physicalMapEnabled, setPhysicalMapEnabledState] = useState(false);
  const [showExtras, setShowExtras] = useState(true);
  const [activeLabel, setActiveLabel] = useState("Champ Arabe (عربي)");
  const [isTextareaActive, setIsTextareaActive] = useState(false);

  const activeElementRef = useRef<EditableElement | null>(null);
  const [activeElementState, setActiveElementState] = useState<EditableElement | null>(null);

  useEffect(() => {
    try {
      const savedAuto = localStorage.getItem(AUTO_OPEN_STORAGE_KEY);
      if (savedAuto !== null) setAutoOpenOnFocusState(savedAuto !== "false");
      const savedPhys = localStorage.getItem(PHYSICAL_MAP_STORAGE_KEY);
      if (savedPhys !== null) setPhysicalMapEnabledState(savedPhys === "true");
    } catch {}
  }, []);

  const setAutoOpenOnFocus = useCallback((enabled: boolean) => {
    setAutoOpenOnFocusState(enabled);
    try {
      localStorage.setItem(AUTO_OPEN_STORAGE_KEY, String(enabled));
    } catch {}
  }, []);

  const setPhysicalMapEnabled = useCallback((enabled: boolean) => {
    setPhysicalMapEnabledState(enabled);
    try {
      localStorage.setItem(PHYSICAL_MAP_STORAGE_KEY, String(enabled));
    } catch {}
  }, []);

  const activateTarget = useCallback((el: EditableElement) => {
    activeElementRef.current = el;
    setActiveElementState(el);
    setActiveLabel(resolveFieldLabel(el));
    setIsTextareaActive(el instanceof HTMLTextAreaElement);
  }, []);

  const openForElement = useCallback(
    (el?: EditableElement | null) => {
      const target = el ?? activeElementRef.current;
      if (target) {
        activateTarget(target);
        requestAnimationFrame(() => {
          try {
            target.focus({ preventScroll: true });
            const rect = target.getBoundingClientRect();
            if (rect.bottom > window.innerHeight - 245) {
              target.scrollIntoView({ block: "center", behavior: "smooth" });
            }
          } catch {}
        });
      }
      setIsOpen(true);
    },
    [activateTarget]
  );

  const closeKeyboard = useCallback(() => {
    setIsOpen(false);
  }, []);

  const toggleForElement = useCallback(
    (el?: EditableElement | null) => {
      if (isOpen && (!el || activeElementRef.current === el)) {
        closeKeyboard();
        return;
      }
      openForElement(el);
    },
    [isOpen, closeKeyboard, openForElement]
  );

  // Global focusin listener: detect any Arabic input/textarea anywhere in Admin
  useEffect(() => {
    function handleFocusIn(e: FocusEvent) {
      if (!isArabicEditableElement(e.target)) return;
      const el = e.target;
      activateTarget(el);
      if (autoOpenOnFocus) {
        setIsOpen(true);
        requestAnimationFrame(() => {
          try {
            const rect = el.getBoundingClientRect();
            if (rect.bottom > window.innerHeight - 250) {
              el.scrollIntoView({ block: "center", behavior: "smooth" });
            }
          } catch {}
        });
      }
    }

    document.addEventListener("focusin", handleFocusIn, true);
    return () => document.removeEventListener("focusin", handleFocusIn, true);
  }, [activateTarget, autoOpenOnFocus]);

  // Global Escape handler to collapse docked keyboard
  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  // Physical keyboard Latin -> Arabic mapping when enabled on an Arabic field
  useEffect(() => {
    if (!physicalMapEnabled) return;

    function handlePhysicalKeyDown(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = document.activeElement;
      if (!isArabicEditableElement(target)) return;
      if (e.key.length !== 1) return;

      const mapped = LATIN_TO_ARABIC_MAP[e.key];
      if (!mapped) return;

      e.preventDefault();
      activateTarget(target);
      mutateElementValue(target, (current, start, end) => ({
        nextValue: current.slice(0, start) + mapped + current.slice(end),
        nextCursor: start + mapped.length,
      }));
    }

    document.addEventListener("keydown", handlePhysicalKeyDown);
    return () => document.removeEventListener("keydown", handlePhysicalKeyDown);
  }, [physicalMapEnabled, activateTarget]);

  function handleInsertText(text: string) {
    const el =
      activeElementRef.current ||
      (isArabicEditableElement(document.activeElement)
        ? document.activeElement
        : null);
    if (!el || !el.isConnected) return;

    mutateElementValue(el, (current, start, end) => ({
      nextValue: current.slice(0, start) + text + current.slice(end),
      nextCursor: start + text.length,
    }));
  }

  function handleBackspace() {
    const el =
      activeElementRef.current ||
      (isArabicEditableElement(document.activeElement)
        ? document.activeElement
        : null);
    if (!el || !el.isConnected) return;

    mutateElementValue(el, (current, start, end) => {
      if (start !== end) {
        return {
          nextValue: current.slice(0, start) + current.slice(end),
          nextCursor: start,
        };
      }
      if (start <= 0) {
        return { nextValue: current, nextCursor: 0 };
      }
      return {
        nextValue: current.slice(0, start - 1) + current.slice(end),
        nextCursor: start - 1,
      };
    });
  }

  return (
    <ArabicKeyboardContext.Provider
      value={{
        isOpen,
        autoOpenOnFocus,
        physicalMapEnabled,
        activeElement: activeElementState,
        activeLabel,
        openForElement,
        toggleForElement,
        closeKeyboard,
        setAutoOpenOnFocus,
        setPhysicalMapEnabled,
      }}
    >
      {children}

      {isOpen && (
        <div
          role="region"
          aria-label="Clavier Arabe Virtuel"
          onMouseDown={(e) => e.preventDefault()}
          className="fixed bottom-3 left-1/2 -translate-x-1/2 z-[85] w-[min(calc(100vw-1rem),780px)] rounded-2xl border-2 border-[#2A7B7B]/40 bg-[#FBF9F5] shadow-[0_22px_50px_-10px_rgba(26,60,52,0.35)] overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-200 select-none"
        >
          {/* Teal Brand Header + Controls */}
          <div
            dir="ltr"
            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#2A7B7B] text-white"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="grid size-6 shrink-0 place-items-center rounded-lg bg-white/15">
                <Keyboard size={14} />
              </span>
              <span className="text-xs font-bold tracking-wide truncate">
                Clavier Arabe • <span className="font-sans">لوحة المفاتيح</span>
              </span>
              {activeLabel && (
                <span className="hidden sm:inline-block rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold max-w-[190px] truncate">
                  {activeLabel}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {/* Physical Keyboard Mapping Toggle */}
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setPhysicalMapEnabled(!physicalMapEnabled)}
                aria-pressed={physicalMapEnabled}
                title="Permet de taper en arabe directement avec votre clavier AZERTY/QWERTY"
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold border transition-all cursor-pointer",
                  physicalMapEnabled
                    ? "bg-[#F67D56] text-white border-[#F67D56] shadow-xs"
                    : "bg-white/10 text-white/90 border-white/25 hover:bg-white/20"
                )}
              >
                <span>
                  Mapper le clavier physique{" "}
                  {physicalMapEnabled ? "(ON)" : "(OFF)"}
                </span>
              </button>

              {/* Auto-Open on Focus Toggle */}
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setAutoOpenOnFocus(!autoOpenOnFocus)}
                aria-pressed={autoOpenOnFocus}
                title="Ouvrir automatiquement au clic sur un champ arabe"
                className={cn(
                  "hidden md:inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold border transition-all cursor-pointer",
                  autoOpenOnFocus
                    ? "bg-white text-[#2A7B7B] border-white"
                    : "bg-white/10 text-white/80 border-white/25 hover:bg-white/20"
                )}
              >
                Auto {autoOpenOnFocus ? "✓" : ""}
              </button>

              {/* Diacritics & Numbers Row Toggle */}
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setShowExtras((prev) => !prev)}
                aria-pressed={showExtras}
                title="Afficher / masquer chiffres et voyelles"
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold border transition-all cursor-pointer",
                  showExtras
                    ? "bg-white/20 text-white border-white/35"
                    : "bg-white/5 text-white/75 border-white/20"
                )}
              >
                <Sparkles size={11} />
                <span className="hidden sm:inline">0-9 / تشكيل</span>
              </button>

              {/* Fermer Button */}
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={closeKeyboard}
                aria-label="Fermer le clavier arabe"
                className="inline-flex items-center gap-1 rounded-lg bg-[#F67D56] hover:bg-[#e56c45] text-white px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer"
              >
                <span>Fermer</span>
                <X size={13} />
              </button>
            </div>
          </div>

          {/* Keys Surface */}
          <div dir="rtl" className="p-2 sm:p-2.5 space-y-1.5 bg-[#F3EFE6]/90">
            {/* Optional Numbers, Punctuation & Diacritics Row */}
            {showExtras && (
              <div className="flex items-center justify-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
                {NUMBER_AND_PUNCT_KEYS.map((char) => (
                  <button
                    key={char}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleInsertText(char)}
                    className="min-w-[24px] flex-1 h-7 rounded-lg border border-[#2A7B7B]/20 bg-white/85 text-xs font-bold text-[#1A3C34] hover:bg-[#2A7B7B] hover:text-white active:scale-95 transition-all cursor-pointer flex items-center justify-center"
                  >
                    {char}
                  </button>
                ))}
                {DIACRITICS_KEYS.map((char) => (
                  <button
                    key={char}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleInsertText(char)}
                    className="min-w-[22px] h-7 px-1 rounded-lg border border-[#F67D56]/25 bg-white/90 text-sm font-bold text-[#F67D56] hover:bg-[#F67D56] hover:text-white active:scale-95 transition-all cursor-pointer flex items-center justify-center"
                    title="Voyelle / Tashkeel"
                  >
                    {"ـ" + char}
                  </button>
                ))}
              </div>
            )}

            {/* 3 Standard Arabic Letter Rows */}
            {ARABIC_LETTER_ROWS.map((row, rowIndex) => (
              <div
                key={rowIndex}
                className="flex items-center justify-center gap-1"
              >
                {row.map((char) => (
                  <button
                    key={char}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleInsertText(char)}
                    className="flex-1 min-w-[22px] h-8 sm:h-9 rounded-lg border border-[#2A7B7B]/20 bg-white text-xs sm:text-sm font-bold text-[#1A3C34] shadow-2xs hover:bg-[#2A7B7B] hover:text-white hover:border-[#2A7B7B] active:scale-95 transition-all cursor-pointer flex items-center justify-center"
                  >
                    {char}
                  </button>
                ))}
              </div>
            ))}

            {/* Bottom Functional Keys Row: Hamza + Enter + Space + Backspace */}
            <div className="flex items-center justify-center gap-1 pt-0.5">
              {ARABIC_EXTRA_HAMZA_KEYS.map((char) => (
                <button
                  key={char}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInsertText(char)}
                  className="w-8 sm:w-9 h-8 sm:h-9 shrink-0 rounded-lg border border-[#2A7B7B]/25 bg-white text-xs sm:text-sm font-bold text-[#2A7B7B] hover:bg-[#2A7B7B] hover:text-white active:scale-95 transition-all cursor-pointer flex items-center justify-center"
                >
                  {char}
                </button>
              ))}

              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleInsertText(" ")}
                className="flex-1 h-8 sm:h-9 rounded-lg border border-[#2A7B7B]/25 bg-white text-xs font-bold text-[#1A3C34] shadow-2xs hover:bg-[#2A7B7B] hover:text-white active:scale-[0.98] transition-all cursor-pointer flex items-center justify-center"
              >
                <span>مسافة • Espace</span>
              </button>

              {isTextareaActive && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInsertText("\n")}
                  aria-label="Entrée (Nouvelle ligne)"
                  title="Nouvelle ligne"
                  className="px-2.5 sm:px-3 h-8 sm:h-9 shrink-0 rounded-lg border border-[#2A7B7B]/30 bg-[#2A7B7B]/10 text-xs font-bold text-[#2A7B7B] hover:bg-[#2A7B7B] hover:text-white active:scale-95 transition-all cursor-pointer flex items-center gap-1"
                >
                  <CornerDownLeft size={13} />
                  <span className="hidden sm:inline">Entrée</span>
                </button>
              )}

              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleBackspace}
                aria-label="Effacer (Backspace)"
                title="Effacer"
                className="px-2.5 sm:px-3 h-8 sm:h-9 shrink-0 rounded-lg border border-[#F67D56]/35 bg-[#F67D56]/12 text-xs font-bold text-[#F67D56] hover:bg-[#F67D56] hover:text-white active:scale-95 transition-all cursor-pointer flex items-center gap-1"
              >
                <Delete size={14} />
                <span className="hidden sm:inline">Effacer</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </ArabicKeyboardContext.Provider>
  );
}

/**
 * Compact inline toggle button (`⌨️ عربي`) for any Arabic input or textarea.
 */
export function ArabicKeyboardToggleButton({
  targetRef,
  className,
}: {
  targetRef: React.RefObject<EditableElement | null>;
  className?: string;
}) {
  const ctx = useArabicKeyboard();
  const isCurrentActive =
    Boolean(ctx?.isOpen) && ctx?.activeElement === targetRef.current;

  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => ctx?.toggleForElement(targetRef.current)}
      aria-expanded={isCurrentActive}
      aria-label="Clavier Arabe Virtuel"
      title="Clavier Arabe (لوحة المفاتيح)"
      className={cn(
        "inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold border transition-all cursor-pointer",
        isCurrentActive
          ? "bg-[#2A7B7B] text-white border-[#2A7B7B] shadow-xs"
          : "bg-[#F3EFE6]/90 text-[#2A7B7B] border-[#2A7B7B]/25 hover:bg-[#2A7B7B] hover:text-white",
        className
      )}
    >
      <Keyboard size={12} />
      <span>عربي</span>
    </button>
  );
}

export interface ArabicFieldInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> {
  value: string;
  onChange: (nextValue: string) => void;
}

export function ArabicFieldInput({
  value,
  onChange,
  className,
  ...props
}: ArabicFieldInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="relative">
      <ArabicKeyboardToggleButton
        targetRef={inputRef}
        className="absolute left-1.5 top-1/2 -translate-y-1/2 z-10"
      />
      <input
        ref={inputRef}
        type="text"
        dir="rtl"
        lang="ar"
        data-arabic="true"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn("pl-16 pr-3", className)}
        {...props}
      />
    </div>
  );
}

export interface ArabicFieldTextareaProps
  extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange"> {
  value: string;
  onChange: (nextValue: string) => void;
}

export function ArabicFieldTextarea({
  value,
  onChange,
  className,
  ...props
}: ArabicFieldTextareaProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  return (
    <div className="relative">
      <ArabicKeyboardToggleButton
        targetRef={textareaRef}
        className="absolute left-2 top-2 z-10"
      />
      <textarea
        ref={textareaRef}
        dir="rtl"
        lang="ar"
        data-arabic="true"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn("pl-16 pr-3", className)}
        {...props}
      />
    </div>
  );
}

// Standalone / backward-compatible component used in checkout-fields
export interface ArabicVirtualKeyboardProps {
  inputRef: React.RefObject<HTMLInputElement | null>;
  value: string;
  onChange: (nextValue: string) => void;
  onClose: () => void;
  className?: string;
}

export function ArabicVirtualKeyboard({
  inputRef,
  onClose,
  className,
}: ArabicVirtualKeyboardProps) {
  function handleInsert(text: string) {
    if (!inputRef.current) return;
    mutateElementValue(inputRef.current, (current, start, end) => ({
      nextValue: current.slice(0, start) + text + current.slice(end),
      nextCursor: start + text.length,
    }));
  }

  function handleBackspace() {
    if (!inputRef.current) return;
    mutateElementValue(inputRef.current, (current, start, end) => {
      if (start !== end) {
        return {
          nextValue: current.slice(0, start) + current.slice(end),
          nextCursor: start,
        };
      }
      if (start <= 0) {
        return { nextValue: current, nextCursor: 0 };
      }
      return {
        nextValue: current.slice(0, start - 1) + current.slice(end),
        nextCursor: start - 1,
      };
    });
  }

  return (
    <div
      dir="rtl"
      onMouseDown={(e) => e.preventDefault()}
      className={cn(
        "rounded-2xl border border-[#2A7B7B]/30 bg-[#F3EFE6] p-2.5 sm:p-3 shadow-xl select-none",
        className
      )}
    >
      <div
        dir="ltr"
        className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-[#2A7B7B]/15"
      >
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#1A3C34]">
          <span className="grid size-5 place-items-center rounded-md bg-[#2A7B7B]/15 text-[#2A7B7B]">
            <Keyboard size={12} />
          </span>
          <span>Clavier Arabe • لوحة المفاتيح</span>
        </div>

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClose}
          aria-label="Fermer le clavier arabe"
          className="grid size-6 place-items-center rounded-lg bg-white/80 border border-[#2A7B7B]/20 text-[#1A3C34]/70 hover:bg-[#F67D56] hover:text-white transition-colors cursor-pointer"
        >
          <X size={13} />
        </button>
      </div>

      <div className="space-y-1.5">
        {ARABIC_LETTER_ROWS.map((row, rowIndex) => (
          <div key={rowIndex} className="flex items-center justify-center gap-1">
            {row.map((char) => (
              <button
                key={char}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleInsert(char)}
                className="flex-1 min-w-[21px] h-8 sm:h-9 rounded-lg border border-[#2A7B7B]/20 bg-white text-xs sm:text-sm font-bold text-[#1A3C34] hover:bg-[#2A7B7B] hover:text-white active:scale-95 transition-all cursor-pointer flex items-center justify-center"
              >
                {char}
              </button>
            ))}
          </div>
        ))}

        <div className="flex items-center justify-center gap-1 pt-0.5">
          {ARABIC_EXTRA_HAMZA_KEYS.map((char) => (
            <button
              key={char}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleInsert(char)}
              className="w-8 sm:w-9 h-8 sm:h-9 shrink-0 rounded-lg border border-[#2A7B7B]/20 bg-white/90 text-xs sm:text-sm font-bold text-[#2A7B7B] hover:bg-[#2A7B7B] hover:text-white active:scale-95 transition-all cursor-pointer flex items-center justify-center"
            >
              {char}
            </button>
          ))}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => handleInsert(" ")}
            className="flex-1 h-8 sm:h-9 rounded-lg border border-[#2A7B7B]/25 bg-white text-xs font-bold text-[#1A3C34] hover:bg-[#2A7B7B] hover:text-white active:scale-[0.98] transition-all cursor-pointer flex items-center justify-center"
          >
            مسافة
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleBackspace}
            aria-label="Effacer (Backspace)"
            className="px-2.5 sm:px-3 h-8 sm:h-9 shrink-0 rounded-lg border border-[#F67D56]/30 bg-[#F67D56]/10 text-xs font-bold text-[#F67D56] hover:bg-[#F67D56] hover:text-white active:scale-95 transition-all cursor-pointer flex items-center gap-1"
          >
            <Delete size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}

export interface ArabicInputWithKeyboardProps {
  keyboardId: string;
  isOpen: boolean;
  onToggle: (id: string) => void;
  onClose: () => void;
  value: string;
  onChange: (nextValue: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  inputClassName?: string;
}

export function ArabicInputWithKeyboard({
  value,
  onChange,
  onBlur,
  placeholder,
  inputClassName,
}: ArabicInputWithKeyboardProps) {
  const ctx = useArabicKeyboard();
  const inputRef = useRef<HTMLInputElement>(null);
  const isCurrentActive =
    Boolean(ctx?.isOpen) && ctx?.activeElement === inputRef.current;

  return (
    <div className="relative">
      <ArabicKeyboardToggleButton
        targetRef={inputRef}
        className={cn(
          "absolute left-1.5 top-1/2 -translate-y-1/2 z-10",
          isCurrentActive && "ring-1 ring-[#2A7B7B]/40"
        )}
      />

      <input
        ref={inputRef}
        type="text"
        dir="rtl"
        lang="ar"
        data-arabic="true"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        className={cn(inputClassName, "pl-16 pr-3")}
      />
    </div>
  );
}
