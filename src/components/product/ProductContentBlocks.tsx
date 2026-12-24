"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { localizeProductBlock, PRODUCT_CONTENT_API, youtubeVideoId, type ProductBlock } from "@/lib/product-content";
import { useTefLookLanguage, type Locale } from "@/lib/teflook-language";

const desktopQuery = "(min-width: 768px)";

function subscribeDesktop(callback: () => void) {
  const query = window.matchMedia(desktopQuery);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

function CustomCode({ block, height, locale }: {
  block: Extract<ProductBlock, { type: "code" }>; height: number; locale: Locale;
}) {
  const hasScript = !!block.js.trim();
  const [nonce] = useState(() => crypto.randomUUID());
  const css = block.css.replace(/<\/style/gi, "<\\/style");
  const js = block.js.replace(/<\/script/gi, "<\\/script");
  const scriptPolicy = hasScript ? `'nonce-${nonce}'` : "'none'";
  const source = `<!doctype html><html lang="${locale}" dir="${locale === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${scriptPolicy}; style-src 'unsafe-inline'; img-src https: data:; base-uri 'none'; form-action 'none'">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>body{margin:0;overflow-wrap:anywhere;font-family:system-ui,sans-serif}img{max-width:100%;height:auto}${css}</style>
    </head><body>${block.html}${hasScript ? `<script nonce="${nonce}">${js}</script>` : ""}</body></html>`;
  return <iframe title={block.title || (locale === "ar" ? "محتوى مخصص" : "Contenu personnalisé")} className="block w-full border-0"
    sandbox={hasScript ? "allow-scripts" : ""} referrerPolicy="no-referrer" loading="lazy" srcDoc={source} height={height} />;
}

function BlockBody({ block, height, locale }: { block: ProductBlock; height: number; locale: Locale }) {
  switch (block.type) {
    case "richText":
      return <div className="break-words leading-relaxed [&_h2]:text-xl [&_h2]:font-bold [&_h3]:text-lg [&_h3]:font-bold [&_li]:ms-5 [&_ol]:list-decimal [&_p+p]:mt-3 [&_ul]:list-disc [&_a]:underline"
        dangerouslySetInnerHTML={{ __html: block.html }} />;
    case "image":
    case "gif":
      return block.src ? (
        // eslint-disable-next-line @next/next/no-img-element -- Uploaded WebP and animated GIF are already served by object storage.
        <img src={block.src} alt={block.alt} loading="lazy" decoding="async" className="block h-auto w-full rounded-xl" />
      ) : null;
    case "youtube": {
      const id = youtubeVideoId(block.video);
      return id ? <iframe className="aspect-video w-full rounded-xl border-0 bg-black"
        title={block.title || (locale === "ar" ? "فيديو يوتيوب" : "Vidéo YouTube")} loading="lazy" allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture; fullscreen"
        src={`https://www.youtube-nocookie.com/embed/${id}?controls=0&rel=0&playsinline=1&iv_load_policy=3`} /> : null;
    }
    case "code":
      return <CustomCode block={block} height={height} locale={locale} />;
  }
}

export function ProductContentBlocks({ productId }: { productId: string }) {
  const { locale, direction } = useTefLookLanguage();
  const [blocks, setBlocks] = useState<ProductBlock[]>([]);
  const screen = useSyncExternalStore(subscribeDesktop,
    () => window.matchMedia(desktopQuery).matches, () => false) ? "desktop" : "mobile";

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`${PRODUCT_CONTENT_API}?id=${encodeURIComponent(productId)}`, {
          cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) return;
        const data: { blocks: ProductBlock[] } = await response.json();
        if (!controller.signal.aborted) setBlocks(data.blocks);
      } catch {
        // The product and its checkout remain available if the editorial content is unavailable.
      }
    }
    void load();
    return () => controller.abort();
  }, [productId, locale]);

  const visible = blocks.filter((block) => block[screen].visible).sort((a, b) => a[screen].order - b[screen].order);
  if (!visible.length) return null;

  return (
    <section dir={direction} aria-label={locale === "ar" ? "معلومات إضافية عن المنتج" : "Informations complémentaires sur le produit"}
      className="store-shell">
      {visible.map((storedBlock) => {
        const block = localizeProductBlock(storedBlock, locale);
        const { width, spacing, align, height } = block[screen];
        const alignment = align === "center" ? "mx-auto" : align === "start" ? "me-auto" : "ms-auto";
        return (
          <div key={block.id} className={alignment} style={{ width: `${width}%`, paddingBlock: spacing }}>
            {block.title && <h2 dir="auto" className="mb-3 font-display text-xl font-bold">{block.title}</h2>}
            <BlockBody block={block} height={height} locale={locale} />
            {block.href && <a dir="auto" href={block.href} className="mt-3 inline-block font-medium text-primary underline underline-offset-2">
              {block.linkLabel || (locale === "ar" ? "معرفة المزيد" : "En savoir plus")}
            </a>}
          </div>
        );
      })}
    </section>
  );
}
