"use client";

import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { ADMIN_AI_EXPERTS_PATH } from "@/lib/admin-config";
import { canAccessAdminPath } from "@/lib/admin-rbac";

const tokenEndpoint = "/api/admin/ai-experts-token";

export default function AiExpertsPage() {
  const { permissions, isSuperAdmin } = useAdminPermissions();
  if (!canAccessAdminPath(ADMIN_AI_EXPERTS_PATH, permissions, isSuperAdmin)) {
    return <p role="alert" className="text-sm">AI Experts Team access is required.</p>;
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
          setError(data.error || "Could not open AI Experts Team.");
          return;
        }
        setIframeUrl(data.iframeUrl);
      } catch {
        if (!controller.signal.aborted) setError("Could not open AI Experts Team.");
      }
    }

    void load();
    return () => controller.abort();
  }, []);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">AI Experts Team</h1>
        {iframeUrl && (
          <a
            href={`${tokenEndpoint}?open=1`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-current px-3 text-sm font-medium hover:underline"
          >
            Open in New Tab <ExternalLink size={14} aria-hidden="true" />
          </a>
        )}
      </div>
      {iframeUrl ? (
        <iframe
          src={iframeUrl}
          title="AI Experts Team workspace"
          referrerPolicy="no-referrer"
          className="block min-h-[calc(100vh-80px)] w-full rounded-xl border-0 bg-white"
        />
      ) : error ? (
        <p role="alert" className="text-sm">{error}</p>
      ) : (
        <p role="status" className="text-sm">Connecting to AI Experts Hub…</p>
      )}
    </section>
  );
}
