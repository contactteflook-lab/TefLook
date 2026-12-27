import {
  notificationSoundProfiles,
  type NotificationSound,
} from "@/lib/notification-sound-profile";

type Profile = keyof typeof notificationSoundProfiles;

const profiles = ["order", "default"] as const;
const pendingLifetimeMs = 5_000;
const recentIds = new Set<string>();
const nextPlayAt = { order: 0, default: 0 };
const pending = new Map<Profile, number>();
const buffers = new Map<Profile, Promise<AudioBuffer>>();
const elements = new Map<Profile, HTMLAudioElement>();
let context: AudioContext | undefined;

function soundUrl(profile: Profile) {
  return `/sounds/${notificationSoundProfiles[profile].file}`;
}

function getBuffer(profile: Profile, ctx: AudioContext) {
  let buffer = buffers.get(profile);
  if (!buffer) {
    buffer = fetch(soundUrl(profile))
      .then((response) => {
        if (!response.ok) throw new Error("Notification sound unavailable");
        return response.arrayBuffer();
      })
      .then((bytes) => ctx.decodeAudioData(bytes))
      .catch((error: unknown) => {
        buffers.delete(profile);
        throw error;
      });
    buffers.set(profile, buffer);
  }
  return buffer;
}

function getElement(profile: Profile) {
  let element = elements.get(profile);
  if (!element) {
    element = new Audio(soundUrl(profile));
    element.preload = "auto";
    element.volume = notificationSoundProfiles[profile].volume;
    elements.set(profile, element);
  }
  return element;
}

async function play(profile: Profile, expiresAt: number) {
  try {
    const ctx = context;
    if (ctx?.state === "running") {
      try {
        const buffer = await getBuffer(profile, ctx);
        if (Date.now() >= expiresAt || document.visibilityState !== "visible") return;
        if (ctx.state === "running") {
          const source = ctx.createBufferSource();
          const gain = ctx.createGain();
          source.buffer = buffer;
          gain.gain.value = notificationSoundProfiles[profile].volume;
          source.connect(gain).connect(ctx.destination);
          source.onended = () => {
            source.disconnect();
            gain.disconnect();
          };
          source.start();
          return;
        }
      } catch {
        // Fall back to the same file through HTMLAudioElement.
      }
    }

    if (Date.now() >= expiresAt || document.visibilityState !== "visible") return;
    const element = getElement(profile);
    element.currentTime = 0;
    await element.play();
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotAllowedError" &&
        Date.now() < expiresAt && !pending.has(profile)) {
      pending.set(profile, expiresAt);
    }
  }
}

export function playNotificationSound(event: NotificationSound) {
  if (typeof window === "undefined" || document.visibilityState !== "visible") return;

  const key = event.soundProfile === "order"
    ? `order:${event.orderId.trim()}`
    : event.notificationId && `default:${event.notificationId}`;
  if (key === "order:" || (key && recentIds.has(key))) return;
  if (key) {
    recentIds.add(key);
    if (recentIds.size > 512) recentIds.delete(recentIds.values().next().value!);
  }

  const now = Date.now();
  const { soundProfile } = event;
  if (now < nextPlayAt[soundProfile]) return;
  nextPlayAt[soundProfile] = now + notificationSoundProfiles[soundProfile].cooldownMs;
  pending.delete(soundProfile);
  void play(soundProfile, now + pendingLifetimeMs);
}

export function playPushNotificationSound(data: unknown) {
  if (!data || typeof data !== "object" || !("soundProfile" in data)) return;
  if (data.soundProfile === "default") {
    const notificationId = "notificationId" in data && typeof data.notificationId === "string"
      ? data.notificationId
      : undefined;
    playNotificationSound({ soundProfile: "default", notificationId });
  } else if (data.soundProfile === "order" && "orderId" in data && typeof data.orderId === "string") {
    playNotificationSound({ soundProfile: "order", orderId: data.orderId });
  }
}

export function listenForNotificationAudioUnlock() {
  function unlock(event: Event) {
    if (!event.isTrusted) return;
    const AudioContextClass = window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    const flushPending = () => {
      for (const [profile, expiresAt] of pending) {
        pending.delete(profile);
        void play(profile, expiresAt);
      }
    };

    try {
      if (AudioContextClass && (!context || context.state === "closed")) {
        buffers.clear();
        context = new AudioContextClass();
        for (const profile of profiles) void getBuffer(profile, context).catch(() => {});
      }
      if (context && context.state !== "running") {
        void context.resume().then(flushPending, flushPending);
        return;
      }
    } catch {
      // The gesture can still unlock the media element fallback.
    }
    flushPending();
  }

  window.addEventListener("click", unlock, true);
  window.addEventListener("keydown", unlock, true);
  return () => {
    window.removeEventListener("click", unlock, true);
    window.removeEventListener("keydown", unlock, true);
  };
}
