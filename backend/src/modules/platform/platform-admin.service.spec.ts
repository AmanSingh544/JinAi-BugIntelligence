import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PlatformAdminService } from './platform-admin.service';
import { PrismaService } from '../../shared/prisma/prisma.service';

type UserRow = {
  id: string;
  email: string;
  email_verified: boolean;
  is_platform_admin: boolean;
  platform_admin_since: Date | null;
};
type AuditRow = { action: string; target_user_id: string | null };

/** Small in-memory Prisma stand-in covering only what the service calls. */
function fakePrisma(users: UserRow[], audit: AuditRow[] = []) {
  const byId = (id: string) => users.find((u) => u.id === id);
  const matchEmail = (u: UserRow, e: string) =>
    u.email.toLowerCase() === e.toLowerCase();

  const client: any = {
    user: {
      findUnique: jest.fn(async ({ where }: any) => byId(where.id) ?? null),
      findFirst: jest.fn(
        async ({ where }: any) =>
          users.find((u) => matchEmail(u, where.email.equals)) ?? null,
      ),
      findMany: jest.fn(async ({ where }: any) => {
        if (where?.is_platform_admin)
          return users.filter((u) => u.is_platform_admin);
        if (where?.OR) {
          return users.filter(
            (u) =>
              u.email_verified &&
              where.OR.some((c: any) => matchEmail(u, c.email.equals)),
          );
        }
        return users;
      }),
      update: jest.fn(async ({ where, data }: any) =>
        Object.assign(byId(where.id)!, data),
      ),
    },
    platformAuditLog: {
      create: jest.fn(async ({ data }: any) => {
        audit.push(data);
        return data;
      }),
      count: jest.fn(
        async ({ where }: any) =>
          audit.filter(
            (a) =>
              (where.action?.in
                ? where.action.in.includes(a.action)
                : a.action === where.action) &&
              (!where.target_user_id?.in ||
                where.target_user_id.in.includes(a.target_user_id)),
          ).length,
      ),
      findMany: jest.fn(async () => audit),
    },
    $queryRaw: jest.fn(async () =>
      users
        .filter((u) => u.is_platform_admin)
        .map((u) => ({ id: u.id, email: u.email })),
    ),
    $executeRaw: jest.fn(async () => 1),
  };
  client.$transaction = jest.fn(async (arg: any) =>
    typeof arg === 'function' ? arg(client) : Promise.all(arg),
  );
  return client;
}

const user = (
  id: string,
  email: string,
  opts: Partial<UserRow> = {},
): UserRow => ({
  id,
  email,
  email_verified: true,
  is_platform_admin: false,
  platform_admin_since: null,
  ...opts,
});

function makeService(prisma: any, envEmails = '') {
  const config = { get: jest.fn(() => envEmails) } as unknown as ConfigService;
  return new PlatformAdminService(prisma as PrismaService, config);
}

const actor = { id: 'admin-1', email: 'admin@example.com' };

describe('PlatformAdminService.isPlatformAdmin', () => {
  it('is false for an unknown user', async () => {
    expect(await makeService(fakePrisma([])).isPlatformAdmin('nope')).toBe(
      false,
    );
  });

  it('is false for a flagged user whose email is not verified', async () => {
    const prisma = fakePrisma([
      user('u1', 'a@example.com', {
        is_platform_admin: true,
        email_verified: false,
      }),
    ]);
    expect(await makeService(prisma).isPlatformAdmin('u1')).toBe(false);
  });

  it('is true for a verified flagged user', async () => {
    const prisma = fakePrisma([
      user('u1', 'a@example.com', { is_platform_admin: true }),
    ]);
    expect(await makeService(prisma).isPlatformAdmin('u1')).toBe(true);
  });

  it('is false for a verified user who is neither flagged nor listed', async () => {
    const prisma = fakePrisma([user('u1', 'a@example.com')]);
    expect(
      await makeService(prisma, 'ops@example.com').isPlatformAdmin('u1'),
    ).toBe(false);
  });
});

describe('PlatformAdminService bootstrap from PLATFORM_ADMIN_EMAILS', () => {
  it('promotes a verified listed user when no admin exists, and audits it', async () => {
    const users = [user('u1', 'Ops@Example.com')];
    const audit: AuditRow[] = [];
    const service = makeService(
      fakePrisma(users, audit),
      ' ops@example.com , other@example.com',
    );
    expect(await service.isPlatformAdmin('u1')).toBe(true);
    expect(users[0].is_platform_admin).toBe(true);
    expect(audit).toEqual([
      expect.objectContaining({
        action: 'platform_admin.bootstrapped',
        target_user_id: 'u1',
      }),
    ]);
  });

  it('never promotes an unverified listed user', async () => {
    const users = [user('u1', 'ops@example.com', { email_verified: false })];
    expect(
      await makeService(fakePrisma(users), 'ops@example.com').isPlatformAdmin(
        'u1',
      ),
    ).toBe(false);
    expect(users[0].is_platform_admin).toBe(false);
  });

  it('lets several listed users bootstrap during initial setup', async () => {
    const users = [user('u1', 'a@example.com'), user('u2', 'b@example.com')];
    const service = makeService(
      fakePrisma(users),
      'a@example.com,b@example.com',
    );
    expect(await service.isPlatformAdmin('u1')).toBe(true);
    expect(await service.isPlatformAdmin('u2')).toBe(true);
  });

  it('ignores the list once an admin has been granted or revoked through the API', async () => {
    const users = [
      user('u1', 'a@example.com', { is_platform_admin: true }),
      user('u2', 'b@example.com'),
    ];
    const audit: AuditRow[] = [
      { action: 'platform_admin.granted', target_user_id: 'u1' },
    ];
    const service = makeService(fakePrisma(users, audit), 'b@example.com');
    expect(await service.isPlatformAdmin('u2')).toBe(false);
    expect(users[1].is_platform_admin).toBe(false);
  });

  it('does not re-promote a revoked admin who is still listed', async () => {
    const users = [
      user('u1', 'a@example.com', { is_platform_admin: true }),
      user('u2', 'b@example.com'),
    ];
    const audit: AuditRow[] = [
      { action: 'platform_admin.bootstrapped', target_user_id: 'u1' },
      { action: 'platform_admin.bootstrapped', target_user_id: 'u2' },
      { action: 'platform_admin.revoked', target_user_id: 'u2' },
    ];
    expect(
      await makeService(
        fakePrisma(users, audit),
        'a@example.com,b@example.com',
      ).isPlatformAdmin('u2'),
    ).toBe(false);
  });

  it('runs at startup for verified listed users', async () => {
    const users = [
      user('u1', 'ops@example.com'),
      user('u2', 'someone@example.com'),
    ];
    await makeService(
      fakePrisma(users),
      'ops@example.com',
    ).onApplicationBootstrap();
    expect(users[0].is_platform_admin).toBe(true);
    expect(users[1].is_platform_admin).toBe(false);
  });
});

describe('PlatformAdminService.grant', () => {
  it('rejects an email with no account', async () => {
    await expect(
      makeService(fakePrisma([])).grant('ghost@example.com', actor),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects an account that has not verified its email', async () => {
    const prisma = fakePrisma([
      user('u2', 'new@example.com', { email_verified: false }),
    ]);
    await expect(
      makeService(prisma).grant('new@example.com', actor),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('grants admin case-insensitively and writes the audit log', async () => {
    const users = [user('u2', 'New@Example.com')];
    const audit: AuditRow[] = [];
    const result = await makeService(fakePrisma(users, audit)).grant(
      'new@example.com',
      actor,
    );
    expect(result.id).toBe('u2');
    expect(users[0].is_platform_admin).toBe(true);
    expect(users[0].platform_admin_since).toBeInstanceOf(Date);
    expect(audit).toEqual([
      expect.objectContaining({
        action: 'platform_admin.granted',
        target_user_id: 'u2',
      }),
    ]);
  });

  it('is a no-op for someone who is already an admin', async () => {
    const audit: AuditRow[] = [];
    const prisma = fakePrisma(
      [user('u2', 'b@example.com', { is_platform_admin: true })],
      audit,
    );
    await makeService(prisma).grant('b@example.com', actor);
    expect(audit).toHaveLength(0);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
});

describe('PlatformAdminService.revoke', () => {
  it('refuses to remove the last admin', async () => {
    const users = [user('u1', 'a@example.com', { is_platform_admin: true })];
    await expect(
      makeService(fakePrisma(users)).revoke('u1', actor),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(users[0].is_platform_admin).toBe(true);
  });

  it('returns 404 for a user who is not an admin', async () => {
    const users = [
      user('u1', 'a@example.com', { is_platform_admin: true }),
      user('u2', 'b@example.com'),
    ];
    await expect(
      makeService(fakePrisma(users)).revoke('u2', actor),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('removes an admin when another remains, and writes the audit log', async () => {
    const users = [
      user('u1', 'a@example.com', { is_platform_admin: true }),
      user('u2', 'b@example.com', { is_platform_admin: true }),
    ];
    const audit: AuditRow[] = [];
    await makeService(fakePrisma(users, audit)).revoke('u2', actor);
    expect(users[1].is_platform_admin).toBe(false);
    expect(audit).toEqual([
      expect.objectContaining({
        action: 'platform_admin.revoked',
        target_user_id: 'u2',
      }),
    ]);
  });
});
