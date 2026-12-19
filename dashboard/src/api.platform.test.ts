import { describe, it, expect, vi, afterEach } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('platform admin API helpers', () => {
  it('treats 204 No Content from revoke as success without parsing a body', async () => {
    const json = vi.fn().mockRejectedValue(new SyntaxError('Unexpected end of JSON input'));
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 204, json, text: () => Promise.resolve('') });
    vi.stubGlobal('fetch', fetchMock);
    const { api } = await import('./api');
    await expect(api.platform.revokeAdmin('u-1')).resolves.toBeUndefined();
    expect(json).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/platform\/admins\/u-1$/);
    expect(fetchMock.mock.calls[0][1].method).toBe('DELETE');
  });

  it('shows the API message when granting fails', async () => {
    const body = { message: 'No account uses this email. Ask them to sign up first, then try again.', statusCode: 404 };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false, status: 404, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)),
    }));
    const { api, apiErrorMessage } = await import('./api');
    const err = await api.platform.grantAdmin('nobody@example.com').catch((e: unknown) => e);
    expect(apiErrorMessage(err)).toBe(body.message);
  });
});
