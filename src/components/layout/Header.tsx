"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { SearchSuggestion } from "@/lib/storefront-search";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { TefLookLanguageSwitcher } from "@/components/teflook-language-switcher";
import { useCartStore } from "@/lib/shopify-cart";
import type { ChildStoreCategory } from "@/lib/teflook-categories";
import { useTefLookLanguage } from "@/lib/teflook-language";
import { cn } from "@/lib/utils";

const HEADER_SVG_PROPS = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  className: "w-5 h-5",
  "aria-hidden": true as const,
};

function HeaderMenuIcon() {
  return (
    <svg {...HEADER_SVG_PROPS}>
      <line x1="4" y1="6" x2="20" y2="6" />
      <line x1="4" y1="12" x2="20" y2="12" />
      <line x1="4" y1="18" x2="20" y2="18" />
    </svg>
  );
}

function HeaderCloseIcon() {
  return (
    <svg {...HEADER_SVG_PROPS}>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

function HeaderSearchIcon() {
  return (
    <svg {...HEADER_SVG_PROPS}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4.35-4.35" />
    </svg>
  );
}

function HeaderBagIcon() {
  return (
    <svg {...HEADER_SVG_PROPS}>
      <path d="M5.5 8h13l1 12H4.5L5.5 8Z" />
      <path d="M9 8V6a3 3 0 0 1 6 0v2" />
      <path d="M9 11a3 3 0 0 0 6 0" />
    </svg>
  );
}

export interface HeaderProps {
  activeCategory?: ChildStoreCategory | "all";
  onSelectCategory?: (category: ChildStoreCategory | "all") => void;
  searchTerm?: string;
  onSearchChange?: (value: string) => void;
  onOpenCart: () => void;
  isCartOpen?: boolean;
  defaultSearchOpen?: boolean;
}

export function Header({
  searchTerm,
  onSearchChange,
  onOpenCart,
  isCartOpen = false,
  defaultSearchOpen = false,
}: HeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const guideSearch = pathname === "/guides" || pathname.startsWith("/guides/");
  const suggestionKind = guideSearch ? "guide" : "product";
  const { direction, locale, t, isMounted } = useTefLookLanguage();
  const { items, hasHydrated } = useCartStore();

  const [isSearchOpen, setIsSearchOpen] = useState(defaultSearchOpen);
  const [suggestionsByKind, setSuggestionsByKind] = useState<Partial<Record<SearchSuggestion["kind"], SearchSuggestion[]>>>({});
  const [liveSearch, setLiveSearch] = useState<{
    key: string;
    results: SearchSuggestion[] | null;
  } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [isHeaderVisible, setIsHeaderVisible] = useState(true);
  const [internalQuery, setInternalQuery] = useState(searchTerm ?? "");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastScrollYRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);

  const currentQuery = searchTerm !== undefined ? searchTerm : internalQuery;
  const trimmedQuery = currentQuery.trim();
  const liveSearchKey = trimmedQuery
    ? new URLSearchParams({ kind: suggestionKind, q: trimmedQuery }).toString()
    : null;
  const showSuggestions = isSearchOpen && !liveSearchKey;
  const suggestions = suggestionsByKind[suggestionKind];
  const liveResults = liveSearch?.key === liveSearchKey ? liveSearch.results : undefined;
  const displayedResults = liveSearchKey ? liveResults : suggestions;
  const isAr = isMounted && locale === "ar";
  const count = isMounted && hasHydrated ? items.reduce((total, item) => total + item.quantity, 0) : 0;

  useEffect(() => {
    if (!showSuggestions || suggestions) return;
    const controller = new AbortController();
    fetch(`/api/search/trends?kind=${suggestionKind}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const entries = await response.json() as SearchSuggestion[];
        if (!controller.signal.aborted) {
          setSuggestionsByKind((previous) => ({ ...previous, [suggestionKind]: entries }));
        }
      })
      .catch(() => { /* Retry the next time search opens. */ });
    return () => controller.abort();
  }, [showSuggestions, suggestionKind, suggestions]);

  useEffect(() => {
    if (!isSearchOpen || !liveSearchKey) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/search?${liveSearchKey}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Search request failed");
        const results = await response.json() as SearchSuggestion[];
        if (!controller.signal.aborted) setLiveSearch({ key: liveSearchKey, results });
      } catch {
        if (!controller.signal.aborted) setLiveSearch({ key: liveSearchKey, results: null });
      }
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isSearchOpen, liveSearchKey]);

  useEffect(() => {
    void useCartStore.persist.rehydrate();
  }, []);

  useEffect(() => {
    lastScrollYRef.current = typeof window !== "undefined" ? window.scrollY : 0;
    setIsScrolled(lastScrollYRef.current > 8);

    const updateOnScroll = () => {
      rafIdRef.current = null;
      const currentY = Math.max(0, window.scrollY);
      setIsScrolled(currentY > 8);

      if (currentY < 80) {
        setIsHeaderVisible(true);
        lastScrollYRef.current = currentY;
        return;
      }

      const delta = currentY - lastScrollYRef.current;
      if (Math.abs(delta) < 9) {
        return;
      }

      if (delta > 0) {
        setIsHeaderVisible(false);
      } else {
        setIsHeaderVisible(true);
      }
      lastScrollYRef.current = currentY;
    };

    const onScroll = () => {
      if (rafIdRef.current !== null) return;
      rafIdRef.current = window.requestAnimationFrame(updateOnScroll);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  const shouldForceVisible = menuOpen || isSearchOpen || isCartOpen;
  const showHeader = shouldForceVisible || isHeaderVisible;

  // Global keyboard shortcuts: '/' opens & focuses search, 'Escape' closes/resets
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tagName = target?.tagName;
      const isTyping =
        tagName === "INPUT" ||
        tagName === "TEXTAREA" ||
        tagName === "SELECT" ||
        target?.isContentEditable;

      if (e.key === "/" && !isTyping) {
        e.preventDefault();
        if (!isSearchOpen && guideSearch) setInternalQuery(new URLSearchParams(window.location.search).get("q") ?? "");
        setIsSearchOpen(true);
        setTimeout(() => {
          searchInputRef.current?.focus();
        }, 80);
      } else if (e.key === "Escape") {
        if (isSearchOpen) {
          e.preventDefault();
          setIsSearchOpen(false);
          searchInputRef.current?.blur();
        }
        if (menuOpen) {
          setMenuOpen(false);
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [guideSearch, isSearchOpen, menuOpen]);

  const navLinks = [
    { key: "home", label: t("nav.home"), href: "/" },
    { key: "collections", label: t("nav.collections"), href: "/collections" },
    { key: "guides", label: t("nav.guides"), href: "/guides" },
    { key: "about", label: t("nav.about"), href: "/about" },
    { key: "contact", label: t("nav.contact"), href: "/contact" },
  ] as const;

  function handleQueryUpdate(value: string) {
    setInternalQuery(value);
    if (onSearchChange) {
      onSearchChange(value);
    }
  }

  function handleSearchToggle() {
    const nextState = !isSearchOpen;
    setIsSearchOpen(nextState);
    if (nextState) {
      if (guideSearch) setInternalQuery(new URLSearchParams(window.location.search).get("q") ?? "");
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 80);
    } else {
      searchInputRef.current?.blur();
    }
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = currentQuery.trim();
    if (trimmed) handleCloseSearch();
    if (onSearchChange) {
      onSearchChange(currentQuery);
      if (trimmed) {
        document.getElementById("boutique")?.scrollIntoView({ behavior: "smooth" });
      } else {
        searchInputRef.current?.focus();
      }
    } else if (guideSearch) {
      navigateGuideSearch(trimmed);
    } else {
      if (trimmed) {
        router.push(`/?q=${encodeURIComponent(trimmed)}#boutique`);
      } else {
        searchInputRef.current?.focus();
      }
    }
  }

  function navigateGuideSearch(query: string) {
    const params = pathname === "/guides" ? new URLSearchParams(window.location.search) : new URLSearchParams();
    if (query) params.set("q", query);
    else params.delete("q");
    router.push(params.size ? `/guides?${params}` : "/guides", { scroll: false });
  }

  function handleCloseSearch() {
    setIsSearchOpen(false);
    searchInputRef.current?.blur();
  }

  return (
    <header
      className={cn(
        "sticky top-0 z-40 w-full transition-[transform,box-shadow] duration-300 ease-out will-change-transform",
        showHeader ? "translate-y-0" : "-translate-y-full",
        isScrolled && showHeader && "shadow-[0_6px_24px_-8px_rgba(26,60,52,0.12)]"
      )}
      dir={direction}
    >
      {/* 1. Main 3-Zone TefLook Navigation Bar */}
      <nav
        aria-label={t("a11y.navigation")}
        className="w-full bg-white/95 backdrop-blur-md border-b border-[#4B9393]/15 transition-shadow duration-200"
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-20 sm:h-22 md:h-24 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          {/* Start Zone: Menu Trigger + Minimalist Language Dropdown */}
          <div className="justify-self-start flex items-center gap-1.5 sm:gap-3 min-w-0">
            <button
              type="button"
              aria-label={t("a11y.openMenu")}
              aria-expanded={menuOpen}
              aria-controls="teflook-navigation-menu"
              onClick={() => setMenuOpen((open) => !open)}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 h-10 px-2.5 sm:px-3 rounded-xl text-[#1A3C34] transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4B9393] cursor-pointer shrink-0",
                menuOpen
                  ? "bg-white border border-[#4B9393] ring-2 ring-[#4B9393]/20"
                  : "border border-transparent hover:bg-white hover:border-[#4B9393]/20 hover:text-[#4B9393]"
              )}
            >
              {menuOpen ? <HeaderCloseIcon /> : <HeaderMenuIcon />}
              <span
                className={cn(
                  "hidden sm:inline font-brand-logo text-[13px] font-semibold",
                  isAr && "font-sans"
                )}
              >
                {isAr ? "القائمة" : "Menu"}
              </span>
            </button>

            <TefLookLanguageSwitcher compact />
          </div>

          {/* Center Zone: Dead-Center Stacked TefLook Image Logo */}
          <Link
            href="/"
            aria-label={isAr ? "الصفحة الرئيسية تيفلوك" : "Accueil TefLook"}
            className="justify-self-center flex items-center justify-center rounded-xl transition-transform duration-200 hover:scale-[1.03] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4B9393]"
          >
            <Image
              src="/images/teflook-stacked-logo.png"
              alt="TefLook"
              width={220}
              height={220}
              quality={100}
              priority
              className="h-14 sm:h-16 md:h-20 w-auto object-contain"
            />
          </Link>

          {/* End Zone: Search Toggle Button + Shopping Bag Button */}
          <div className="justify-self-end flex items-center gap-1.5 sm:gap-3 shrink-0">
            {/* Search Toggle Button */}
            <button
              type="button"
              onClick={handleSearchToggle}
              aria-expanded={isSearchOpen}
              aria-controls="teflook-search-panel"
              aria-label={t("a11y.search")}
              title={isAr ? "بحث (اضغط /)" : "Rechercher (touche /)"}
              className={cn(
                "relative w-10 h-10 rounded-xl flex items-center justify-center text-[#1A3C34] transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4B9393] cursor-pointer",
                isSearchOpen
                  ? "bg-white border border-[#4B9393] ring-2 ring-[#4B9393]/25"
                  : "border border-transparent hover:bg-white hover:border-[#4B9393]/20 hover:text-[#4B9393]"
              )}
            >
              <HeaderSearchIcon />
            </button>

            {/* Shopping Bag Button with Coral Count Badge */}
            <button
              type="button"
              onClick={onOpenCart}
              id="storefront-cart-toggle"
              aria-label={`${t("a11y.cart")}, ${count}`}
              className="relative w-10 h-10 rounded-xl flex items-center justify-center text-[#1A3C34] hover:bg-white hover:text-[#F67D56] border border-transparent hover:border-[#4B9393]/20 transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4B9393] cursor-pointer"
            >
              <HeaderBagIcon />
              {count > 0 && (
                <span className="absolute top-1 end-1 min-w-[16px] h-4 px-1 rounded-full bg-[#F67D56] text-white font-brand-logo text-[10px] font-bold flex items-center justify-center ring-2 ring-white">
                  {count > 9 ? "9+" : count}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Main Navigation Menu Drawer (Desktop & Mobile) */}
        {menuOpen && (
          <div
            id="teflook-navigation-menu"
            className="border-t border-[#4B9393]/15 bg-white px-4 sm:px-6 lg:px-8 py-3 shadow-sm"
          >
            <div className="max-w-7xl mx-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-1 sm:gap-2">
              {navLinks.map((item) => (
                <Link
                  key={item.key}
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                  className={cn(
                    "flex items-center justify-between w-full px-3 py-2.5 rounded-xl text-start text-sm font-bold text-[#1A3C34] hover:bg-[#F7FAFA] hover:text-[#4B9393] transition-colors",
                    isAr && "font-sans"
                  )}
                >
                  <span>{item.label}</span>
                </Link>
              ))}
            </div>
          </div>
        )}
      </nav>

      {/* 2. Collapsible Horizontal Search Bar Panel */}
      <div
        id="teflook-search-panel"
        inert={!isSearchOpen}
        role="search"
        aria-label={t("a11y.search")}
        className={cn(
          "relative grid transition-all duration-200 ease-out bg-white/95 backdrop-blur-md border-[#4B9393]/15",
          isSearchOpen
            ? "grid-rows-[1fr] opacity-100 border-b shadow-xs"
            : "grid-rows-[0fr] opacity-0 border-b-0 pointer-events-none"
        )}
      >
        <div className="overflow-hidden">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 sm:py-3">
            <form
              onSubmit={handleSearchSubmit}
              noValidate
              className="flex items-center gap-2 sm:gap-2.5 px-3 sm:px-4 h-11 sm:h-12 rounded-xl bg-white border border-[#4B9393]/20 shadow-xs hover:border-[#4B9393]/50 focus-within:border-[#4B9393] focus-within:ring-2 focus-within:ring-[#4B9393]/20 transition-all duration-200"
            >
              {/* Search Submit Icon */}
              <button
                type="submit"
                aria-label={t("a11y.search")}
                className="w-9 h-9 rounded-xl text-[#4B9393] hover:text-[#1A3C34] hover:bg-[#F7FAFA] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              >
                <HeaderSearchIcon />
              </button>

              {/* Horizontal Search Input */}
              <input
                ref={searchInputRef}
                type="search"
                maxLength={120}
                dir={direction}
                autoComplete="off"
                spellCheck={false}
                value={currentQuery}
                onChange={(e) => handleQueryUpdate(e.target.value)}
                placeholder={guideSearch ? (isAr ? "ابحث في المقالات…" : "Rechercher un guide…") : (isAr ? "ابحث عن منتج…" : "Rechercher un produit…")}
                aria-label={t("a11y.search")}
                className={cn(
                  "flex-1 min-w-0 bg-transparent border-0 px-1 py-2 text-sm sm:text-[15px] font-medium text-[#1A3C34] placeholder:text-[#1A3C34]/45 placeholder:font-normal focus:outline-none text-start placeholder:text-start",
                  isAr && "font-sans"
                )}
              />

              {/* Clear Query Button (when text is entered) */}
              {currentQuery.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    handleQueryUpdate("");
                    if (guideSearch && pathname === "/guides") navigateGuideSearch("");
                    searchInputRef.current?.focus();
                  }}
                  aria-label={t("a11y.clearSearch")}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-xs font-semibold text-[#1A3C34]/65 hover:text-[#F67D56] hover:bg-[#F7FAFA] transition-colors shrink-0 cursor-pointer",
                    isAr && "font-sans"
                  )}
                >
                  {isAr ? "مسح" : "Effacer"}
                </button>
              )}

              {/* Close Search Bar Button */}
              <button
                type="button"
                onClick={handleCloseSearch}
                aria-label={isAr ? "إغلاق البحث" : "Fermer la recherche"}
                title={isAr ? "إغلاق" : "Fermer"}
                className="w-9 h-9 rounded-xl bg-[#F7FAFA] hover:bg-[#F67D56]/15 text-[#1A3C34] hover:text-[#F67D56] border border-transparent hover:border-[#4B9393]/20 flex items-center justify-center transition-colors duration-200 shrink-0 cursor-pointer"
              >
                <HeaderCloseIcon />
              </button>
            </form>
          </div>
        </div>
        {isSearchOpen && (liveSearchKey || !!displayedResults?.length) && (
          <div className="absolute inset-x-0 top-full mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-h-[45dvh] overflow-y-auto rounded-xl border border-[#4C8F8B]/25 bg-white p-2 shadow-md">
              {!liveSearchKey && (
                <p className="px-2 py-1 text-xs font-bold text-[#2E6F65]">
                  {guideSearch ? (isAr ? "مقالات رائجة" : "Guides populaires") : (isAr ? "منتجات رائجة" : "Produits populaires")}
                </p>
              )}
              {displayedResults?.length ? (
                <ul>
                  {displayedResults.map(({ kind, href, title, titleAr, image }) => (
                    <li key={href}>
                      <Link
                        href={isAr && kind === "product" ? href + "/ar" : href}
                        onClick={handleCloseSearch}
                        className="flex items-center gap-3 rounded-lg p-2 text-start text-sm font-semibold text-[#2E6F65] hover:bg-[#4C8F8B]/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#E7B84B]"
                      >
                        <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md bg-[#4C8F8B]/10">
                          {image ? (
                            <Image src={image} alt="" width={40} height={40} unoptimized className="size-full object-cover" />
                          ) : <HeaderSearchIcon />}
                        </span>
                        <span dir="auto" className="min-w-0 wrap-anywhere">{isAr ? titleAr?.trim() || title : title}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p role="status" className="px-2 py-2 text-sm text-[#2E6F65]">
                  {liveResults === undefined ? (isAr ? "جارٍ البحث…" : "Recherche en cours…")
                    : liveResults === null ? (isAr ? "تعذّر البحث." : "Recherche indisponible.")
                      : (isAr ? "لا توجد نتائج." : "Aucun résultat.")}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
