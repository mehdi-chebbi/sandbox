// ── Token helpers ────────────────────────────────────────────────────────────

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('oss_sandbox_token');
}

export function setToken(token: string): void {
  localStorage.setItem('oss_sandbox_token', token);
}

export function clearToken(): void {
  localStorage.removeItem('oss_sandbox_token');
}

export function isAuthenticated(): boolean {
  return !!getToken();
}

// ── JWT decode ───────────────────────────────────────────────────────────────

interface JwtPayload {
  userId: number;
  email: string;
  role: 'user' | 'admin';
  iat?: number;
  exp?: number;
}

export function parseJwt(token: string): JwtPayload {
  const base64Url = token.split('.')[1];
  if (!base64Url) throw new Error('Invalid token');
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const jsonPayload = decodeURIComponent(
    atob(base64)
      .split('')
      .map((c) => `%${('00' + c.charCodeAt(0).toString(16)).slice(-2)}`)
      .join(''),
  );
  return JSON.parse(jsonPayload) as JwtPayload;
}
