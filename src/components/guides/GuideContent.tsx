import Image from "next/image";
import { BookOpen } from "lucide-react";
import { guideImageUrl, type Guide } from "@/lib/guides";

export function GuideCover({ url, alt, priority = false, placeholder = false }: {
  url: string | null; alt?: string | null; priority?: boolean; placeholder?: boolean;
}) {
  const src = guideImageUrl(url);
  if (!src && !placeholder) return null;
  const r2Base = process.env.NEXT_PUBLIC_STOREFRONT_R2_IMAGE_BASE;
  const sizes = priority ? "(min-width: 768px) 728px, 100vw" : "(min-width: 1024px) 360px, (min-width: 640px) 50vw, 100vw";
  const loading = priority ? "eager" : "lazy";
  const fetchPriority = priority ? "high" : undefined;
  return (
    <div className="relative grid aspect-[16/9] place-items-center overflow-hidden bg-[#4B9393]/10">
      {src ? (r2Base && src.startsWith(r2Base + "guides/")
        ? <Image src={src} alt={alt ?? ""} fill className="object-cover" decoding="async" sizes={sizes} loading={loading} fetchPriority={fetchPriority} />
        // Legacy covers can live on hosts outside Next's image allowlist.
        // eslint-disable-next-line @next/next/no-img-element
        : <img src={src} alt={alt ?? ""} className="absolute inset-0 size-full object-cover" decoding="async" loading={loading} fetchPriority={fetchPriority} />)
        : <BookOpen aria-hidden="true" size={38} strokeWidth={1.4} className="text-[#4B9393]" />}
    </div>
  );
}
export function visibleGuideFaqs(items: Guide["faq_items"]) {
  return Array.isArray(items) ? items.filter((item) =>
    item && typeof item.question === "string" && item.question.trim() &&
    typeof item.answer === "string" && item.answer.trim()
  ) : [];
}

export function QuickAnswer({ answer, isAr = false }: { answer: string; isAr?: boolean }) {
  return answer ? (
    <section aria-labelledby="guide-quick-answer" className="rounded-2xl border-s-4 border-[#F67D56] bg-[#4B9393]/10 p-5 sm:p-7">
      <h2 id="guide-quick-answer" className="mb-2 text-lg font-bold">{isAr ? "إجابة سريعة" : "Réponse rapide"}</h2>
      <p dir="auto" className="whitespace-pre-line wrap-anywhere leading-relaxed">{answer}</p>
    </section>
  ) : null;
}

export function GuideFaqs({ items, isAr = false }: { items: Guide["faq_items"]; isAr?: boolean }) {
  const faqs = visibleGuideFaqs(items);
  if (!faqs.length) return null;
  return (
    <section aria-labelledby="guide-faqs" className="space-y-3">
      <h2 id="guide-faqs" className="mb-4 text-2xl font-bold">{isAr ? "الأسئلة الشائعة" : "Questions fréquentes"}</h2>
      {faqs.map(({ question, answer, question_ar, answer_ar }, index) => (
        <details key={index} className="rounded-xl border border-current/20">
          <summary dir="auto" className="cursor-pointer px-4 py-3 font-semibold wrap-anywhere">{isAr && question_ar?.trim() ? question_ar : question}</summary>
          <p dir="auto" className="whitespace-pre-line wrap-anywhere px-4 pb-4 leading-relaxed">{isAr && answer_ar?.trim() ? answer_ar : answer}</p>
        </details>
      ))}
    </section>
  );
}
