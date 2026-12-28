import type { ImgHTMLAttributes } from 'react';
import { avifOf } from '@/lib/media-url';

/**
 * One picture, in AVIF where the browser can show it and WebP otherwise. Catalogue pictures only
 * get the AVIF choice; any other address is shown as it is. `<picture>` adds no box of its own
 * (see shell.css), so it lays out exactly like a plain image.
 */
export function Photo({
  src,
  alt,
  ...rest
}: ImgHTMLAttributes<HTMLImageElement> & { src?: string }) {
  const avif = avifOf(src);
  // eslint-disable-next-line @next/next/no-img-element -- the API already sizes pictures
  const img = <img src={src} alt={alt} {...rest} />;
  if (!avif) return img;
  return (
    <picture>
      <source type="image/avif" srcSet={avif} />
      {img}
    </picture>
  );
}
