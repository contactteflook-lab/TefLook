import { useTefLookLanguage } from "@/lib/teflook-language";

export function ProductReviewsHeading() {
  const { t } = useTefLookLanguage();

  return (
    <h2 dir="auto" className="mb-4 text-center font-display text-[clamp(1.35rem,3.2vw,2rem)] font-bold text-[#143631]">
      {t("reviews.title")}
    </h2>
  );
}
