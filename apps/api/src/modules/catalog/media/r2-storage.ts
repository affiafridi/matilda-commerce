import { createHash } from 'node:crypto';
import { AwsClient } from 'aws4fetch';
import type { MediaStorage } from './storage';

export interface R2Settings {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  /** Defaults to the account's R2 address. */
  endpoint?: string;
}

/**
 * Cloudflare R2 adapter (D10-01): the S3 API with signed requests, no public access. Keys use the
 * same rules as on local disk, so the two hold identical layouts and files can be copied across.
 */
export class R2MediaStorage implements MediaStorage {
  private readonly signer: AwsClient;
  private readonly base: string;

  constructor(
    settings: R2Settings,
    private readonly send: typeof fetch = fetch,
  ) {
    this.signer = new AwsClient({
      accessKeyId: settings.accessKeyId,
      secretAccessKey: settings.secretAccessKey,
      service: 's3',
      region: 'auto',
    });
    const endpoint = (
      settings.endpoint ?? `https://${settings.accountId}.r2.cloudflarestorage.com`
    ).replace(/\/+$/, '');
    this.base = `${endpoint}/${settings.bucket}`;
  }

  private url(key: string): string {
    const parts = key.split('/');
    if (!key || parts.some((p) => p === '' || p === '.' || p === '..')) {
      throw new Error('Invalid storage key');
    }
    return `${this.base}/${parts.map(encodeURIComponent).join('/')}`;
  }

  private async call(method: 'PUT' | 'GET' | 'DELETE' | 'HEAD', key: string, body?: Buffer) {
    const request = await this.signer.sign(this.url(key), {
      method,
      // The checksum makes R2 reject a file that changed on the way.
      ...(body && {
        body: new Uint8Array(body),
        headers: { 'x-amz-content-sha256': createHash('sha256').update(body).digest('hex') },
      }),
    });
    return this.send(request);
  }

  async put(key: string, data: Buffer): Promise<void> {
    const res = await this.call('PUT', key, data);
    if (!res.ok) throw new Error(`R2 refused to store ${key}: ${res.status}`);
  }

  async get(key: string): Promise<Buffer | null> {
    const res = await this.call('GET', key);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`R2 could not read ${key}: ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }

  async has(key: string): Promise<boolean> {
    const res = await this.call('HEAD', key);
    if (res.status === 404) return false;
    if (!res.ok) throw new Error(`R2 could not check ${key}: ${res.status}`);
    return true;
  }

  async delete(key: string): Promise<void> {
    const res = await this.call('DELETE', key);
    if (!res.ok && res.status !== 404) throw new Error(`R2 could not delete ${key}: ${res.status}`);
  }
}
