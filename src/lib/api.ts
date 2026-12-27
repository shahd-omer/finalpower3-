/**
 * Typed API client for Jacob Store ERP.
 * Uses HTTP-only cookies plus an in-memory Bearer token fallback for embedded preview frames.
 * Never persists auth tokens in localStorage.
 */

let inMemorySessionToken: string | null = null;

export function setSessionToken(token: string | null): void {
  inMemorySessionToken = token;
}

export function getSessionToken(): string | null {
  return inMemorySessionToken;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | boolean | null | undefined>;
}

function buildUrl(path: string, params?: RequestOptions['params']): string {
  const fullPath = path.startsWith('/api') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
  if (!params) return fullPath;
  const search = new URLSearchParams();
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== null && val !== '') {
      search.set(key, String(val));
    }
  }
  const qs = search.toString();
  return qs ? `${fullPath}?${qs}` : fullPath;
}

export async function apiRequest<T = any>(path: string, options: RequestOptions = {}): Promise<T> {
  const { params, headers, body, ...rest } = options;
  const hdrs: Record<string, string> = {
    'X-Requested-With': 'JacobERP',
    ...(headers as Record<string, string>),
  };

  if (body && !(body instanceof FormData) && !hdrs['Content-Type']) {
    hdrs['Content-Type'] = 'application/json';
  }
  if (inMemorySessionToken) {
    hdrs['Authorization'] = `Bearer ${inMemorySessionToken}`;
  }

  const res = await fetch(buildUrl(path, params), {
    ...rest,
    headers: hdrs,
    body,
    credentials: 'include',
  });

  if (res.status === 204) return undefined as T;

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const message = typeof data === 'object' && data?.error ? String(data.error) : `خطأ في الخادم (${res.status})`;
    throw new ApiError(message, res.status);
  }
  return data as T;
}

export const api = {
  get: <T = any>(path: string, params?: RequestOptions['params']) =>
    apiRequest<T>(path, { method: 'GET', params }),
  post: <T = any>(path: string, body?: unknown) =>
    apiRequest<T>(path, { method: 'POST', body: body !== undefined ? JSON.stringify(body) : undefined }),
  put: <T = any>(path: string, body?: unknown) =>
    apiRequest<T>(path, { method: 'PUT', body: body !== undefined ? JSON.stringify(body) : undefined }),
  patch: <T = any>(path: string, body?: unknown) =>
    apiRequest<T>(path, { method: 'PATCH', body: body !== undefined ? JSON.stringify(body) : undefined }),
  delete: <T = any>(path: string) => apiRequest<T>(path, { method: 'DELETE' }),
  async download(path: string, params: RequestOptions['params'], fallbackFilename: string): Promise<void> {
    const hdrs: Record<string, string> = { 'X-Requested-With': 'JacobERP' };
    if (inMemorySessionToken) hdrs['Authorization'] = `Bearer ${inMemorySessionToken}`;
    const res = await fetch(buildUrl(path, params), { credentials: 'include', headers: hdrs });
    if (!res.ok) {
      const text = await res.text();
      let msg = 'تعذر تنزيل الملف.';
      try {
        msg = JSON.parse(text)?.error || msg;
      } catch {
        // ignore
      }
      throw new ApiError(msg, res.status);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const disposition = res.headers.get('content-disposition');
    const match = disposition?.match(/filename="?([^"]+)"?/i);
    a.download = match?.[1] || fallbackFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
};
