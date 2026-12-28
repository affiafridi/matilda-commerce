import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHttp } from './http-core.ts';

interface Call {
  url: string;
  method: string;
  csrf: string | null;
  body: string | undefined;
}

function fakeServer(script: Array<{ status: number; body?: unknown }>) {
  const calls: Call[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    calls.push({
      url: String(input),
      method: init?.method ?? 'GET',
      csrf: headers.get('x-csrf-token'),
      body: typeof init?.body === 'string' ? init.body : undefined,
    });
    const next = script.shift();
    assert.ok(next, `unexpected request ${String(input)}`);
    return new Response(next.status === 204 ? null : JSON.stringify(next.body ?? {}), {
      status: next.status,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { calls, fetchImpl };
}

test('fetches a CSRF token before the first mutation and sends it', async () => {
  const s = fakeServer([
    { status: 200, body: { csrfToken: 't1' } },
    { status: 200, body: { ok: 1 } },
  ]);
  const http = createHttp({ fetchImpl: s.fetchImpl });
  assert.deepEqual(await http.post('/admin/things', { a: 1 }), { ok: 1 });
  assert.equal(s.calls[0]?.url, '/api/v1/admin/auth/csrf');
  assert.equal(s.calls[1]?.csrf, 't1');
  assert.equal(s.calls[1]?.body, '{"a":1}');
});

test('needs no CSRF token for login and sends none', async () => {
  const s = fakeServer([{ status: 200, body: { next: 'MFA_VERIFY', csrfToken: 'c' } }]);
  const http = createHttp({ fetchImpl: s.fetchImpl });
  await http.post('/admin/auth/login', { email: 'a', password: 'b' }, { redirectOn401: false });
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0]?.csrf, null);
});

test('refreshes a rejected CSRF token and retries exactly once', async () => {
  const s = fakeServer([
    { status: 403, body: { code: 'CSRF_FAILED' } },
    { status: 200, body: { csrfToken: 'fresh' } },
    { status: 204 },
  ]);
  const http = createHttp({ fetchImpl: s.fetchImpl });
  http.setCsrf('stale');
  await http.post('/admin/things');
  assert.deepEqual(
    s.calls.map((c) => c.csrf),
    ['stale', null, 'fresh'],
  );

  const again = fakeServer([
    { status: 403, body: { code: 'CSRF_FAILED' } },
    { status: 200, body: { csrfToken: 'x' } },
    { status: 403, body: { code: 'CSRF_FAILED' } },
  ]);
  const h2 = createHttp({ fetchImpl: again.fetchImpl });
  h2.setCsrf('stale');
  await assert.rejects(() => h2.post('/admin/things'), { status: 403 });
});

test('opens step-up on STEP_UP_REQUIRED and retries once when it succeeds', async () => {
  const s = fakeServer([
    { status: 403, body: { code: 'STEP_UP_REQUIRED' } },
    { status: 200, body: { done: true } },
  ]);
  let asked = 0;
  const http = createHttp({
    fetchImpl: s.fetchImpl,
    requestStepUp: async () => {
      asked += 1;
      return true;
    },
  });
  http.setCsrf('c');
  assert.deepEqual(await http.post('/admin/things'), { done: true });
  assert.equal(asked, 1);
});

test('surfaces the error when step-up is cancelled', async () => {
  const s = fakeServer([{ status: 403, body: { code: 'STEP_UP_REQUIRED' } }]);
  const http = createHttp({ fetchImpl: s.fetchImpl, requestStepUp: async () => false });
  http.setCsrf('c');
  await assert.rejects(() => http.post('/admin/things'), { status: 403 });
});

test('signals an ended session on 401, except on credential screens', async () => {
  let ended = 0;
  const s = fakeServer([
    { status: 401, body: { code: 'UNAUTHENTICATED' } },
    { status: 401, body: {} },
  ]);
  const http = createHttp({ fetchImpl: s.fetchImpl, onUnauthenticated: () => (ended += 1) });
  await assert.rejects(() => http.get('/admin/me'), { status: 401 });
  assert.equal(ended, 1);
  await assert.rejects(() => http.get('/admin/auth/session', { redirectOn401: false }), {
    status: 401,
  });
  assert.equal(ended, 1);
});

test('reports a popup-worthy failure for refused changes, not for reads or field errors', async () => {
  const s = fakeServer([
    { status: 409, body: { code: 'CONFLICT' } },
    { status: 404, body: { code: 'NOT_FOUND' } },
    { status: 400, body: { code: 'VALIDATION_FAILED', errors: [{ path: 'a', message: 'x' }] } },
    { status: 500, body: { code: 'INTERNAL' } },
  ]);
  const seen: string[] = [];
  const http = createHttp({ fetchImpl: s.fetchImpl, onProblem: (_, method) => seen.push(method) });
  http.setCsrf('t');
  await assert.rejects(http.post('/admin/things'));
  await assert.rejects(http.get('/admin/things'));
  await assert.rejects(http.post('/admin/things'));
  await assert.rejects(http.get('/admin/things'));
  assert.deepEqual(seen, ['POST', 'GET']);
});

test('reports upload progress through XMLHttpRequest and reads the answer', async () => {
  const sent: string[] = [];
  class FakeXhr {
    static last: FakeXhr | null = null;
    upload: { onprogress?: (e: unknown) => void; onload?: () => void } = {};
    onload?: () => void;
    onerror?: () => void;
    onabort?: () => void;
    status = 0;
    response: Blob | null = null;
    responseType = '';
    withCredentials = false;
    headers: Record<string, string> = {};
    method = '';
    url = '';
    open(method: string, url: string) {
      this.method = method;
      this.url = url;
    }
    setRequestHeader(name: string, value: string) {
      this.headers[name] = value;
    }
    getAllResponseHeaders() {
      return 'content-type: application/json\r\nx-request-id: r1\r\n';
    }
    send() {
      FakeXhr.last = this;
      this.upload.onprogress?.({ lengthComputable: true, loaded: 25, total: 100 });
      this.upload.onprogress?.({ lengthComputable: true, loaded: 100, total: 100 });
      this.upload.onload?.();
      this.status = 201;
      this.response = new Blob([JSON.stringify({ id: 'p1' })], { type: 'application/json' });
      this.onload?.();
    }
  }
  const global = globalThis as { XMLHttpRequest?: unknown };
  const before = global.XMLHttpRequest;
  global.XMLHttpRequest = FakeXhr;
  try {
    const { fetchWithUploadProgress } = await import('./http-core.ts');
    const res = await fetchWithUploadProgress(
      '/api/v1/admin/brands/b/catalog/media',
      { method: 'POST', headers: { 'X-CSRF-Token': 't1' }, body: 'x' },
      (fraction) => sent.push(fraction.toFixed(2)),
    );
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { id: 'p1' });
    assert.equal(res.headers.get('x-request-id'), 'r1');
    assert.equal(FakeXhr.last?.method, 'POST');
    assert.equal(FakeXhr.last?.headers['X-CSRF-Token'], 't1');
    assert.deepEqual(sent, ['0.25', '1.00', '1.00']);
  } finally {
    global.XMLHttpRequest = before;
  }
});

test('keeps using the given fetch when one is passed, even with a progress callback', async () => {
  const s = fakeServer([
    { status: 200, body: { csrfToken: 't1' } },
    { status: 201, body: { id: 'p1' } },
  ]);
  const http = createHttp({ fetchImpl: s.fetchImpl });
  const result = await http.post('/admin/upload', new FormData(), { onUploadProgress: () => {} });
  assert.deepEqual(result, { id: 'p1' });
  assert.equal(s.calls.length, 2);
});
