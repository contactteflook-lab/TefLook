export const HERO_CONFIGURATION_TABLE = "hero_configuration";
export const HERO_CONFIGURATION_ID = true;
export const HERO_MAX_SLIDES = 3;
export const HERO_MIN_INTERVAL = 3;
export const HERO_MAX_INTERVAL = 15;
export const HERO_MAX_DIMENSION = 1920;
export const HERO_IMAGE_MAX_BYTES = 1024 * 1024;
export const HERO_VIDEO_MAX_BYTES = 4 * 1024 * 1024;
export const HERO_VIDEO_MAX_SECONDS = 15;
export const HERO_MOBILE_QUERY = "(max-width: 47.999rem)";

export type HeroType = "image" | "video";
export type HeroView = "desktop" | "mobile";

export const HERO_DIMENSIONS = {
  desktop: { image: [1920, 820], video: [1920, 1080] },
  mobile: { image: [1080, 1350], video: [1080, 1920] },
} as const;

export type HeroFocal = { x: number; y: number; zoom: number };
export const DEFAULT_HERO_FOCAL: HeroFocal = { x: 50, y: 50, zoom: 1 };

export type HeroSlide = {
  id: string;
  url: string;
  focalDesktop: HeroFocal;
  focalMobile: HeroFocal;
};

export type HeroGroup<Slide = HeroSlide> = { type: HeroType; slides: Slide[] };
export type HeroConfig<Slide = HeroSlide> = { intervalSeconds: number } & (
  | { mode: "shared"; shared: HeroGroup<Slide> }
  | { mode: "separate"; desktop: HeroGroup<Slide>; mobile: HeroGroup<Slide> }
);

export const DEFAULT_HERO_CONFIG: HeroConfig = {
  mode: "shared",
  intervalSeconds: 5,
  shared: { type: "image", slides: [] },
};

export function heroFocal(slide: HeroSlide, view: HeroView) {
  return view === "desktop" ? slide.focalDesktop : slide.focalMobile;
}

export function heroAspect(view: HeroView, type: HeroType) {
  return HERO_DIMENSIONS[view][type].join(" / ");
}
