const BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

// ── Types ────────────────────────────────────────────────────────────────────

export interface User {
  id: number;
  email: string;
  role: 'user' | 'admin';
  createdAt: string;
}

export interface AuthResponse {
  user: User;
  token: string;
}

export interface Instance {
  id: number;
  containerId: string;
  host: string | null;
  port: number;
  status: 'running' | 'destroyed';
  createdAt: string;
  destroyedAt?: string;
}

export interface AdminUser extends User {
  hasActiveInstance: boolean;
}

export interface AdminInstance extends Instance {
  userEmail: string;
  cpuPercent: number;
  memoryUsage: number;
  host: string | null;
}

export interface AdminStats {
  totalUsers: number;
  activeInstances: number;
  totalInstancesCreated: number;
  totalCpuPercent: number;
  totalMemoryUsage: number;
}

export interface PullStatus {
  state: 'idle' | 'checking' | 'pulling' | 'creating' | 'done' | 'error';
  message: string;
  percentage: number;
  layers: { id: string; status: string; current: number; total: number; progress: string }[];
  imagePulled: boolean;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('oss_sandbox_token');
}

function clearTokenAndRedirect() {
  localStorage.removeItem('oss_sandbox_token');
  if (typeof window !== 'undefined') {
    window.location.href = '/login';
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  auth = true,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (auth) {
    const token = getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  const res = await fetch(`${BASE_URL}${path}`, { ...options, headers });

  if (res.status === 401 && auth) {
    clearTokenAndRedirect();
    throw new Error('Unauthorized');
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: 'Request failed' }));
    throw new Error(body.error || `Request failed with status ${res.status}`);
  }

  return res.json();
}

// ── Auth ─────────────────────────────────────────────────────────────────────

export function register(email: string, password: string): Promise<AuthResponse> {
  return request<AuthResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  }, false);
}

export function login(email: string, password: string): Promise<AuthResponse> {
  return request<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  }, false);
}

export async function getMe(): Promise<User> {
  const data = await request<{ user: User }>('/api/auth/me');
  return data.user;
}

// ── Instances ────────────────────────────────────────────────────────────────

export async function createInstance(): Promise<Instance> {
  const data = await request<{ instance: Instance }>('/api/instances', { method: 'POST' });
  return data.instance;
}

export async function getMyInstance(): Promise<Instance | null> {
  const data = await request<{ instance: Instance | null }>('/api/instances/mine');
  return data.instance;
}

export function destroyInstance(id: number): Promise<{ message: string }> {
  return request<{ message: string }>(`/api/instances/${id}`, {
    method: 'DELETE',
  });
}

// ── Admin ────────────────────────────────────────────────────────────────────

export async function getAdminUsers(): Promise<AdminUser[]> {
  const data = await request<{ users: AdminUser[] }>('/api/admin/users');
  return data.users;
}

export async function getAdminInstances(): Promise<AdminInstance[]> {
  const data = await request<{ instances: AdminInstance[] }>('/api/admin/instances');
  return data.instances;
}

export function getAdminStats(): Promise<AdminStats> {
  return request<AdminStats>('/api/admin/stats');
}

// ── Pull progress (SSE) ────────────────────────────────────────────────────

/**
 * Connect to the pull-progress SSE stream.
 * Calls `onUpdate` for each progress event.
 * Returns a cleanup function to close the connection.
 */
export function subscribePullProgress(
  onUpdate: (status: PullStatus) => void,
): () => void {
  const token = getToken();
  const url = `${BASE_URL}/api/instances/pull-progress`;

  const controller = new AbortController();

  fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'text/event-stream',
    },
    signal: controller.signal,
  })
    .then((res) => {
      if (!res.ok || !res.body) return;

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      function read() {
        reader
          .read()
          .then(({ done, value }) => {
            if (done) return;

            buffer += decoder.decode(value, { stream: true });

            // Parse SSE messages
            const lines = buffer.split('\n');
            buffer = '';

            let data = '';
            for (const line of lines) {
              if (line.startsWith('data: ')) {
                data = line.slice(6);
              } else if (line === '' && data) {
                try {
                  const parsed = JSON.parse(data) as PullStatus;
                  onUpdate(parsed);
                } catch {
                  // ignore
                }
                data = '';
              } else if (line !== '') {
                buffer = line + '\n';
              }
            }

            read();
          })
          .catch(() => {});
      }

      read();
    })
    .catch(() => {});

  return () => controller.abort();
}
