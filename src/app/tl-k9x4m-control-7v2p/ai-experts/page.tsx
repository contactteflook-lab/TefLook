"use client";

import { useContext, useEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminThemeContext } from "@/components/admin/AdminThemeContext";
import { ADMIN_AI_EXPERTS_PATH } from "@/lib/admin-config";
import { canAccessAdminPath } from "@/lib/admin-rbac";

const tokenEndpoint = "/api/admin/ai-experts-token";

export default function AiExpertsPage() {
  const { permissions, isSuperAdmin } = useAdminPermissions();
  if (!canAccessAdminPath(ADMIN_AI_EXPERTS_PATH, permissions, isSuperAdmin)) {
    return <p role="alert" className="text-sm">AI Experts access required.</p>;
  }

  return <AiExpertsWorkspace />;
}

function AiExpertsWorkspace() {
  const [iframeUrl, setIframeUrl] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const response = await fetch(tokenEndpoint, {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok || typeof data.iframeUrl !== "string") {
          setError(data.error || "Could not open AI Experts.");
          return;
        }
        setIframeUrl(data.iframeUrl);
      } catch {
        if (!controller.signal.aborted) setError("Could not open AI Experts.");
      }
    }

    void load();
    return () => controller.abort();
  }, []);

  return (
    <section className="min-w-0 space-y-3 md:space-y-5">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <h1>AI Experts</h1>
        {iframeUrl && (
          <a
            href={`${tokenEndpoint}?open=1`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 self-start items-center justify-center gap-2 rounded-lg border border-current px-3 text-sm font-medium hover:underline md:min-h-9 md:w-auto"
          >
            Open new tab <ExternalLink size={14} aria-hidden="true" />
          </a>
        )}
      </div>
      {iframeUrl ? (
        <ThemedWorkspaceFrame url={iframeUrl} />
      ) : error ? (
        <p role="alert" className="text-sm">{error}</p>
      ) : (
        <p role="status" className="text-sm">Connecting to AI Experts…</p>
      )}
    </section>
  );
}

function ThemedWorkspaceFrame({ url }: { url: string }) {
  const theme = useContext(AdminThemeContext);
  const iframe = useRef<HTMLIFrameElement>(null);
  // Set the initial theme before navigation, then sync without reloading the workspace.
  const [src] = useState(() => {
    const themedUrl = new URL(url);
    themedUrl.searchParams.set("theme", theme);
    return themedUrl.toString();
  });

  useEffect(() => {
    iframe.current?.contentWindow?.postMessage({ type: "teflook-theme", theme }, "*");
  }, [theme]);

  return (
    <iframe
      ref={iframe}
      src={src}
      onLoad={() => iframe.current?.contentWindow?.postMessage({ type: "teflook-theme", theme }, "*")}
      title="AI Experts Team workspace"
      referrerPolicy="no-referrer"
      className="block h-[max(20rem,calc(100dvh-10rem))] w-full min-w-0 rounded-xl border-0 bg-card lg:h-[max(30rem,calc(100dvh-9rem))]"
    />
  );
}
