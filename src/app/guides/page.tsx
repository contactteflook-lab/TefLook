import type { Metadata } from "next";
import Link from "next/link";
import { GuideCover } from "@/components/guides/GuideContent";
import { CHILD_STORE_CATEGORIES } from "@/lib/teflook-categories";
import { GUIDE_AGES, guideAgeLabel, guidePageNumber, guidePath, type GuideAge } from "@/lib/guides";
import { getPublishedGuideCards } from "@/lib/guides-server";
import { STOREFRONT_SHARE_IMAGE } from "@/lib/storefront-seo";

const title = "Guides pour les familles | TefLook";
const description = "Des repères et des activités sans écran pour accompagner les 3–14 ans au quotidien, de la créativité à l’autonomie et à la confiance.";
export const metadata: Metadata = {
  title, description,
  alternates: { canonical: "/guides" },
  openGraph: { title, description, url: "/guides", type: "website", siteName: "TefLook", images: [STOREFRONT_SHARE_IMAGE] },
  twitter: { title, description, card: "summary_large_image", images: [STOREFRONT_SHARE_IMAGE] },
};

function filterHref(age?: GuideAge, pillar?: string, page = 1) {
  const query = new URLSearchParams();
  if (age) query.set("age", age);
  if (pillar) query.set("pilier", pillar);
  if (page > 1) query.set("page", String(page));
  return query.size ? `/guides?${query}` : "/guides";
}

function FilterLink({ href, active, label }: { href: string; active: boolean; label: string }) {
  return (
    <Link href={href} aria-current={active ? "true" : undefined}
      className={`rounded-full border px-3.5 py-2 text-sm font-semibold transition-colors ${active ? "border-[#1A3C34] bg-[#1A3C34] text-white" : "border-[#4B9393]/45 bg-white hover:bg-[#4B9393]/10"}`}>
      {label}
    </Link>
  );
}

export default async function GuidesPage({ searchParams }: {
  searchParams: Promise<{ age?: string | string[]; pilier?: string | string[]; page?: string | string[] }>;
}) {
  const query = await searchParams;
  const age = GUIDE_AGES.find((value) => value === query.age);
  const pillar = CHILD_STORE_CATEGORIES.find(({ slug }) => slug === query.pilier)?.slug;
  const page = guidePageNumber(typeof query.page === "string" ? query.page : null);
  const { guides, hasNext } = await getPublishedGuideCards(age, pillar, page);

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-10 sm:px-8 sm:py-16">
      <div className="border-s-4 border-[#F67D56] ps-5 sm:ps-7">
        <h1 className="font-display text-4xl font-bold tracking-tight sm:text-6xl">Guides pour les familles</h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed">Des idées d’activités et des repères pour grandir, gagner en autonomie et partager des moments en famille.</p>
      </div>
      <div className="mt-9 space-y-5">
        <nav aria-label="Filtrer par âge" className="space-y-2">
          <p className="text-sm font-bold">Âge</p>
          <div className="flex flex-wrap gap-2">
            <FilterLink href={filterHref(undefined, pillar)} active={!age} label="Tous" />
            {GUIDE_AGES.map((value) => <FilterLink key={value} href={filterHref(value, pillar)} active={age === value} label={guideAgeLabel(value)} />)}
          </div>
        </nav>
        <nav aria-label="Filtrer par pilier" className="space-y-2">
          <p className="text-sm font-bold">Pilier</p>
          <div className="flex flex-wrap gap-2">
            <FilterLink href={filterHref(age)} active={!pillar} label="Tous les piliers" />
            {CHILD_STORE_CATEGORIES.map(({ slug, titleFr }) => <FilterLink key={slug} href={filterHref(age, slug)} active={pillar === slug} label={titleFr} />)}
          </div>
        </nav>
      </div>
      {guides.length ? (
        <ul className="mt-9 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {guides.map((guide) => {
            const category = CHILD_STORE_CATEGORIES.find(({ slug }) => slug === guide.pillar_slug);
            return (
              <li key={guide.slug} className="overflow-hidden rounded-2xl border border-[#4B9393]/25 bg-white">
                <Link href={guidePath(guide.slug)} className="group block h-full">
                  <GuideCover url={guide.cover_image_url} />
                  <div className="space-y-2 p-5">
                    <p className="text-sm font-semibold">{[category?.titleFr, ...guide.age_stages.map(guideAgeLabel)].filter(Boolean).join(" · ")}</p>
                    <h2 className="font-display text-xl font-bold wrap-anywhere group-hover:underline">{guide.title_fr}</h2>
                    {guide.excerpt_fr && <p className="leading-relaxed wrap-anywhere">{guide.excerpt_fr}</p>}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <section className="mt-9 rounded-2xl border border-dashed border-[#4B9393]/55 bg-white p-7 sm:p-10">
          <h2 className="text-xl font-bold">{age || pillar || page > 1 ? "Aucun guide pour cette sélection" : "Les premiers guides arrivent bientôt"}</h2>
          {age || pillar || page > 1 ? <Link href="/guides" className="mt-3 inline-block font-semibold underline">Voir tous les guides</Link> :
            <p className="mt-2">Revenez découvrir nos idées et activités à partager en famille.</p>}
        </section>
      )}
      {(page > 1 || hasNext) && <nav aria-label="Pagination des guides" className="mt-8 flex flex-wrap gap-4 font-semibold">
        {page > 1 && <Link className="underline" href={filterHref(age, pillar, page - 1)}>Page précédente</Link>}
        {hasNext && <Link className="underline" href={filterHref(age, pillar, page + 1)}>Page suivante</Link>}
      </nav>}
    </main>
  );
}
