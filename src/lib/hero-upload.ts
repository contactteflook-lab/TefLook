import {
  HERO_IMAGE_MAX_BYTES, HERO_MAX_DIMENSION, HERO_VIDEO_MAX_BYTES, HERO_VIDEO_MAX_SECONDS,
  type HeroType,
} from "@/lib/hero";
import { validHeroMp4 } from "@/lib/hero-mp4";

export const HERO_IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/avif";
const MAX_IMAGE_INPUT = 24 * 1024 * 1024;
const MAX_VIDEO_INPUT = 80 * 1024 * 1024;

type Progress = (message: string) => void;

async function compressImage(file: File) {
  if (!HERO_IMAGE_ACCEPT.split(",").includes(file.type) || file.size > MAX_IMAGE_INPUT) {
    throw new Error("Choisissez une image JPG, PNG, WebP ou AVIF de 24 Mo maximum.");
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("Impossible de lire cette image.");
  });
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, HERO_MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Impossible de compresser cette image.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.84, 0.75, 0.65, 0.55]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
      if (blob?.type !== "image/webp") throw new Error("Ce navigateur ne peut pas encoder en WebP.");
      if (blob.size <= HERO_IMAGE_MAX_BYTES) return blob;
    }
    throw new Error("L’image WebP dépasse encore 1 Mo après compression.");
  } finally {
    bitmap.close();
  }
}

function loadVideo(video: HTMLVideoElement, src: string) {
  return new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      window.clearTimeout(timeout);
      video.onloadeddata = null;
      video.onerror = null;
      if (error) reject(error);
      else resolve();
    };
    const timeout = window.setTimeout(() => finish(new Error("La lecture de la vidéo a expiré.")), 10_000);
    video.onloadeddata = () => finish();
    video.onerror = () => finish(new Error("Impossible de lire cette vidéo. Essayez un MP4 H.264."));
    video.src = src;
  });
}

async function encodeMp4(video: HTMLVideoElement, mimeType: string, progress: Progress) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, HERO_MAX_DIMENSION / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.max(2, 2 * Math.floor(video.videoWidth * scale / 2));
  canvas.height = Math.max(2, 2 * Math.floor(video.videoHeight * scale / 2));
  const context = canvas.getContext("2d", { alpha: false });
  if (!context || !canvas.captureStream) throw new Error("Compression vidéo indisponible.");
  const stream = canvas.captureStream(30);
  let frame = 0;
  let timeout = 0;

  try {
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 1_600_000 });
    const chunks: Blob[] = [];
    let previousPercent = -1;
    const draw = () => {
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const percent = Math.min(99, Math.floor(video.currentTime / video.duration * 100));
      if (percent !== previousPercent) {
        progress(`Compression vidéo · ${percent} %`);
        previousPercent = percent;
      }
      frame = window.requestAnimationFrame(draw);
    };
    try {
      return await new Promise<Blob>((resolve, reject) => {
        const stop = () => {
          if (recorder.state !== "inactive") recorder.stop();
        };
        video.onended = stop;
        video.onerror = () => reject(new Error("Lecture interrompue pendant la compression."));
        recorder.ondataavailable = (event) => {
          if (event.data.size) chunks.push(event.data);
        };
        recorder.onstop = () => resolve(new Blob(chunks, { type: "video/mp4" }));
        recorder.onerror = () => reject(new Error("L’encodage MP4 a échoué."));
        timeout = window.setTimeout(() => reject(new Error("La compression vidéo a expiré.")), 25_000);
        recorder.start();
        draw();
        void video.play().catch(reject);
      });
    } finally {
      video.onended = null;
      video.onerror = null;
      if (recorder.state !== "inactive") recorder.stop();
    }
  } finally {
    window.cancelAnimationFrame(frame);
    window.clearTimeout(timeout);
    stream.getTracks().forEach((track) => track.stop());
  }
}

async function prepareVideo(file: File, progress: Progress) {
  if (!file.size || file.size > MAX_VIDEO_INPUT) throw new Error("La vidéo source doit faire 80 Mo maximum.");
  const source = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";

  try {
    await loadVideo(video, source);
    if (!Number.isFinite(video.duration) || video.duration <= 0 || video.duration > HERO_VIDEO_MAX_SECONDS) {
      throw new Error(`La vidéo doit durer ${HERO_VIDEO_MAX_SECONDS} secondes maximum.`);
    }
    if (!video.videoWidth || !video.videoHeight) throw new Error("Le fichier ne contient aucune piste vidéo.");

    const originalFits = file.size <= HERO_VIDEO_MAX_BYTES && validHeroMp4(await file.arrayBuffer());
    const original = file.type === "video/mp4" ? file : new Blob([file], { type: "video/mp4" });
    if (originalFits && file.size <= HERO_VIDEO_MAX_BYTES / 2) return original;

    const mimeType = typeof MediaRecorder !== "undefined"
      ? ["video/mp4;codecs=avc1.420034", "video/mp4;codecs=avc1", "video/mp4"].find(
          (mime) => MediaRecorder.isTypeSupported(mime),
        )
      : undefined;
    if (mimeType) {
      try {
        const encoded = await encodeMp4(video, mimeType, progress);
        if (encoded.size && encoded.size <= HERO_VIDEO_MAX_BYTES && (!originalFits || encoded.size < file.size) &&
            validHeroMp4(await encoded.arrayBuffer())) {
          return encoded;
        }
      } catch {
        if (!originalFits) throw new Error("La compression MP4 a échoué. Essayez un MP4 H.264 de 4 Mo maximum.");
      }
    }
    if (originalFits) return original;
    throw new Error("Importez un MP4 H.264 de 4 Mo maximum et 1 920 px maximum par côté.");
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(source);
  }
}

export async function prepareHeroMedia(file: File, type: HeroType, progress: Progress) {
  progress(type === "image" ? "Compression WebP…" : "Vérification de la vidéo…");
  return type === "image" ? compressImage(file) : prepareVideo(file, progress);
}

export function sendHeroMedia(batch: string, blob: Blob, progress: Progress) {
  return new Promise<string>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", `/api/admin/hero?batch=${batch}`);
    request.setRequestHeader("Content-Type", blob.type);
    request.responseType = "json";
    request.timeout = 60_000;
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const percent = Math.round(100 * event.loaded / event.total);
        progress(percent === 100 ? "Validation et stockage…" : `Envoi · ${percent} %`);
      }
    };
    request.onload = () => {
      if (request.status === 201 && typeof request.response?.id === "string") resolve(request.response.id);
      else reject(new Error(request.response?.error ?? "Impossible d’envoyer le média."));
    };
    request.onerror = () => reject(new Error("La connexion a été interrompue pendant l’envoi."));
    request.ontimeout = () => reject(new Error("L’envoi du média a expiré."));
    request.send(blob);
  });
}
