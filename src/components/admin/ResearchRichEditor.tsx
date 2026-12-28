"use client";

import { adminFetch } from "@/lib/admin-offline";
import { escapeResearchHtml, researchNoteIcon, safeResearchUrl, sanitizeResearchHtml } from "@/lib/research-html";
import { researchAssetIdFromUrl } from "@/lib/research-asset-id";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  ExternalLink,
  Highlighter,
  ImagePlus,
  Italic,
  Link2,
  Link2Off,
  List,
  ListOrdered,
  LoaderCircle,
  MessageSquareQuote,
  Minus,
  Palette,
  Redo2,
  RemoveFormatting,
  Star,
  Strikethrough,
  Trash2,
  Underline,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { compressImage } from "@/utils/compressImage";
import { extractHtmlImgUrlsClient } from "@/lib/research-doc-utils";
import { cn } from "@/lib/utils";

const FONT_OPTIONS = [
  { label: "Inter (Défaut)", value: "Inter, system-ui, sans-serif" },
  { label: "Playfair Display", value: "'Playfair Display', Georgia, serif" },
  { label: "Georgia (Éditorial)", value: "Georgia, 'Times New Roman', serif" },
  { label: "Roboto Mono", value: "'Roboto Mono', ui-monospace, monospace" },
  { label: "Cairo (Arabe / FR)", value: "'Cairo', sans-serif" },
];

const FONT_SIZES = [
  { label: "12 px", value: "12px" },
  { label: "14 px", value: "14px" },
  { label: "16 px (Normal)", value: "16px" },
  { label: "18 px", value: "18px" },
  { label: "22 px", value: "22px" },
  { label: "28 px", value: "28px" },
];

const TEXT_COLOR_PRESETS = [
  "#111827",
  "#1A3C34",
  "#2A7B7B",
  "#F47B56",
  "#E11D48",
  "#2563EB",
  "#7C3AED",
  "#6B7280",
];

const HIGHLIGHT_COLOR_PRESETS = [
  "transparent",
  "#FEF08A",
  "#CCFBF1",
  "#FFEDD5",
  "#FCE7F3",
  "#DBEAFE",
  "#EDE9FE",
  "#E5E7EB",
];

interface ResearchRichEditorProps {
  researchId: string;
  valueHtml: string;
  coverImageUrl?: string;
  uploadEndpoint?: string;
  onChangeHtml: (nextHtml: string, detectedImages: string[]) => void;
  onChangeCoverImage?: (url: string) => void;
  onUploadNotify?: (msg: string, type?: "success" | "error") => void;
}

export function ResearchRichEditor({
  researchId,
  valueHtml,
  coverImageUrl,
  uploadEndpoint = "/api/research/assets",
  onChangeHtml,
  onChangeCoverImage,
  onUploadNotify,
}: ResearchRichEditorProps) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const initializedRef = useRef(false);

  const [isDragging, setIsDragging] = useState(false);
  const [isUploadingImg, setIsUploadingImg] = useState(false);
  const [deletingImgUrl, setDeletingImgUrl] = useState<string | null>(null);

  const [blockType, setBlockType] = useState<string>("p");
  const [fontFamily, setFontFamily] = useState<string>(FONT_OPTIONS[0].value);
  const [fontSize, setFontSize] = useState<string>("16px");
  const [textColor, setTextColor] = useState<string>("#111827");
  const [highlightColor, setHighlightColor] = useState<string>("#FEF08A");

  const [textColorMenuOpen, setTextColorMenuOpen] = useState(false);
  const [highlightMenuOpen, setHighlightMenuOpen] = useState(false);

  // Link insertion / inspection state
  const [linkPopoverOpen, setLinkPopoverOpen] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState("https://");
  const [linkTextInput, setLinkTextInput] = useState("");
  const [activeAnchorEl, setActiveAnchorEl] = useState<HTMLAnchorElement | null>(
    null
  );

  const [docImages, setDocImages] = useState<string[]>(() =>
    extractHtmlImgUrlsClient(sanitizeResearchHtml(valueHtml || ""))
  );
  const [wordCount, setWordCount] = useState<number>(0);

  const syncStatsAndEmit = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const html = el.innerHTML;
    const imgs = extractHtmlImgUrlsClient(html);
    setDocImages(imgs);
    const plain = (el.innerText || "").trim();
    setWordCount(plain ? plain.split(/\s+/).length : 0);
    onChangeHtml(html, imgs);
  }, [onChangeHtml]);

  // Set initial HTML once or when external load happens on fresh mount
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (!initializedRef.current) {
      el.innerHTML = sanitizeResearchHtml(valueHtml || "") || "<p><br /></p>";
      initializedRef.current = true;
      const imgs = extractHtmlImgUrlsClient(el.innerHTML);
      setDocImages(imgs);
      const plain = (el.innerText || "").trim();
      setWordCount(plain ? plain.split(/\s+/).length : 0);
    }
  }, [valueHtml]);

  const saveSelection = useCallback(() => {
    const sel = window.getSelection();
    const el = editorRef.current;
    if (!sel || sel.rangeCount === 0 || !el) return;
    const range = sel.getRangeAt(0);
    if (el.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  }, []);

  const restoreSelection = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  }, []);

  const execCmd = useCallback(
    (command: string, value?: string) => {
      restoreSelection();
      document.execCommand(command, false, value);
      saveSelection();
      syncStatsAndEmit();
    },
    [restoreSelection, saveSelection, syncStatsAndEmit]
  );

  const applyFontFamily = (font: string) => {
    setFontFamily(font);
    restoreSelection();
    document.execCommand("fontName", false, font);
    saveSelection();
    syncStatsAndEmit();
  };

  const applyFontSizePx = (px: string) => {
    setFontSize(px);
    restoreSelection();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (range.collapsed) {
      const span = document.createElement("span");
      span.style.fontSize = px;
      span.innerHTML = "&#8203;";
      range.insertNode(span);
      const nextRange = document.createRange();
      nextRange.setStart(span.firstChild || span, 1);
      nextRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(nextRange);
    } else {
      const span = document.createElement("span");
      span.style.fontSize = px;
      try {
        span.appendChild(range.extractContents());
        range.insertNode(span);
        const nextRange = document.createRange();
        nextRange.selectNodeContents(span);
        sel.removeAllRanges();
        sel.addRange(nextRange);
      } catch {
        document.execCommand("fontSize", false, "4");
      }
    }
    saveSelection();
    syncStatsAndEmit();
  };

  const applyBlockTag = (tag: string) => {
    setBlockType(tag);
    if (tag === "callout") {
      restoreSelection();
      const sel = window.getSelection();
      const selectedText = sel?.toString().trim() || "Point clé / Insight important";
      const html = `<div class="teflook-callout" style="border:1px solid #F47B56;background:#FFF7F4;border-radius:12px;padding:12px 16px;margin:12px 0;"><strong>${researchNoteIcon} Note :</strong> ${escapeResearchHtml(selectedText)}</div><p><br /></p>`;
      document.execCommand("insertHTML", false, html);
      saveSelection();
      syncStatsAndEmit();
      return;
    }
    execCmd("formatBlock", `<${tag}>`);
  };

  const applyTextColor = (color: string) => {
    setTextColor(color);
    setTextColorMenuOpen(false);
    execCmd("foreColor", color);
  };

  const applyHighlightColor = (color: string) => {
    setHighlightColor(color);
    setHighlightMenuOpen(false);
    execCmd("hiliteColor", color === "transparent" ? "transparent" : color);
  };

  const toggleRtlBlock = () => {
    restoreSelection();
    const sel = window.getSelection();
    const el = editorRef.current;
    if (!sel || !el || sel.rangeCount === 0) return;
    let node: Node | null = sel.anchorNode;
    while (node && node !== el && node.nodeType !== Node.ELEMENT_NODE) {
      node = node.parentNode;
    }
    let block = node as HTMLElement | null;
    while (
      block &&
      block !== el &&
      !["P", "DIV", "H1", "H2", "H3", "LI", "BLOCKQUOTE"].includes(block.tagName)
    ) {
      block = block.parentElement;
    }
    if (block && block !== el) {
      const isRtl = block.getAttribute("dir") === "rtl";
      block.setAttribute("dir", isRtl ? "ltr" : "rtl");
      block.style.textAlign = isRtl ? "left" : "right";
      syncStatsAndEmit();
    } else {
      execCmd("justifyRight");
    }
  };

  const openLinkPopover = useCallback(() => {
    saveSelection();
    const sel = window.getSelection();
    const selectedText = sel?.toString().trim() || "";
    setLinkTextInput(selectedText);
    setLinkUrlInput("https://");
    setActiveAnchorEl(null);
    setLinkPopoverOpen(true);
  }, [saveSelection]);

  const handleApplyLink = (e?: React.FormEvent) => {
    e?.preventDefault();
    const rawUrl = linkUrlInput.trim();
    if (!rawUrl || rawUrl === "https://") {
      setLinkPopoverOpen(false);
      return;
    }
    const finalUrl = safeResearchUrl(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
    if (!finalUrl) return;

    if (activeAnchorEl) {
      activeAnchorEl.setAttribute("href", finalUrl);
      activeAnchorEl.setAttribute("target", "_blank");
      activeAnchorEl.setAttribute("rel", "noopener noreferrer");
      if (linkTextInput.trim()) {
        activeAnchorEl.textContent = linkTextInput.trim();
      }
      setLinkPopoverOpen(false);
      setActiveAnchorEl(null);
      syncStatsAndEmit();
      return;
    }

    restoreSelection();
    const sel = window.getSelection();
    const hasSelectedRange = Boolean(sel && sel.rangeCount > 0 && !sel.isCollapsed);
    if (hasSelectedRange) {
      const label = (linkTextInput || sel?.toString() || finalUrl).trim();
      const safeLabel = label
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
      const safeHref = escapeResearchHtml(finalUrl);
      document.execCommand(
        "insertHTML",
        false,
        `<a href="${safeHref}" target="_blank" rel="noopener noreferrer" style="color:#2A7B7B;text-decoration:underline;font-weight:600;">${safeLabel}</a>`
      );
    } else {
      const label = (linkTextInput || finalUrl).trim();
      const safeLabel = label
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
      const safeHref = escapeResearchHtml(finalUrl);
      document.execCommand(
        "insertHTML",
        false,
        `<a href="${safeHref}" target="_blank" rel="noopener noreferrer" style="color:#2A7B7B;text-decoration:underline;font-weight:600;">${safeLabel}</a>&nbsp;`
      );
    }

    setLinkPopoverOpen(false);
    syncStatsAndEmit();
  };

  const handleUnlinkActive = () => {
    if (activeAnchorEl) {
      const textNode = document.createTextNode(activeAnchorEl.textContent || "");
      activeAnchorEl.replaceWith(textNode);
      setActiveAnchorEl(null);
      setLinkPopoverOpen(false);
      syncStatsAndEmit();
      return;
    }
    execCmd("unlink");
    setLinkPopoverOpen(false);
  };

  const compressAndUploadImages = useCallback(
    async (files: File[]) => {
      const imageFiles = files.filter((f) => f.type.startsWith("image/"));
      if (imageFiles.length === 0) return;

      setIsUploadingImg(true);
      try {
        for (const rawFile of imageFiles) {
          const compressed = await compressImage(rawFile, {
            maxDimension: 1400,
            quality: 0.78,
            targetMaxBytes: 195 * 1024, // < 200 KB WebP target
          });

          const formData = new FormData();
          formData.append("file", compressed.file);
          if (researchId) {
            formData.append("researchId", researchId);
          }

          const res = await adminFetch(uploadEndpoint, {
            method: "POST",
            body: formData,
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data?.url) {
            throw new Error(
              data?.error || "Échec de l'envoi de l'image vers research-assets."
            );
          }

          restoreSelection();
          const url = safeResearchUrl(data.url, true);
          if (!url) throw new Error("URL de l’image invalide.");
          const imgHtml = `<figure style="margin:14px 0;"><img src="${escapeResearchHtml(url)}" alt="${escapeResearchHtml(rawFile.name)}" style="max-width:100%;height:auto;border-radius:12px;border:1px solid #e5e7eb;" /></figure><p><br /></p>`;
          document.execCommand("insertHTML", false, imgHtml);
          saveSelection();
          syncStatsAndEmit();

          onUploadNotify?.(
            "Image ajoutée au document.",
            "success"
          );
        }
      } catch (err) {
        onUploadNotify?.(
          err instanceof Error
            ? err.message
            : "Erreur lors de la compression / upload image.",
          "error"
        );
      } finally {
        setIsUploadingImg(false);
      }
    },
    [onUploadNotify, researchId, restoreSelection, saveSelection, syncStatsAndEmit, uploadEndpoint]
  );

  const handleRemoveImageFromDocAndStorage = async (urlToRemove: string) => {
    const el = editorRef.current;
    if (!el || deletingImgUrl) return;
    setDeletingImgUrl(urlToRemove);
    try {
      const assetId = researchAssetIdFromUrl(urlToRemove);
      if (researchId && assetId) {
        const res = await adminFetch(uploadEndpoint, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ assetId, researchId }),
        });
        if (!res.ok && res.status !== 404) {
          throw new Error("Impossible de supprimer l’image. Réessayez.");
        }
      }
      // Remove all matching <img> elements (and empty parent <figure>) from editor DOM
      const imgs = Array.from(el.querySelectorAll("img"));
      for (const img of imgs) {
        if (img.getAttribute("src") === urlToRemove) {
          const parentFigure = img.closest("figure");
          if (parentFigure && parentFigure.parentNode) {
            parentFigure.remove();
          } else {
            img.remove();
          }
        }
      }

      syncStatsAndEmit();

      onUploadNotify?.(
        "Image supprimée du document.",
        "success"
      );
    } catch (err) {
      onUploadNotify?.(
        err instanceof Error
          ? err.message
          : "Erreur lors de la suppression de l'image.",
        "error"
      );
    } finally {
      setDeletingImgUrl(null);
    }
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      e.stopPropagation();
      openLinkPopover();
    }
  };

  const handleEditorPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imageFiles = items
      .filter((it) => it.kind === "file" && it.type.startsWith("image/"))
      .map((it) => it.getAsFile())
      .filter((f): f is File => Boolean(f));

    if (imageFiles.length > 0) {
      e.preventDefault();
      saveSelection();
      void compressAndUploadImages(imageFiles);
    } else {
      const html = e.clipboardData.getData("text/html");
      if (!html) return;
      e.preventDefault();
      document.execCommand("insertHTML", false, sanitizeResearchHtml(html));
      syncStatsAndEmit();
    }
  };

  const handleEditorDrop = (e: React.DragEvent<HTMLDivElement>) => {
    setIsDragging(false);
    const files = Array.from(e.dataTransfer?.files || []).filter((f) =>
      f.type.startsWith("image/")
    );
    if (files.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      void compressAndUploadImages(files);
    } else {
      const html = e.dataTransfer.getData("text/html");
      if (!html) return;
      e.preventDefault();
      document.execCommand("insertHTML", false, sanitizeResearchHtml(html));
      syncStatsAndEmit();
    }
  };

  const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    saveSelection();
    const target = e.target as HTMLElement;
    const anchor = target.closest("a") as HTMLAnchorElement | null;
    if (anchor) {
      const href = anchor.getAttribute("href") || "";
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        if (href) window.open(href, "_blank", "noopener,noreferrer");
        return;
      }
      e.preventDefault();
      setActiveAnchorEl(anchor);
      setLinkUrlInput(href || "https://");
      setLinkTextInput(anchor.textContent || "");
      setLinkPopoverOpen(true);
    }
  };

  return (
    <div className="space-y-4">
      {/* Hidden image input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = "";
          if (files.length > 0) void compressAndUploadImages(files);
        }}
        className="hidden"
      />

      {/* Google Docs Style Sticky Formatting Toolbar */}
      <div className="sticky top-2 z-20 rounded-2xl border border-border bg-card/95 backdrop-blur-md p-2 shadow-sm space-y-2">
        <div className="flex flex-wrap items-center gap-1">
          {/* Undo / Redo */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execCmd("undo")}
            className="size-8 rounded-lg hover:bg-muted grid place-items-center text-foreground cursor-pointer"
            title="Annuler (Ctrl+Z)"
          >
            <Undo2 size={15} />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execCmd("redo")}
            className="size-8 rounded-lg hover:bg-muted grid place-items-center text-foreground cursor-pointer"
            title="Rétablir (Ctrl+Y)"
          >
            <Redo2 size={15} />
          </button>

          <span className="h-5 w-px bg-border mx-1" />

          {/* Headings & Blocks */}
          <select
            value={blockType}
            onMouseDown={saveSelection}
            onChange={(e) => applyBlockTag(e.target.value)}
            className="h-8 px-2 rounded-lg border border-border bg-background text-xs font-semibold outline-none focus:border-[#2A7B7B] cursor-pointer"
            title="Style de bloc"
          >
            <option value="p">Paragraphe</option>
            <option value="h1">Titre H1</option>
            <option value="h2">Sous-titre H2</option>
            <option value="h3">Section H3</option>
            <option value="blockquote">Citation</option>
            <option value="callout">Encadré Callout</option>
          </select>

          {/* Font Family */}
          <select
            value={fontFamily}
            onMouseDown={saveSelection}
            onChange={(e) => applyFontFamily(e.target.value)}
            className="h-8 px-2 rounded-lg border border-border bg-background text-xs font-medium outline-none focus:border-[#2A7B7B] max-w-[140px] cursor-pointer"
            title="Police de caractères"
          >
            {FONT_OPTIONS.map((f) => (
              <option key={f.label} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>

          {/* Font Size */}
          <select
            value={fontSize}
            onMouseDown={saveSelection}
            onChange={(e) => applyFontSizePx(e.target.value)}
            className="h-8 px-2 rounded-lg border border-border bg-background text-xs font-medium outline-none focus:border-[#2A7B7B] cursor-pointer"
            title="Taille de police"
          >
            {FONT_SIZES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>

          <span className="h-5 w-px bg-border mx-1" />

          {/* Text Styles */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execCmd("bold")}
            className="size-8 rounded-lg hover:bg-muted grid place-items-center text-foreground cursor-pointer"
            title="Gras (Ctrl+B)"
          >
            <Bold size={15} />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execCmd("italic")}
            className="size-8 rounded-lg hover:bg-muted grid place-items-center text-foreground cursor-pointer"
            title="Italique (Ctrl+I)"
          >
            <Italic size={15} />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execCmd("underline")}
            className="size-8 rounded-lg hover:bg-muted grid place-items-center text-foreground cursor-pointer"
            title="Souligné (Ctrl+U)"
          >
            <Underline size={15} />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execCmd("strikeThrough")}
            className="size-8 rounded-lg hover:bg-muted grid place-items-center text-foreground cursor-pointer"
            title="Barré"
          >
            <Strikethrough size={15} />
          </button>

          {/* Text Color Picker */}
          <div className="relative">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                saveSelection();
              }}
              onClick={() => {
                setTextColorMenuOpen((v) => !v);
                setHighlightMenuOpen(false);
              }}
              className="h-8 px-2 rounded-lg hover:bg-muted inline-flex items-center gap-1 text-xs font-bold cursor-pointer"
              title="Couleur du texte"
            >
              <Palette size={14} />
              <span
                className="w-3.5 h-1.5 rounded-full border border-border"
                style={{ backgroundColor: textColor }}
              />
            </button>
            {textColorMenuOpen && (
              <div className="absolute left-0 top-9 z-30 w-48 rounded-xl border border-border bg-card p-2.5 shadow-xl space-y-2">
                <p className="text-[10px] font-bold uppercase text-muted-foreground">
                  Couleur du texte
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {TEXT_COLOR_PRESETS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => applyTextColor(hex)}
                      className="size-6 rounded-full border border-border cursor-pointer hover:scale-110 transition"
                      style={{ backgroundColor: hex }}
                      title={hex}
                    />
                  ))}
                </div>
                <label className="flex items-center justify-between text-[11px] pt-1 border-t border-border cursor-pointer">
                  <span>Personnalisée :</span>
                  <input
                    type="color"
                    value={textColor}
                    onChange={(e) => applyTextColor(e.target.value)}
                    className="w-7 h-6 rounded cursor-pointer"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Highlight Color Picker */}
          <div className="relative">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                saveSelection();
              }}
              onClick={() => {
                setHighlightMenuOpen((v) => !v);
                setTextColorMenuOpen(false);
              }}
              className="h-8 px-2 rounded-lg hover:bg-muted inline-flex items-center gap-1 text-xs font-bold cursor-pointer"
              title="Surligner le texte"
            >
              <Highlighter size={14} />
              <span
                className="w-3.5 h-1.5 rounded-full border border-border"
                style={{
                  backgroundColor:
                    highlightColor === "transparent" ? "#ffffff" : highlightColor,
                }}
              />
            </button>
            {highlightMenuOpen && (
              <div className="absolute left-0 top-9 z-30 w-48 rounded-xl border border-border bg-card p-2.5 shadow-xl space-y-2">
                <p className="text-[10px] font-bold uppercase text-muted-foreground">
                  Surlignage
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {HIGHLIGHT_COLOR_PRESETS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => applyHighlightColor(hex)}
                      className="size-6 rounded-full border border-border cursor-pointer hover:scale-110 transition grid place-items-center text-[10px]"
                      style={{
                        backgroundColor: hex === "transparent" ? "#ffffff" : hex,
                      }}
                      title={hex === "transparent" ? "Aucun surlignage" : hex}
                    >
                      {hex === "transparent" ? "✕" : ""}
                    </button>
                  ))}
                </div>
                <label className="flex items-center justify-between text-[11px] pt-1 border-t border-border cursor-pointer">
                  <span>Personnalisée :</span>
                  <input
                    type="color"
                    value={
                      highlightColor === "transparent" ? "#FEF08A" : highlightColor
                    }
                    onChange={(e) => applyHighlightColor(e.target.value)}
                    className="w-7 h-6 rounded cursor-pointer"
                  />
                </label>
              </div>
            )}
          </div>

          <span className="h-5 w-px bg-border mx-1" />

          {/* Lists & Blocks */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execCmd("insertUnorderedList")}
            className="size-8 rounded-lg hover:bg-muted grid place-items-center text-foreground cursor-pointer"
            title="Liste à puces"
          >
            <List size={15} />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execCmd("insertOrderedList")}
            className="size-8 rounded-lg hover:bg-muted grid place-items-center text-foreground cursor-pointer"
            title="Liste numérotée"
          >
            <ListOrdered size={15} />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyBlockTag("blockquote")}
            className="size-8 rounded-lg hover:bg-muted grid place-items-center text-foreground cursor-pointer"
            title="Citation"
          >
            <MessageSquareQuote size={15} />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execCmd("insertHorizontalRule")}
            className="size-8 rounded-lg hover:bg-muted grid place-items-center text-foreground cursor-pointer"
            title="Séparateur horizontal"
          >
            <Minus size={15} />
          </button>

          <span className="h-5 w-px bg-border mx-1" />

          {/* Alignment & RTL */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execCmd("justifyLeft")}
            className="size-8 rounded-lg hover:bg-muted grid place-items-center text-foreground cursor-pointer"
            title="Aligner à gauche"
          >
            <AlignLeft size={15} />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execCmd("justifyCenter")}
            className="size-8 rounded-lg hover:bg-muted grid place-items-center text-foreground cursor-pointer"
            title="Centrer"
          >
            <AlignCenter size={15} />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execCmd("justifyRight")}
            className="size-8 rounded-lg hover:bg-muted grid place-items-center text-foreground cursor-pointer"
            title="Aligner à droite"
          >
            <AlignRight size={15} />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={toggleRtlBlock}
            className="h-8 px-2 rounded-lg hover:bg-muted text-[11px] font-bold text-foreground cursor-pointer"
            title="Basculer direction Arabe (RTL) / Français (LTR)"
          >
            RTL/LTR
          </button>

          <span className="h-5 w-px bg-border mx-1" />

          {/* Hyperlink & Image */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={openLinkPopover}
            className="h-8 px-2.5 rounded-lg hover:bg-[#2A7B7B]/12 text-[#2A7B7B] inline-flex items-center gap-1 text-xs font-bold cursor-pointer"
            title="Insérer un lien cliquable (Ctrl+K)"
          >
            <Link2 size={14} />
            <span className="hidden sm:inline">Lien</span>
          </button>

          <button
            type="button"
            disabled={isUploadingImg}
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelection();
            }}
            onClick={() => fileInputRef.current?.click()}
            className="h-8 px-2.5 rounded-lg bg-[#2A7B7B]/12 hover:bg-[#2A7B7B] text-[#2A7B7B] hover:text-white inline-flex items-center gap-1.5 text-xs font-bold transition cursor-pointer disabled:opacity-60"
            title="Insérer une image"
          >
            {isUploadingImg ? (
              <LoaderCircle size={14} className="animate-spin" />
            ) : (
              <ImagePlus size={14} />
            )}
            <span>{isUploadingImg ? "Upload..." : "Image"}</span>
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execCmd("removeFormat")}
            className="size-8 rounded-lg hover:bg-muted grid place-items-center text-muted-foreground cursor-pointer"
            title="Effacer la mise en forme"
          >
            <RemoveFormatting size={15} />
          </button>
        </div>

        {/* Inline Hyperlink Editor Popover Bar */}
        {linkPopoverOpen && (
          <form
            onSubmit={handleApplyLink}
            className="flex flex-wrap items-center gap-2 pt-2 border-t border-border text-xs"
          >
            <Link2 size={14} className="text-[#2A7B7B] shrink-0" />
            <input
              type="text"
              value={linkTextInput}
              onChange={(e) => setLinkTextInput(e.target.value)}
              placeholder="Texte affiché"
              className="h-8 px-2.5 rounded-lg border border-border bg-background w-40 outline-none focus:border-[#2A7B7B]"
            />
            <input
              type="url"
              required
              autoFocus
              value={linkUrlInput}
              onChange={(e) => setLinkUrlInput(e.target.value)}
              placeholder="https://source-ou-concurrent.com"
              className="h-8 px-2.5 rounded-lg border border-border bg-background flex-1 min-w-0 md:min-w-[200px] outline-none focus:border-[#2A7B7B]"
            />
            <Button
              type="submit"
              size="sm"
              className="h-8 rounded-lg bg-[#2A7B7B] hover:bg-[#226666] text-white text-xs gap-1 cursor-pointer"
            >
              <Check size={13} />
              Appliquer
            </Button>
            {activeAnchorEl && (
              <>
                <a
                  href={activeAnchorEl.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-8 px-2.5 rounded-lg border border-border inline-flex items-center gap-1 hover:bg-muted font-semibold text-[#2A7B7B]"
                >
                  <ExternalLink size={12} />
                  Ouvrir
                </a>
                <button
                  type="button"
                  onClick={handleUnlinkActive}
                  className="h-8 px-2 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 inline-flex items-center gap-1 cursor-pointer"
                  title="Retirer le lien"
                >
                  <Link2Off size={13} />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setLinkPopoverOpen(false);
                setActiveAnchorEl(null);
              }}
              className="h-8 px-2.5 rounded-lg border border-border text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Fermer
            </button>
          </form>
        )}
      </div>

      {/* Google Docs Paper Canvas */}
      <div
        onDragOver={(e) => {
          if (e.dataTransfer?.types?.includes("Files")) {
            e.preventDefault();
            setIsDragging(true);
          }
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleEditorDrop}
        className={cn(
          "relative rounded-2xl border bg-white text-[#111827] shadow-sm transition-all min-h-[520px] p-6 sm:p-10",
          isDragging
            ? "border-2 border-dashed border-[#2A7B7B] bg-[#2A7B7B]/5"
            : "border-border"
        )}
      >
        {isDragging && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-2xl bg-[#2A7B7B]/10">
            <div className="rounded-2xl bg-white px-5 py-3 shadow-lg text-sm font-bold text-[#2A7B7B]">
              Déposez l&apos;image ici
            </div>
          </div>
        )}

        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={syncStatsAndEmit}
          onKeyUp={saveSelection}
          onMouseUp={saveSelection}
          onKeyDown={handleEditorKeyDown}
          onPaste={handleEditorPaste}
          onClick={handleEditorClick}
          data-placeholder="Commencez à rédiger votre analyse, collez une capture d'écran (Ctrl+V) ou insérez un lien (Ctrl+K)..."
          className={cn(
            "admin-scroll-region admin-research-editor min-h-[460px] outline-none leading-relaxed text-[15px]",
            "[&_h1]:text-3xl [&_h1]:font-extrabold [&_h1]:text-[#1A3C34] [&_h1]:my-3",
            "[&_h2]:text-2xl [&_h2]:font-bold [&_h2]:text-[#2A7B7B] [&_h2]:my-2.5",
            "[&_h3]:text-lg [&_h3]:font-bold [&_h3]:text-gray-900 [&_h3]:my-2",
            "[&_ul]:list-disc [&_ul]:pl-6 [&_ul]:my-2",
            "[&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:my-2",
            "[&_blockquote]:border-l-4 [&_blockquote]:border-[#2A7B7B] [&_blockquote]:bg-slate-50 [&_blockquote]:px-4 [&_blockquote]:py-2.5 [&_blockquote]:my-3 [&_blockquote]:italic [&_blockquote]:text-gray-700",
            "[&_hr]:my-5 [&_hr]:border-gray-200",
            "[&_a]:text-[#2A7B7B] [&_a]:underline [&_a]:cursor-pointer"
          )}
          style={{ fontFamily: "Inter, system-ui, sans-serif" }}
        />

        <div className="mt-6 pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-400">
          <span>
            Glissez-déposez ou collez une image avec Ctrl+V. Pour modifier un lien, cliquez dessus ou utilisez Ctrl+K.
          </span>
          <span className="font-mono font-semibold text-gray-500">
            {wordCount} mot{wordCount > 1 ? "s" : ""} • {docImages.length} image
            {docImages.length > 1 ? "s" : ""}
          </span>
        </div>
      </div>

      {/* Document Attached Images Gallery with Storage Cleanup Delete */}
      {docImages.length > 0 && (
        <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Images du document ({docImages.length})
            </h3>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 md:grid-cols-5 gap-3">
            {docImages.map((imgUrl, idx) => {
              const isCover =
                (coverImageUrl || docImages[0]) === imgUrl;
              const isDeleting = deletingImgUrl === imgUrl;
              return (
                <div
                  key={`${imgUrl}-${idx}`}
                  className={cn(
                    "group relative aspect-video rounded-xl overflow-hidden border bg-muted/30",
                    isCover ? "border-[#2A7B7B] ring-2 ring-[#2A7B7B]/30" : "border-border"
                  )}
                >
                  <img
                    src={imgUrl}
                    alt={`Asset ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-black/75 to-transparent flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() => onChangeCoverImage?.(imgUrl)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold cursor-pointer",
                        isCover
                          ? "bg-[#2A7B7B] text-white"
                          : "bg-black/50 text-white hover:bg-[#2A7B7B]"
                      )}
                      title="Définir comme miniature sur /research"
                    >
                      <Star size={10} />
                      {isCover ? "Couverture" : "Cover"}
                    </button>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => void handleRemoveImageFromDocAndStorage(imgUrl)}
                      className="size-6 rounded-md bg-rose-600 hover:bg-rose-700 text-white grid place-items-center cursor-pointer disabled:opacity-60"
                      title="Supprimer l’image"
                    >
                      {isDeleting ? (
                        <LoaderCircle size={11} className="animate-spin" />
                      ) : (
                        <Trash2 size={11} />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
