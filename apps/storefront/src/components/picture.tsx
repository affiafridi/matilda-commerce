import type { Picture as PictureData } from '@/lib/types';

/** A catalog picture at the right size for the screen. */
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
  const set = [
    thumbnail && `${thumbnail} 320w`,
    medium && `${medium} 800w`,
    large && `${large} 1600w`,
  ].filter(Boolean);
  return (
    // eslint-disable-next-line @next/next/no-img-element -- the API already sizes pictures
    <img
      src={medium ?? large ?? thumbnail}
      srcSet={set.join(', ')}
      sizes={sizes}
      alt={alt ?? image.alt}
      width={image.width ?? undefined}
      height={image.height ?? undefined}
      loading={eager ? 'eager' : 'lazy'}
      fetchPriority={eager ? 'high' : undefined}
    />
  );
}
