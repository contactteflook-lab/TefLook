export const STOREFRONT_ORIGIN = "https://teflook.com";

export const STOREFRONT_SHARE_IMAGE = {
  url: "/images/teflook-social.jpg",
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
