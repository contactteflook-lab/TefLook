const MAX_PROVIDER_BYTES = 768 * 1024;
const MAX_SERP_CONCURRENCY = 4;

export const MAX_SCAN_KEYWORDS = 5;
export const MAX_SYNTHESIS_TOKENS = 8192;
export const MAX_SYNTHESIS_CHARS = 96_000;

export function scanKeywords(input: string[]) {
  const keywords = new Set<string>();
  for (const raw of input) {
    const keyword = raw.trim().slice(0, 160);
    if (keyword) keywords.add(keyword);
    if (keywords.size === MAX_SCAN_KEYWORDS) break;
  }
  return [...keywords];
}

async function readProviderJson(response: Response) {
  if (!response.ok || Number(response.headers.get("content-length")) > MAX_PROVIDER_BYTES) {
    await response.body?.cancel().catch(() => {});
    return null;
  }
  const reader = response.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      size += value.byteLength;
      if (size > MAX_PROVIDER_BYTES) return null;
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function createSerpBudget(maxRequests: number) {
  const deadline = AbortSignal.timeout(20_000);
  const waiting: Array<() => void> = [];
  let active = 0;
  let remaining = maxRequests;

  return async (url: string, timeoutMs: number) => {
    if (remaining <= 0 || deadline.aborted) return null;
    remaining--;
    if (active >= MAX_SERP_CONCURRENCY) await new Promise<void>((resolve) => waiting.push(resolve));
    else active++;
    try {
      const signal = AbortSignal.any([deadline, AbortSignal.timeout(timeoutMs)]);
      signal.throwIfAborted();
      const response = await fetch(url, { signal, cache: "no-store", redirect: "error" });
      return await readProviderJson(response);
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}
