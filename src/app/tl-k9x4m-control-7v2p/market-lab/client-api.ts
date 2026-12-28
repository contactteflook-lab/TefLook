import { adminFetch } from "@/lib/admin-offline";

export async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await adminFetch(url, { cache: "no-store", ...options });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw { code: body?.code ?? (response.status === 401 || response.status === 403 ? "forbidden" : undefined), detail: body?.error };
  return body as T;
}

export function post<T>(url: string, data: unknown) {
  return request<T>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
}
