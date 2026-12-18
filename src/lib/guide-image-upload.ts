export const GUIDE_IMAGE_WIDTH = 1200;
export const GUIDE_IMAGE_MAX_HEIGHT = 1600;
export const GUIDE_IMAGE_UPLOAD_LIMIT = 1024 * 1024;
export const GUIDE_IMAGE_INPUT_LIMIT = 12 * 1024 * 1024;
export const guideImageAccept = "image/jpeg,image/png,image/webp,image/avif";

export async function uploadGuideImage(file: File, onProgress?: (percent: number) => void) {
  if (!guideImageAccept.split(",").includes(file.type) || /\.svgz?$/i.test(file.name)) {
    throw new Error("Choisissez une image JPG, PNG, WebP ou AVIF.");
  }
  if (file.size > GUIDE_IMAGE_INPUT_LIMIT) throw new Error("L’image dépasse 12 Mo.");

  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("Impossible de lire cette image.");
  });
  let image: Blob;
  try {
    const scale = Math.min(1, GUIDE_IMAGE_WIDTH / bitmap.width, GUIDE_IMAGE_MAX_HEIGHT / bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("La compression d’image est indisponible.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    image = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => blob?.type === "image/webp"
        ? resolve(blob) : reject(new Error("L’encodage WebP est indisponible.")), "image/webp", 0.8);
    });
  } finally {
    bitmap.close();
  }
  if (image.size > GUIDE_IMAGE_UPLOAD_LIMIT) throw new Error("L’image WebP dépasse 1 Mo.");
  return new Promise<string>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", "/api/admin/guides/images");
    request.setRequestHeader("Content-Type", "image/webp");
    request.responseType = "json";
    request.timeout = 30_000;
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.round(100 * event.loaded / event.total));
    };
    request.onload = () => {
      const result = request.response;
      if (request.status >= 200 && request.status < 300 && typeof result?.url === "string") {
        resolve(result.url);
      } else {
        reject(new Error(result?.error ?? "Échec de l’envoi de l’image."));
      }
    };
    request.onerror = () => reject(new Error("La connexion a été interrompue pendant l’envoi."));
    request.ontimeout = () => reject(new Error("Le délai d’envoi de l’image a expiré."));
    request.send(image);
  });
}
