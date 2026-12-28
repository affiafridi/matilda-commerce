import { createHash } from 'node:crypto';
import { R2MediaStorage } from './r2-storage';

const settings = {
  accountId: '0123456789abcdef0123456789abcdef',
  accessKeyId: 'test-access-key-id',
  secretAccessKey: 'test-secret-access-key-for-unit-tests-only',
  bucket: 'matilda-media',
};

function fakeR2(status: number, body = '') {
  const seen: Request[] = [];
  const send = (async (input: Request | string | URL) => {
    seen.push(input as Request);
    return new Response(status === 204 || status === 404 ? null : body, { status });
  }) as typeof fetch;
  return { seen, storage: new R2MediaStorage(settings, send) };
}

describe('R2 media storage', () => {
  it('stores under the bucket with a signed request', async () => {
    const { seen, storage } = fakeR2(200);
    await storage.put('products/a b/x.webp', Buffer.from('pic'));
    const req = seen[0]!;
    expect(req.method).toBe('PUT');
    expect(req.url).toBe(
      'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/matilda-media/products/a%20b/x.webp',
    );
    expect(req.headers.get('authorization')).toMatch(
      /^AWS4-HMAC-SHA256 Credential=test-access-key-id\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=.*, Signature=[0-9a-f]{64}$/,
    );
    expect(req.headers.get('x-amz-content-sha256')).toBe(
      createHash('sha256').update('pic').digest('hex'),
    );
    expect(Buffer.from(await req.arrayBuffer()).toString()).toBe('pic');
  });

  it('reads a file, and answers null for a missing one', async () => {
    expect((await fakeR2(200, 'pic').storage.get('k/1.webp'))?.toString()).toBe('pic');
    expect(await fakeR2(404).storage.get('k/1.webp')).toBeNull();
    expect(await fakeR2(404).storage.has('k/1.webp')).toBe(false);
    await expect(fakeR2(403).storage.get('k/1.webp')).rejects.toThrow('403');
  });

  it('deletes, treating an already missing file as deleted', async () => {
    await fakeR2(204).storage.delete('k/1.webp');
    await fakeR2(404).storage.delete('k/1.webp');
    await expect(fakeR2(500).storage.delete('k/1.webp')).rejects.toThrow('500');
  });

  it('refuses keys that could leave their folder', async () => {
    const { storage, seen } = fakeR2(200);
    for (const key of ['', '../x', 'a/../../b', '/abs', 'a//b']) {
      await expect(storage.get(key)).rejects.toThrow('Invalid storage key');
    }
    expect(seen).toHaveLength(0);
  });
});
