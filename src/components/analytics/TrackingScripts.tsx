"use client";

import React, { useEffect, useMemo, useRef } from "react";
import Script from "next/script";
import { usePathname } from "next/navigation";
import { ADMIN_BASE_PATH } from "@/lib/admin-config";
import {
  extractScriptSnippetsFromHtml,
  trackEcommerceEvent,
  type TrackingPixelsConfig,
} from "@/lib/tracking-pixels";

export interface TrackingScriptsProps {
  config: TrackingPixelsConfig;
}

export function TrackingScripts({ config }: TrackingScriptsProps) {
  const pathname = usePathname() || "/";
  const isAdmin = pathname.startsWith(ADMIN_BASE_PATH);
  const lastTrackedPathRef = useRef<string | null>(null);

  const metaId = config.meta_enabled ? config.meta_pixel_id.trim() : "";
  const tiktokId = config.tiktok_enabled ? config.tiktok_pixel_id.trim() : "";
  const googleAdsId = config.google_enabled ? config.google_ads_id.trim() : "";
  const ga4Id = config.ga4_enabled ? config.ga4_measurement_id.trim() : "";
  const snapId = config.snapchat_enabled ? config.snapchat_pixel_id.trim() : "";
  const primaryGtagId = ga4Id || googleAdsId;

  const customScripts = useMemo(
    () => extractScriptSnippetsFromHtml(config.custom_head_scripts || ""),
    [config.custom_head_scripts]
  );

  // Sync runtime config on window so trackEcommerceEvent knows GA4 & Google Ads conversion labels
  useEffect(() => {
    if (typeof window !== "undefined") {
      window.__TEFLOOK_PIXELS_CONFIG__ = config;
    }
  }, [config]);

  // Trigger PageView on Next.js client-side route transitions (skipping initial mount since base scripts fire PageView on init)
  useEffect(() => {
    if (isAdmin) return;
    if (lastTrackedPathRef.current === null) {
      lastTrackedPathRef.current = pathname;
      return;
    }
    if (lastTrackedPathRef.current === pathname) return;
    lastTrackedPathRef.current = pathname;
    trackEcommerceEvent("PageView", { pagePath: pathname });
  }, [pathname, isAdmin]);

  if (isAdmin) {
    return null;
  }

  return (
    <>
      {/* 1. Meta / Facebook Pixel */}
      {metaId && (
        <Script
          id="teflook-meta-pixel"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              !function(f,b,e,v,n,t,s)
              {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
              n.callMethod.apply(n,arguments):n.queue.push(arguments)};
              if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
              n.queue=[];t=b.createElement(e);t.async=!0;
              t.src=v;s=b.getElementsByTagName(e)[0];
              s.parentNode.insertBefore(t,s)}(window, document,'script',
              'https://connect.facebook.net/en_US/fbevents.js');
              fbq('init', ${JSON.stringify(metaId)});
              fbq('track', 'PageView');
            `,
          }}
        />
      )}

      {/* 2. TikTok Ads Pixel */}
      {tiktokId && (
        <Script
          id="teflook-tiktok-pixel"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              !function (w, d, t) {
                w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];
                ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"];
                ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};
                for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);
                ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e};
                ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js",o=n&&n.partner;
                ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=r,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};
                var a=document.createElement("script");a.type="text/javascript",a.async=!0,a.src=r+"?sdkid="+e+"&lib="+t;
                var s=document.getElementsByTagName("script")[0];s.parentNode.insertBefore(a,s)};
                ttq.load(${JSON.stringify(tiktokId)});
                ttq.page();
              }(window, document, 'ttq');
            `,
          }}
        />
      )}

      {/* 3. Google Tag (GA4 + Google Ads) */}
      {primaryGtagId && (
        <>
          <Script
            id="teflook-gtag-src"
            strategy="afterInteractive"
            src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(
              primaryGtagId
            )}`}
          />
          <Script
            id="teflook-gtag-init"
            strategy="afterInteractive"
            dangerouslySetInnerHTML={{
              __html: `
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                window.gtag = window.gtag || gtag;
                gtag('js', new Date());
                ${ga4Id ? `gtag('config', ${JSON.stringify(ga4Id)});` : ""}
                ${
                  googleAdsId
                    ? `gtag('config', ${JSON.stringify(googleAdsId)});`
                    : ""
                }
              `,
            }}
          />
        </>
      )}

      {/* 4. Snapchat Pixel */}
      {snapId && (
        <Script
          id="teflook-snap-pixel"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              (function(e,t,n){if(e.snaptr)return;var a=e.snaptr=function()
              {a.handleRequest?a.handleRequest.apply(a,arguments):a.queue.push(arguments)};
              a.queue=[];var s='script';var r=t.createElement(s);r.async=!0;
              r.src=n;var u=t.getElementsByTagName(s)[0];
              u.parentNode.insertBefore(r,u);})(window,document,
              'https://sc-static.net/scevent.min.js');
              snaptr('init', ${JSON.stringify(snapId)});
              snaptr('track', 'PAGE_VIEW');
            `,
          }}
        />
      )}

      {/* 5. Custom External & Inline Scripts from custom_head_scripts */}
      {customScripts.externalSrcs.map((src, idx) => (
        <Script
          key={`custom-src-${idx}`}
          id={`teflook-custom-src-${idx}`}
          strategy="afterInteractive"
          src={src}
        />
      ))}
      {customScripts.inlineCodes.map((code, idx) => (
        <Script
          key={`custom-inline-${idx}`}
          id={`teflook-custom-inline-${idx}`}
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{ __html: code }}
        />
      ))}
    </>
  );
}
