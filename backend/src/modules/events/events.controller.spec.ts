import { UnauthorizedException } from '@nestjs/common';
import { EventsController, SSE_TICKET_TTL_SECONDS } from './events.controller';

function setup() {
  const store = new Map<string, string>();
  const redis: any = {
    set: jest.fn(async (k: string, v: string) => {
      store.set(k, v);
      return 'OK';
    }),
    getdel: jest.fn(async (k: string) => {
      const v = store.get(k) ?? null;
      store.delete(k);
      return v;
    }),
  };
  const sse: any = { subscribe: jest.fn(), unsubscribe: jest.fn() };
  const prisma: any = {
    tenantMember: {
      findMany: jest.fn(async () => [{ tenant_id: 't1' }]),
    },
  };
  const ctrl = new EventsController(sse, prisma, redis);
  const req: any = { on: jest.fn() };
  const res: any = {
    set: jest.fn(),
    flushHeaders: jest.fn(),
    write: jest.fn(),
  };
  return { ctrl, redis, sse, store, req, res };
}

describe('EventsController stream tickets', () => {
  it('issues a 64-hex ticket stored only as a hash, with a short TTL', async () => {
    const { ctrl, redis, store } = setup();
    const { ticket, expiresIn } = await ctrl.ticket({ sub: 'u1' });
    expect(ticket).toMatch(/^[0-9a-f]{64}$/);
    expect(expiresIn).toBe(SSE_TICKET_TTL_SECONDS);
    const [key, value, ex, ttl] = redis.set.mock.calls[0];
    expect(key).not.toContain(ticket);
    expect([value, ex, ttl]).toEqual(['u1', 'EX', SSE_TICKET_TTL_SECONDS]);
    expect(store.size).toBe(1);
  });

  it('opens the stream once per ticket', async () => {
    const { ctrl, sse, req, res } = setup();
    const { ticket } = await ctrl.ticket({ sub: 'u1' });
    await ctrl.stream(ticket, req, res);
    expect(sse.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1', tenantIds: ['t1'] }),
    );
    await expect(ctrl.stream(ticket, req, res)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('refuses missing, malformed and unknown tickets', async () => {
    const { ctrl, req, res } = setup();
    await expect(ctrl.stream(undefined, req, res)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(ctrl.stream('eyJhbGciOi.jwt.token', req, res)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(ctrl.stream('0'.repeat(64), req, res)).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
