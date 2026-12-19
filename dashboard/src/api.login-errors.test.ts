import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

function mockFetch(status: number, body: unknown) {
  return vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  });
}

describe('request() 401 handling', () => {
  const originalLocation = window.location;

  beforeEach(() => {
    Object.defineProperty(window, 'location', { value: { href: '/login' }, writable: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    vi.resetModules();
    Object.defineProperty(window, 'location', { value: originalLocation, writable: true });
  });

  it('does not redirect when the login call itself returns 401', async () => {
    vi.stubGlobal('fetch', mockFetch(401, { message: 'Invalid credentials', statusCode: 401 }));
    window.location.href = '/login?keep';
    const { api } = await import('./api');
    await expect(api.auth.login('a@example.com', 'wrong')).rejects.toThrow(/^401:/);
    expect(window.location.href).toBe('/login?keep');
  });

  it('still logs out and redirects on 401 from a protected endpoint', async () => {
    vi.stubGlobal('fetch', mockFetch(401, { message: 'Unauthorized' }));
    localStorage.setItem('token', 'expired');
    window.location.href = '/projects';
    const { request } = await import('./api');
    await expect(request('/projects')).rejects.toThrow();
    expect(window.location.href).toBe('/login');
    expect(localStorage.getItem('token')).toBeNull();
  });
});

describe('apiErrorMessage', () => {
  it('uses the API message', async () => {
    const { apiErrorMessage } = await import('./api');
    expect(apiErrorMessage(new Error('429: {"message":"Too many failed sign-in attempts. Try again in 15 minutes."}')))
      .toBe('Too many failed sign-in attempts. Try again in 15 minutes.');
  });

  it('joins validation messages', async () => {
    const { apiErrorMessage } = await import('./api');
    expect(apiErrorMessage(new Error('400: {"message":["email must be an email","password too short"]}')))
      .toBe('email must be an email. password too short');
  });

  it('falls back when the body is not JSON', async () => {
    const { apiErrorMessage } = await import('./api');
    expect(apiErrorMessage(new Error('502: <html>Bad gateway</html>'))).toBe('Something went wrong. Please try again.');
  });
});
