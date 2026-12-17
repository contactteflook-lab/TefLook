const fileIdPattern = /^[a-z0-9_-]{1,85}\.[a-z0-9]{1,8}$/i;

export function isResearchAssetId(value: unknown): value is string {
  return typeof value === "string" && fileIdPattern.test(value);
}

export function researchAssetIdFromUrl(value: string): string | null {
  try {
    const path = new URL(value, "https://research.invalid").pathname;
    const id = path.split("/").pop();
    return isResearchAssetId(id) ? id : null;
  } catch {
    return null;
  }
}

export function isResearchRecordId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
}

export function isOwnedResearchObject(path: string, ownerId: string, prefix: "doc" | "entry") {
  if (!isResearchRecordId(ownerId)) return false;
  const [folder, file, ...rest] = path.split("/");
  return rest.length === 0 && isResearchAssetId(file) && folder === `${prefix}-${ownerId}`;
}

export function researchStorageObjectPath(value: string, projectUrl: string, bucket: string): string | null {
  if (!projectUrl) return null;
  try {
    const project = new URL(projectUrl);
    const url = new URL(value);
    if (url.origin !== project.origin || url.username || url.password) return null;
    for (const mode of ["public", "sign"]) {
      const prefix = `/storage/v1/object/${mode}/${bucket}/`;
      if (url.pathname.startsWith(prefix)) {
        const path = url.pathname.slice(prefix.length);
        return /^[a-z0-9_-]+\/[a-z0-9_.-]+$/i.test(path) ? path : null;
      }
    }
  } catch {
    // Ignore links outside the configured storage project.
  }
  return null;
}
