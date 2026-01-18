import imageCompression from "browser-image-compression";
import { convertFileSrc } from "@tauri-apps/api/core";

export type CompressImageOptions = {
  maxSizeMB: number;
  maxWidthOrHeight: number;
  initialQuality?: number;
  fileType: "image/jpeg" | "image/png";
};

export async function compressImageFromTauriPath(
  sourcePath: string,
  options: CompressImageOptions,
): Promise<Blob> {
  const sourceUrl = convertFileSrc(sourcePath);
  const resp = await fetch(sourceUrl);
  if (!resp.ok) {
    throw new Error(`Failed to read image from path: ${sourcePath} (${resp.status})`);
  }

  const sourceBlob = await resp.blob();
  const input = new File([sourceBlob], "input", {
    type: sourceBlob.type || options.fileType,
  });

  const compressed = await imageCompression(input, {
    maxSizeMB: options.maxSizeMB,
    maxWidthOrHeight: options.maxWidthOrHeight,
    initialQuality: options.initialQuality,
    useWebWorker: true,
    fileType: options.fileType,
  });

  return compressed;
}
