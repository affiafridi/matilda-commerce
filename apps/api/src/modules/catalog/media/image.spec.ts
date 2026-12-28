import sharp from 'sharp';
import { VARIANT_WIDTHS, avifKeyOf, encodeAvifSizes, processImage } from './image';

/** A photo-like picture: noise compresses like real detail, unlike a flat colour. */
async function photo(width: number, height: number): Promise<Buffer> {
  const pixels = Buffer.alloc(width * height * 3);
  for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 7919 + (i >> 5) * 31) % 256;
  return sharp(pixels, { raw: { width, height, channels: 3 } })
    .blur(2)
    .jpeg({ quality: 90 })
    .toBuffer();
}

describe('processImage', () => {
  it('makes every size in WebP and in AVIF, never wider than the upload', async () => {
    const image = await processImage(await photo(1200, 900));
    expect(image.variants.map((v) => v.kind)).toEqual(Object.keys(VARIANT_WIDTHS));
    for (const v of image.variants) {
      expect(v.width).toBe(Math.min(VARIANT_WIDTHS[v.kind], 1200));
      expect((await sharp(v.data).metadata()).format).toBe('webp');
      const avif = await sharp(v.avif).metadata();
      expect(avif.format).toBe('heif');
      expect(avif.width).toBe(v.width);
    }
  });

  it('refuses files that are not pictures', async () => {
    await expect(processImage(Buffer.from('not a picture'))).rejects.toMatchObject({
      code: 'UNSUPPORTED_IMAGE',
    });
  });
});

describe('AVIF copies', () => {
  it('live next to the WebP file', () => {
    expect(avifKeyOf('brand/asset/medium.webp')).toBe('brand/asset/medium.avif');
  });

  it('are made for every size from a kept original', async () => {
    const sizes = await encodeAvifSizes(await photo(400, 300));
    expect([...sizes.keys()]).toEqual(Object.keys(VARIANT_WIDTHS));
    expect((await sharp(sizes.get('LARGE')!).metadata()).width).toBe(400);
  });
});
