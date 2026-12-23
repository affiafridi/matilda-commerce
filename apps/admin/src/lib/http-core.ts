import { ApiError } from '@matilda/api-client';
import type { ApiErrorBody } from '@matilda/types';

export type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export interface RequestOptions {
  /** Pass false for credential screens, where a 401 is an answer, not an expired session. */
  redirectOn401?: boolean;
  headers?: Record<string, string>;
  /**
   * Told how much of the request body has been sent, from 0 to 1 (uploads). 1 means the server
   * has everything and is working on it. Only in browsers, where XMLHttpRequest reports it.
   */
  onUploadProgress?: (sent: number) => void;
}

/** `fetch` for one request, but through XMLHttpRequest so the upload's progress can be reported. */
export function fetchWithUploadProgress(
  url: string,
  init: RequestInit,
  onProgress: (sent: number) => void,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(init.method ?? 'GET', url);
    xhr.withCredentials = init.credentials === 'include';
    xhr.responseType = 'blob';
    for (const [name, value] of Object.entries((init.headers ?? {}) as Record<string, string>)) {
      xhr.setRequestHeader(name, value);
    }
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(Math.min(1, e.loaded / e.total));
    };
    xhr.upload.onload = () => onProgress(1);
    xhr.onload = () => {
      const headers = new Headers();
      for (const line of xhr
        .getAllResponseHeaders()
        .trim()
        .split(/[\r\n]+/)) {
        const at = line.indexOf(':');
        if (at > 0) headers.append(line.slice(0, at).trim(), line.slice(at + 1).trim());
      }
      const empty = xhr.status === 204 || xhr.status === 304;
      resolve(new Response(empty ? null : (xhr.response as Blob), { status: xhr.status, headers }));
    };
    xhr.onerror = () => reject(new TypeError('Failed to fetch'));
    xhr.onabort = () => reject(new DOMException('The upload was stopped', 'AbortError'));
    xhr.send((init.body ?? null) as XMLHttpRequestBodyInit | null);
  });
}

export interface HttpDeps {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  /** Called when the session is gone (401 outside credential screens). */
  onUnauthenticated?: () => void;
  /** Ask the person for a fresh 2FA code; resolves true once the step-up succeeded. */
  requestStepUp?: () => Promise<boolean>;
  /** Told about failures worth a popup: no answer, a server fault, or a refused change. */
  onProblem?: (problem: unknown, method: Method) => void;
}

/** Routes that run before a session (or before a CSRF token exists) and are protected by Origin only. */
const PRE_SESSION = new Set([
  '/admin/auth/login',
  '/admin/auth/csrf',
  '/admin/auth/password/forgot',
  '/admin/auth/password/reset',
  '/admin/auth/invite/accept',
]);

/**
 * Browser-side HTTP client for the admin API (same-origin, cookie session).
 * - The CSRF token lives in this closure only; after a reload it is re-issued on first mutation.
 * - A rejected CSRF token is refreshed and the call retried once.
 * - `STEP_UP_REQUIRED` opens the code dialog (via `requestStepUp`) and retries once.
 */
export function createHttp(deps: HttpDeps = {}) {
  const base = (deps.baseUrl ?? '/api/v1').replace(/\/+$/, '');
  const doFetch = deps.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  let csrf: string | null = null;

  async function send(
    method: Method,
    path: string,
    body: unknown,
    extra?: Record<string, string>,
    onUploadProgress?: (sent: number) => void,
  ): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json', ...extra };
    const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
    if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
    if (method !== 'GET' && csrf && !PRE_SESSION.has(path)) headers['X-CSRF-Token'] = csrf;
    const init: RequestInit = {
      method,
      headers,
      credentials: 'same-origin',
      cache: 'no-store',
      ...(body !== undefined ? { body: isForm ? (body as FormData) : JSON.stringify(body) } : {}),
    };
    if (onUploadProgress && !deps.fetchImpl && typeof XMLHttpRequest !== 'undefined') {
      return fetchWithUploadProgress(`${base}${path}`, init, onUploadProgress);
    }
    return doFetch(`${base}${path}`, init);
  }

  async function parseError(res: Response): Promise<ApiError> {
    const parsed = (await res.json().catch(() => null)) as ApiErrorBody | null;
    return new ApiError(res.status, parsed);
  }

  async function refreshCsrf(): Promise<void> {
    const res = await send('POST', '/admin/auth/csrf', {});
    if (!res.ok) throw await parseError(res);
    csrf = ((await res.json()) as { csrfToken: string }).csrfToken;
  }

  async function request<T>(
    method: Method,
    path: string,
    body?: unknown,
    options: RequestOptions = {},
  ): Promise<T> {
    const redirect = options.redirectOn401 ?? true;
    let csrfRetried = false;
    let stepUpRetried = false;
    if (method !== 'GET' && !csrf && !PRE_SESSION.has(path)) {
      try {
        await refreshCsrf();
      } catch (error) {
        if (error instanceof ApiError && error.status === 401 && redirect) {
          deps.onUnauthenticated?.();
        }
        throw error;
      }
    }
    for (;;) {
      let res: Response;
      try {
        res = await send(method, path, body, options.headers, options.onUploadProgress);
      } catch (error) {
        deps.onProblem?.(error, method);
        throw error;
      }
      if (res.ok) {
        if (res.status === 204) return undefined as T;
        return (await res.json()) as T;
      }
      const error = await parseError(res);
      const code = error.body?.code;
      if (res.status === 403 && code === 'CSRF_FAILED' && !csrfRetried) {
        csrfRetried = true;
        await refreshCsrf();
        continue;
      }
      if (
        res.status === 403 &&
        code === 'STEP_UP_REQUIRED' &&
        !stepUpRetried &&
        deps.requestStepUp
      ) {
        stepUpRetried = true;
        if (await deps.requestStepUp()) continue;
      }
      if (res.status === 401 && redirect) deps.onUnauthenticated?.();
      // Sign-in screens (redirect off) and cancelled code prompts explain themselves in place.
      else if (
        redirect &&
        code !== 'STEP_UP_REQUIRED' &&
        (res.status >= 500 || (method !== 'GET' && !error.body?.errors?.length))
      ) {
        deps.onProblem?.(error, method);
      }
      throw error;
    }
  }

  return {
    get: <T>(path: string, options?: RequestOptions) => request<T>('GET', path, undefined, options),
    post: <T>(path: string, body: unknown = {}, options?: RequestOptions) =>
      request<T>('POST', path, body, options),
    put: <T>(path: string, body: unknown = {}, options?: RequestOptions) =>
      request<T>('PUT', path, body, options),
    patch: <T>(path: string, body: unknown, options?: RequestOptions) =>
      request<T>('PATCH', path, body, options),
    delete: <T>(path: string, options?: RequestOptions) =>
      request<T>('DELETE', path, undefined, options),
    /** Stores the token the server returned at sign-in or 2FA completion. */
    setCsrf(token: string | null) {
      csrf = token;
    },
    hasCsrf: () => csrf !== null,
  };
}

export type Http = ReturnType<typeof createHttp>;
