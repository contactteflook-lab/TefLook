"use client";

import { useContext, useEffect, useRef, useState } from "react";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminThemeContext } from "@/components/admin/AdminThemeContext";
import { ADMIN_AI_EXPERTS_PATH } from "@/lib/admin-config";
import { canAccessAdminPath } from "@/lib/admin-rbac";
import { ADMIN_CONNECTION_REQUIRED, adminFetch } from "@/lib/admin-offline";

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
      if (!navigator.onLine) {
        setError(ADMIN_CONNECTION_REQUIRED);
        return;
      }
      try {
        const response = await adminFetch(tokenEndpoint, {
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

  if (iframeUrl) return <ThemedWorkspaceFrame url={iframeUrl} />;
  if (error) return <p role="alert" className="p-3 text-sm">{error}</p>;

  return (
    <p role="status" className="p-3 text-sm">Connecting to AI Experts…</p>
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
      className="block h-full w-full rounded-none border-0"
    />
  );
}
