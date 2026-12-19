type PollOptions = {
  delay: number;
  failureDelays: readonly [number, ...number[]];
  initialDelay?: number;
  initialOfflineRead?: boolean;
};

export function startVisiblePolling(
  read: (signal: AbortSignal) => Promise<void>,
  { delay, failureDelays, initialDelay = 0, initialOfflineRead = false }: PollOptions,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: AbortController | undefined;
  let failures = 0;
  let stopped = false;
  let refreshRequested = false;
  let mayReadOffline = initialOfflineRead;

  function available() {
    return !stopped && !document.hidden && (navigator.onLine || mayReadOffline);
  }

  function schedule(wait: number) {
    clearTimeout(timer);
    if (!available() || pending) return;
    timer = setTimeout(() => { void run(); }, wait);
  }

  async function run() {
    if (!available() || pending) return;
    const controller = new AbortController();
    pending = controller;
    mayReadOffline = false;
    refreshRequested = false;
    let nextDelay = delay;
    try {
      await read(controller.signal);
      if (!controller.signal.aborted) failures = 0;
    } catch {
      if (!controller.signal.aborted) {
        nextDelay = failureDelays[Math.min(failures, failureDelays.length - 1)];
        failures = Math.min(failures + 1, failureDelays.length);
      }
    } finally {
      pending = undefined;
      schedule(refreshRequested ? 0 : nextDelay);
    }
  }

  function refresh() {
    if (!available()) return;
    refreshRequested = true;
    schedule(0);
  }

  function handleAvailability() {
    if (!available()) {
      clearTimeout(timer);
      pending?.abort();
      return;
    }
    refresh();
  }

  document.addEventListener("visibilitychange", handleAvailability);
  window.addEventListener("online", handleAvailability);
  window.addEventListener("offline", handleAvailability);
  schedule(initialDelay);

  return {
    refresh,
    stop() {
      stopped = true;
      clearTimeout(timer);
      pending?.abort();
      document.removeEventListener("visibilitychange", handleAvailability);
      window.removeEventListener("online", handleAvailability);
      window.removeEventListener("offline", handleAvailability);
    },
  };
}
