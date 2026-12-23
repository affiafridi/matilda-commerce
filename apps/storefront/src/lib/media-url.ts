/** A size of a catalogue picture, as the API serves it: `/api/v1/media/<brand>/<picture>/<size>`. */
const MEDIA = /^\/api\/v1\/media\/[0-9a-f-]+\/[0-9a-f-]+\/(thumbnail|medium|large)$/i;

/**
 * The AVIF copy of a catalogue picture, or null for any other address (theme photos, logos).
 * The API answers with WebP when a picture has no AVIF copy yet, so the address is always safe.
 */
export function avifOf(url: string | null | undefined): string | null {
  return url && MEDIA.test(url) ? `${url}.avif` : null;
}
