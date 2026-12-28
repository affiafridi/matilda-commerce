/**
 * Makes a large photo smaller in the browser before it is uploaded, so uploads are quick on shop
 * Wi-Fi and phone data, and very large phone photos (over the server's 40 megapixels) still go in.
 * The server still makes every size the shop shows, so nothing customers see changes: the kept
 * copy stays at least twice as wide as the largest size shown (1600 pixels).
 */
export const SHRINK = {
  /** Longest side kept, in pixels. */
  maxEdge: 3200,
  /** Pictures at most this big and within `maxEdge` are sent as they are. */
  keepBytes: 2_500_000,
  jpegQuality: 0.9,
  webpQuality: 0.92,
} as const;

/** The size that fits inside `maxEdge` on its longest side, keeping the proportions. */
export function fitWithin(width: number, height: number, maxEdge: number = SHRINK.maxEdge) {
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width, height };
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Whether a picture is worth making smaller before it is sent. */
export function needsShrinking(width: number, height: number, bytes: number): boolean {
  return Math.max(width, height) > SHRINK.maxEdge || bytes > SHRINK.keepBytes;
}

const SHRINKABLE = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * The file to upload: a smaller copy when that helps, otherwise the file as chosen. Anything that
 * cannot be read here (another format, an old browser) is sent as it is, and the server decides.
 */
export async function prepareImage(file: File): Promise<File> {
  if (!SHRINKABLE.has(file.type) || typeof createImageBitmap === 'undefined') return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return file;
  }
  try {
    if (!needsShrinking(bitmap.width, bitmap.height, file.size)) return file;
    const size = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) return file;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    // Photos stay JPEG; PNG and WebP become WebP, which keeps see-through backgrounds.
    const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
    const quality = type === 'image/jpeg' ? SHRINK.jpegQuality : SHRINK.webpQuality;
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));
    // A browser that cannot write WebP returns PNG instead: then the original is better.
    if (!blob || blob.type !== type || blob.size >= file.size) return file;
    const name =
      file.name.replace(/\.[a-z0-9]+$/i, '') + (type === 'image/jpeg' ? '.jpg' : '.webp');
    return new File([blob], name, { type, lastModified: file.lastModified });
  } finally {
    bitmap.close();
  }
}
