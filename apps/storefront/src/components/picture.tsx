import type { Picture as PictureData } from '@/lib/types';
import { avifOf } from '@/lib/media-url';

/** A catalog picture at the right size for the screen, in AVIF where the browser supports it. */
export function Picture({
  image,
  sizes,
  eager,
  alt,
}: {
  image: PictureData | null;
  sizes: string;
  eager?: boolean;
  /** Overrides the stored text; pass "" when the name is written beside the picture. */
  alt?: string;
}) {
  if (!image) return <span className="nopic" aria-hidden />;
  const { thumbnail, medium, large } = image.urls;
  const sized = [
    [thumbnail, 320],
    [medium, 800],
    [large, 1600],
  ] as const;
  const set = (format: (url: string) => string | null) =>
    sized
      .flatMap(([url, width]) => {
        const at = url && format(url);
        return at ? [`${at} ${width}w`] : [];
      })
      .join(', ');
  const avif = set(avifOf);
  return (
    <picture>
      {avif && <source type="image/avif" srcSet={avif} sizes={sizes} />}
      <img
        src={medium ?? large ?? thumbnail}
        srcSet={set((url) => url)}
        sizes={sizes}
        alt={alt ?? image.alt}
        width={image.width ?? undefined}
        height={image.height ?? undefined}
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={eager ? 'high' : undefined}
      />
    </picture>
  );
}
