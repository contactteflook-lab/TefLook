import type { CSSProperties, ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";
import { defaultTrustBadges, layoutMediaUrl, layoutText, type LayoutLocale, type ProductLayout, type Section } from "@/lib/product-layout";
import { youtubeVideoId } from "@/lib/product-content";
import styles from "./product-layout.module.css";

export type ProductLayoutPreview = {
  device: "mobile" | "desktop";
  selected: string | null;
  select: (id: string) => void;
};

function SectionContent({ section, locale, fallback }: {
  section: Section;
  locale: LayoutLocale;
  fallback?: ReactNode;
}) {
  const title = layoutText(section.title, locale);
  const body = layoutText(section.body, locale);
  const media = layoutMediaUrl(section.media);
  const lines = body.split("\n").map((line) => line.trim()).filter(Boolean);
  const heading = title && <h2 className={styles.heading}>{title}</h2>;
  const paragraph = body && <p className="whitespace-pre-line">{body}</p>;
  const image = media && (
    // eslint-disable-next-line @next/next/no-img-element
    <img className={styles.media} src={media} alt={title} loading="lazy" decoding="async" />
  );

  switch (section.type) {
    case "announcement":
      return <>{heading}{paragraph || fallback}</>;
    case "gallery":
    case "buy":
    case "sticky":
      return <>{section.type === "gallery" && heading}{fallback}{section.type === "gallery" && paragraph}</>;
    case "imageText":
      return <div className={styles.split}>{image}<div>{heading}{paragraph}</div></div>;
    case "trust":
      return <>{heading}<ul className="list-inside list-disc">{lines.map((line, index) => (
        <li key={index}>{line}</li>
      ))}</ul></>;
    case "benefits":
      return <>{heading}{lines.length ? (
        <ul className={styles.tiles}>{lines.map((line, index) => (
          <li key={index} className={styles.tile}><CheckCircle2 size={18} aria-hidden="true" />{line}</li>
        ))}</ul>
      ) : fallback}</>;
    case "faq":
      return <>{heading}{lines.length ? lines.map((line, index) => {
        const [question, ...answer] = line.split("|");
        return <details className={styles.tile} key={index}>
          <summary className="cursor-pointer font-semibold">{question.trim()}</summary>
          <p className="mt-2">{answer.join("|").trim()}</p>
        </details>;
      }) : fallback}</>;
    case "comparison":
      return <>{heading}{lines.length > 0 && (
        <div className="overflow-x-auto"><table className={styles.table}>
          <thead><tr>{lines[0].split("|").map((cell, index) => <th key={index} scope="col">{cell.trim()}</th>)}</tr></thead>
          <tbody>{lines.slice(1).map((line, index) => (
            <tr key={index}>{line.split("|").map((cell, column) => <td key={column}>{cell.trim()}</td>)}</tr>
          ))}</tbody>
        </table></div>
      )}</>;
    case "video": {
      const youtube = youtubeVideoId(section.media);
      return <>{heading}{youtube ? (
        <iframe className={styles.video} loading="lazy" src={`https://www.youtube-nocookie.com/embed/${youtube}`}
          title={title || (locale === "ar" ? "فيديو المنتج" : "Vidéo produit")} allowFullScreen />
      ) : media && <video className={styles.video} src={media} controls preload="none" />}{paragraph}</>;
    }
    case "rich":
      return <>{heading}{image}{body ? <div className={styles.rich} dangerouslySetInnerHTML={{ __html: body }} /> : fallback}</>;
    case "reviews":
    case "recommendations":
      return <>{heading}{paragraph}{fallback}</>;
  }
}

export function ProductLayoutSections({ layout, locale, preview, renderSlot }: {
  layout: ProductLayout;
  locale: LayoutLocale;
  preview?: ProductLayoutPreview;
  renderSlot: (section: Section) => ReactNode;
}) {
  const { primary, accent, cta, scale, radius, spacing, shadow } = layout.theme;
  const theme = {
    "--layout-primary": primary, "--layout-accent": accent, "--layout-cta": cta,
    "--layout-scale": scale / 100, "--layout-radius": `${radius}px`, "--layout-spacing": `${spacing}px`,
    "--layout-shadow": shadow ? `0 4px ${shadow}px rgb(0 0 0 / 12%)` : "none",
  } as CSSProperties;

  return (
    <div className={styles.layout} style={theme} data-preview-device={preview?.device}
      onClickCapture={preview ? (event) => {
        if (!(event.target instanceof Element)) return;
        const section = event.target.closest<HTMLElement>("[data-layout-id]");
        if (section?.dataset.layoutId) preview.select(section.dataset.layoutId);
        if (event.target.closest("a")) {
          event.preventDefault();
          event.stopPropagation();
        }
      } : undefined}>
      <div className={styles.grid}>
        {layout.sections.map((section) => {
          if (section.hidden || (preview && section.device !== "all" && section.device !== preview.device)) return null;
          if (section.type === "trust") {
            const body = layoutText(section.body, locale);
            if (!body || Object.values(defaultTrustBadges).some((badges) => body === badges.join("\n"))) return null;
          }
          const slot = renderSlot(section);
          if (section.type === "sticky" && !slot) return null;
          return (
            <section key={section.id} data-layout-id={section.id} data-kind={section.type}
              data-device={section.device} data-selected={preview?.selected === section.id || undefined}
              className={styles.section}
              style={{ paddingBlockStart: section.top, paddingBlockEnd: section.bottom, backgroundColor: section.background || undefined, textAlign: section.align }}>
              {preview && (
                <button type="button" className={styles.select} onClick={() => preview.select(section.id)}
                  aria-label={locale === "ar" ? "اختيار القسم" : "Sélectionner la section"} />
              )}
              <SectionContent section={section} locale={locale} fallback={slot} />
            </section>
          );
        })}
      </div>
    </div>
  );
}
