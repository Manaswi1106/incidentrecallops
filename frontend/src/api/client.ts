const TOKEN_KEY = 'recallops_token';
const WS_KEY = 'recallops_workspace_id';

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '')
  .trim()
  .replace(/(\/api)?\/+$/i, '');
export const WS_BASE_URL = (import.meta.env.VITE_WS_BASE_URL || '')
  .trim()
  .replace(/(\/ws)?\/+$/i, '');

export function apiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}/api${cleanPath}`;
}

export function wsUrl(channel: string): string {
  const token = getStoredToken();
  const qs = token ? `?token=${encodeURIComponent(token)}` : '';
  if (WS_BASE_URL) {
    return `${WS_BASE_URL}/ws/${channel}${qs}`;
  }
  if (API_BASE_URL) {
    const derived = API_BASE_URL.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    return `${derived}/ws/${channel}${qs}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${window.location.host}/ws/${channel}${qs}`;
}

export function getStoredToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY);
}

export function setStoredAuth(token: string, workspaceId: number): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(WS_KEY, String(workspaceId));
}

export function clearStoredAuth(): void {
  sessionStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(WS_KEY);
}

export function getStoredWorkspaceId(): string | null {
  return localStorage.getItem(WS_KEY);
}

export async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const wsId = getStoredWorkspaceId();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) || {}),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (wsId) headers['X-Workspace-Id'] = wsId;

  const res = await fetch(apiUrl(path), {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && !path.startsWith('/auth/')) {
    clearStoredAuth();
    window.dispatchEvent(new CustomEvent('recallops:unauthorized'));
  }

  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      msg = data.detail || JSON.stringify(data);
    } catch {
      const txt = await res.text();
      if (txt) msg = txt;
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  get: <T>(path: string) => apiFetch<T>(path),
  post: <T>(path: string, body?: unknown) =>
    apiFetch<T>(path, { method: 'POST', body: body !== undefined ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: unknown) =>
    apiFetch<T>(path, { method: 'PUT', body: body !== undefined ? JSON.stringify(body) : undefined }),
  del: <T>(path: string) => apiFetch<T>(path, { method: 'DELETE' }),
};
