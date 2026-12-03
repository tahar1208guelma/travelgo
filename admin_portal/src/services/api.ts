const BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ||
  'http://localhost:4000/api/v1';

export const API_BASE_URL = BASE_URL;

const TOKEN_KEY = 'travelgo_admin_jwt_v1';
const USER_KEY = 'travelgo_admin_user_v1';

export function getStoredAdminToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function getStoredAdminUser(): any | null {
  const raw = sessionStorage.getItem(USER_KEY);
  return raw ? JSON.parse(raw) : null;
}

export function saveAdminSession(token: string, user: any, permissions: string[]) {
  sessionStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(USER_KEY, JSON.stringify({ ...user, permissions }));
}

export function clearAdminSession() {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
}

export async function apiRequest<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredAdminToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined)
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      ...options,
      headers
    });
  } catch {
    throw new Error(
      `Cannot reach TRAVEL GO Backend Gateway (${BASE_URL}). Verify the backend server is online and VITE_API_BASE_URL is configured.`
    );
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) {
      clearAdminSession();
    }
    throw new Error(data.message || `API Error (${res.status})`);
  }
  return data as T;
}

export function exportRowsToCsv(filename: string, rows: Record<string, any>[]) {
  if (!rows.length) return;
  const keys = Object.keys(rows[0]);
  const csv = [
    keys.join(','),
    ...rows.map(r =>
      keys
        .map(k => {
          const val = r[k] == null ? '' : String(r[k]);
          return `"${val.replace(/"/g, '""')}"`;
        })
        .join(',')
    )
  ].join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
