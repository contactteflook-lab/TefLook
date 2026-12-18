import Image from "next/image";
import { GuideMarkdown } from "./GuideMarkdown";
import { guideImageUrl, type Guide } from "@/lib/guides";

export function GuideCover({ url, priority = false }: { url: string | null; priority?: boolean }) {
  const src = guideImageUrl(url);
  if (!src) return null;
  return (
    <div className="relative aspect-[16/9] overflow-hidden bg-[#4B9393]/10">
      <Image src={src} alt="" fill unoptimized className="object-cover"
        loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : undefined} />
    </div>
  );
}

export function visibleGuideFaqs(items: Guide["faq_items"]) {
  return Array.isArray(items) ? items.filter((item) =>
    item && typeof item.question === "string" && item.question.trim() &&
    typeof item.answer === "string" && item.answer.trim()
  ) : [];
}

export function QuickAnswer({ answer }: { answer: string }) {
  return answer ? (
    <section aria-labelledby="guide-quick-answer" className="rounded-2xl border-s-4 border-[#F67D56] bg-[#4B9393]/10 p-5 sm:p-7">
      <h2 id="guide-quick-answer" className="mb-2 text-lg font-bold">Réponse rapide</h2>
      <p className="whitespace-pre-line wrap-anywhere leading-relaxed">{answer}</p>
    </section>
  ) : null;
}

export function GuideFaqs({ items }: { items: Guide["faq_items"] }) {
  const faqs = visibleGuideFaqs(items);
  if (!faqs.length) return null;
  return (
    <section aria-labelledby="guide-faqs" className="space-y-3">
      <h2 id="guide-faqs" className="mb-4 text-2xl font-bold">Questions fréquentes</h2>
      {faqs.map(({ question, answer }, index) => (
        <details key={index} className="rounded-xl border border-current/20">
          <summary className="cursor-pointer px-4 py-3 font-semibold wrap-anywhere">{question}</summary>
          <p className="whitespace-pre-line wrap-anywhere px-4 pb-4 leading-relaxed">{answer}</p>
        </details>
      ))}
    </section>
  );
}

export { GuideMarkdown };
