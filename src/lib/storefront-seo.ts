export const STOREFRONT_ORIGIN = "https://www.teflook.com";

export const STOREFRONT_SHARE_IMAGE = {
  url: "/images/teflook-social.jpg?v=2",
  width: 1200,
  height: 630,
  alt: "TefLook – Développement et connexion de l’enfant",
};

export function productPath(handle: string) {
  return `/product/${encodeURIComponent(handle)}`;
}

export function collectionPath(slug: string) {
  return `/collections/${encodeURIComponent(slug)}`;
}

export function serializeJsonLd(data: object) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function storefrontBreadcrumbs(page: { name: string; path: string }) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { name: "Accueil", path: "/" },
      { name: "Collections", path: "/collections" },
      page,
    ].map(({ name, path }, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name,
      item: new URL(path, STOREFRONT_ORIGIN).href,
    })),
  };
}
