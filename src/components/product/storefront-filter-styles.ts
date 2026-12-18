import { cn } from "@/lib/utils";

export function storefrontAgePill(active: boolean, isAr: boolean) {
  return cn(
    "shrink-0 whitespace-nowrap rounded-full border px-3.5 py-1.5 font-display text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4B9393] sm:px-4 sm:py-2 sm:text-sm",
    active
      ? "border-[#4B9393] bg-[#4B9393] text-white shadow-[0_4px_12px_-2px_rgba(75,147,147,0.4)]"
      : "border-slate-200/90 bg-white text-[#1A3C34] hover:border-[#4B9393] hover:text-[#4B9393]",
    isAr && "font-sans",
  );
}
