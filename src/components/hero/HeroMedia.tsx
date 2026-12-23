import type { HeroFocal, HeroType } from "@/lib/hero";

export function HeroMedia({
  src, type, focal, priority = false,
}: {
  src: string;
  type: HeroType;
  focal: HeroFocal;
  priority?: boolean;
}) {
  const position = `${focal.x}% ${focal.y}%`;
  const style = { objectPosition: position, transformOrigin: position, transform: `scale(${focal.zoom})` };
  const className = "pointer-events-none absolute inset-0 size-full select-none object-cover";

  return type === "video" ? (
    <video className={className} style={style} src={src} autoPlay muted playsInline loop aria-hidden="true" />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element -- Hero uploads are already resized and encoded in WebP.
    <img className={className} style={style} src={src} alt="" draggable={false} fetchPriority={priority ? "high" : "auto"} />
  );
}
