import { guideBodyHtml } from "@/lib/guide-body";

export const guideBodyClass = "space-y-4 wrap-anywhere leading-relaxed [&_a]:font-semibold [&_a]:text-[#316c6c] [&_a]:underline [&_blockquote]:border-s-4 [&_blockquote]:border-[#4B9393] [&_blockquote]:ps-4 [&_h2]:text-2xl [&_h3]:text-xl [&_h4]:text-lg [&_:is(h2,h3,h4,h5,h6)]:mt-8 [&_:is(h2,h3,h4,h5,h6)]:font-bold [&_img]:mx-auto [&_img]:my-5 [&_img]:block [&_img]:max-w-full [&_img]:rounded-xl [&_ol]:list-decimal [&_ol]:ps-6 [&_pre]:overflow-x-auto [&_pre]:whitespace-pre [&_ul]:list-disc [&_ul]:ps-6";

export function GuideMarkdown({ source }: { source: string }) {
  return <div className={guideBodyClass} dangerouslySetInnerHTML={{ __html: guideBodyHtml(source) }} />;
}
