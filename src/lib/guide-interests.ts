import type { GuideCard } from "./guides";

const historyKey = "teflook-guide-interests";
type GuideVisit = Pick<GuideCard, "slug" | "pillar_slug" | "age_stages">;
type Interests = { guides: GuideVisit[]; productPillars: string[] };

export function readGuideInterests(): Interests {
  try {
    const stored = JSON.parse(localStorage.getItem(historyKey) ?? "null");
    if (Array.isArray(stored?.guides) && Array.isArray(stored?.productPillars)) {
      const guides = stored.guides.filter((visit: GuideVisit) =>
        visit && typeof visit.slug === "string" && Array.isArray(visit.age_stages));
      return { guides, productPillars: stored.productPillars.filter((pillar: unknown) => typeof pillar === "string") };
    }
  } catch {}
  return { guides: [], productPillars: [] };
}

function saveInterests(interests: Interests) {
  try { localStorage.setItem(historyKey, JSON.stringify(interests)); } catch {}
}

export function rememberGuide(guide: GuideVisit) {
  const interests = readGuideInterests();
  const { slug, pillar_slug, age_stages } = guide;
  interests.guides = [{ slug, pillar_slug, age_stages }, ...interests.guides.filter((entry) => entry.slug !== slug)].slice(0, 10);
  saveInterests(interests);
}

export function rememberProductPillar(pillar: string) {
  const interests = readGuideInterests();
  interests.productPillars = [pillar, ...interests.productPillars.filter((entry) => entry !== pillar)].slice(0, 6);
  saveInterests(interests);
}

export function rankGuideCards(cards: GuideCard[], current: GuideVisit, interests: Interests) {
  const pillars = new Set([current.pillar_slug, ...interests.guides.map((visit) => visit.pillar_slug), ...interests.productPillars]);
  const ages = new Set([...current.age_stages, ...interests.guides.flatMap((visit) => visit.age_stages)]);
  const matchesPillar = (card: GuideCard) => Number(Boolean(card.pillar_slug && pillars.has(card.pillar_slug)));
  const matchesAge = (card: GuideCard) => Number(card.age_stages.some((age) => ages.has(age)));
  return cards.filter((card) => card.slug !== current.slug).sort((a, b) =>
    matchesPillar(b) - matchesPillar(a) ||
    matchesAge(b) - matchesAge(a) ||
    Number(b.is_recommended) - Number(a.is_recommended) ||
    b.view_count - a.view_count ||
    (b.published_at ?? "").localeCompare(a.published_at ?? "") ||
    a.slug.localeCompare(b.slug)
  ).slice(0, 3);
}
