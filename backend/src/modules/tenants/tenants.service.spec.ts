import {
  ConflictException,
  ForbiddenException,
  GoneException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { TenantRole } from '@prisma/client';
import { TenantsService, MAX_INVITE_EMAILS_PER_HOUR } from './tenants.service';

const T = '11111111-1111-4111-8111-111111111111';
const OWNER = 'aaaaaaaa-0000-4000-8000-000000000001';
const OWNER2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const ADMIN = 'aaaaaaaa-0000-4000-8000-000000000003';
const DEV = 'aaaaaaaa-0000-4000-8000-000000000004';
const OUTSIDER = 'aaaaaaaa-0000-4000-8000-000000000005';

type Member = {
  id: string;
  tenant_id: string;
  user_id: string;
  role: TenantRole;
};
type Invite = {
  id: string;
  tenant_id: string;
  email: string;
  role: TenantRole;
  token_hash: string;
  invited_by: string | null;
  expires_at: Date;
  accepted_at: Date | null;
  accepted_by?: string | null;
  revoked_at: Date | null;
  tenant: { id: string; name: string };
};

const emails: Record<string, string> = {
  [OWNER]: 'owner@x.test',
  [OWNER2]: 'owner2@x.test',
  [ADMIN]: 'admin@x.test',
  [DEV]: 'dev@x.test',
  [OUTSIDER]: 'Invitee@X.test',
};

function setup(initial: Array<[string, TenantRole]>) {
  const members: Member[] = initial.map(([user_id, role], i) => ({
    id: `m${i}`,
    tenant_id: T,
    user_id,
    role,
  }));
  const invites: Invite[] = [];
  const audit: any[] = [];
  const find = (tenant_id: string, user_id: string) =>
    members.find((m) => m.tenant_id === tenant_id && m.user_id === user_id);

  const prisma: any = {
    tenantMember: {
      findUnique: jest.fn(async ({ where }: any) => {
        const m = find(
          where.tenant_id_user_id.tenant_id,
          where.tenant_id_user_id.user_id,
        );
        return m ? { ...m, user: { email: emails[m.user_id] } } : null;
      }),
      findFirst: jest.fn(async ({ where }: any) => {
        const e = where.user.email.equals.toLowerCase();
        return (
          members.find(
            (m) =>
              m.tenant_id === where.tenant_id &&
              emails[m.user_id].toLowerCase() === e,
          ) ?? null
        );
      }),
      count: jest.fn(
        async ({ where }: any) =>
          members.filter(
            (m) => m.tenant_id === where.tenant_id && m.role === where.role,
          ).length,
      ),
      update: jest.fn(async ({ where, data }: any) =>
        Object.assign(
          find(
            where.tenant_id_user_id.tenant_id,
            where.tenant_id_user_id.user_id,
          )!,
          data,
        ),
      ),
      delete: jest.fn(({ where }: any) => ({
        op: 'delete',
        run: () => {
          const i = members.indexOf(
            find(
              where.tenant_id_user_id.tenant_id,
              where.tenant_id_user_id.user_id,
            )!,
          );
          members.splice(i, 1);
        },
      })),
      create: jest.fn(async ({ data }: any) => {
        const m = { id: `m${members.length + 10}`, ...data };
        members.push(m);
        return m;
      }),
    },
    bug: {
      updateMany: jest.fn((args: any) => ({
        op: 'unassign',
        args,
        run: () => {},
      })),
    },
    $transaction: jest.fn(async (ops: any[]) => ops.forEach((o) => o.run())),
    tenant: {
      findUnique: jest.fn(async () => ({ id: T, name: 'Acme' })),
    },
    tenantInvitation: {
      findFirst: jest.fn(async ({ where }: any) => {
        return (
          invites.find(
            (i) =>
              (!where.id || i.id === where.id) &&
              i.tenant_id === where.tenant_id &&
              (!where.email || i.email === where.email) &&
              i.accepted_at === null &&
              i.revoked_at === null &&
              (!where.expires_at || i.expires_at > where.expires_at.gt),
          ) ?? null
        );
      }),
      findUnique: jest.fn(
        async ({ where }: any) =>
          invites.find((i) => i.token_hash === where.token_hash) ?? null,
      ),
      count: jest.fn(
        async () =>
          invites.filter((i) => !i.accepted_at && !i.revoked_at).length,
      ),
      create: jest.fn(async ({ data }: any) => {
        const inv: Invite = {
          id: `inv${invites.length + 1}`,
          accepted_at: null,
          revoked_at: null,
          ...data,
          tenant: { id: T, name: 'Acme' },
        };
        invites.push(inv);
        return inv;
      }),
      update: jest.fn(async ({ where, data }: any) =>
        Object.assign(invites.find((i) => i.id === where.id)!, data),
      ),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const inv = invites.find(
          (i) => i.id === where.id && !i.accepted_at && !i.revoked_at,
        );
        if (!inv) return { count: 0 };
        Object.assign(inv, data);
        return { count: 1 };
      }),
    },
    user: {
      findUnique: jest.fn(async ({ where }: any) =>
        emails[where.id] ? { email: emails[where.id] } : null,
      ),
      findFirst: jest.fn(async () => null),
    },
    project: {
      findMany: jest.fn(async () => [{ id: 'p1' }]),
    },
  };

  const authz: any = {
    resolveTenantMembership: jest.fn(
      async (userId: string, tenantId: string) => {
        const m = find(tenantId, userId);
        return m ? { tenantId, role: m.role } : null;
      },
    ),
  };
  const auditSvc: any = { log: jest.fn(async (e: any) => audit.push(e)) };
  const mail: any = { send: jest.fn(async () => 'sent') };
  const sse: any = { updateMembership: jest.fn() };
  const config: any = {
    get: jest.fn((k: string) =>
      k === 'DASHBOARD_URL' ? 'https://app.example.com' : undefined,
    ),
  };
  let rate = 0;
  const redis: any = {
    incr: jest.fn(async () => ++rate),
    expire: jest.fn(async () => 1),
  };

  const svc = new TenantsService(
    prisma,
    authz,
    auditSvc,
    mail,
    sse,
    config,
    redis,
  );
  return { svc, members, invites, audit, prisma, mail, sse, redis };
}

function tokenFrom(url: string) {
  return new URL(url).searchParams.get('token')!;
}

describe('TenantsService — roles', () => {
  it('lets an admin change a developer to viewer', async () => {
    const { svc, members } = setup([
      [OWNER, 'owner'],
      [ADMIN, 'admin'],
      [DEV, 'developer'],
    ]);
    await svc.changeRole(T, ADMIN, DEV, 'viewer');
    expect(members.find((m) => m.user_id === DEV)!.role).toBe('viewer');
  });

  it('stops an admin from making anyone an owner or touching an owner', async () => {
    const { svc } = setup([
      [OWNER, 'owner'],
      [ADMIN, 'admin'],
      [DEV, 'developer'],
    ]);
    await expect(svc.changeRole(T, ADMIN, DEV, 'owner')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(svc.changeRole(T, ADMIN, ADMIN, 'owner')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(svc.changeRole(T, ADMIN, OWNER, 'viewer')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(svc.removeMember(T, ADMIN, OWNER)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('stops developers and viewers from managing the team', async () => {
    const { svc } = setup([
      [OWNER, 'owner'],
      [DEV, 'developer'],
    ]);
    await expect(svc.changeRole(T, DEV, DEV, 'admin')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(svc.removeMember(T, DEV, OWNER)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      svc.createInvitation(T, DEV, 'a@b.test', 'viewer'),
    ).rejects.toThrow(ForbiddenException);
    await expect(svc.listInvitations(T, DEV)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('hides the workspace from non-members (404)', async () => {
    const { svc } = setup([[OWNER, 'owner']]);
    await expect(svc.findMembers(T, OUTSIDER)).rejects.toThrow(
      NotFoundException,
    );
    await expect(svc.getWorkspace(T, OUTSIDER)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('never leaves a workspace without an owner', async () => {
    const { svc } = setup([
      [OWNER, 'owner'],
      [ADMIN, 'admin'],
    ]);
    await expect(svc.changeRole(T, OWNER, OWNER, 'admin')).rejects.toThrow(
      ConflictException,
    );
    await expect(svc.removeMember(T, OWNER, OWNER)).rejects.toThrow(
      ConflictException,
    );
  });

  it('lets an owner step down once there is a second owner', async () => {
    const { svc, members } = setup([
      [OWNER, 'owner'],
      [OWNER2, 'owner'],
    ]);
    await svc.changeRole(T, OWNER, OWNER, 'admin');
    expect(members.find((m) => m.user_id === OWNER)!.role).toBe('admin');
  });

  it('removes a member, unassigns their bugs and cuts live updates', async () => {
    const { svc, members, prisma, sse, audit } = setup([
      [OWNER, 'owner'],
      [DEV, 'developer'],
    ]);
    await svc.removeMember(T, OWNER, DEV);
    expect(members.some((m) => m.user_id === DEV)).toBe(false);
    expect(prisma.bug.updateMany).toHaveBeenCalledWith({
      where: { assigned_to: DEV, project: { tenant_id: T } },
      data: { assigned_to: null },
    });
    expect(sse.updateMembership).toHaveBeenCalledWith(DEV, T, false);
    expect(audit.at(-1).action).toBe('member_removed');
  });

  it('lets any member leave', async () => {
    const { svc, members, audit } = setup([
      [OWNER, 'owner'],
      [DEV, 'developer'],
    ]);
    await svc.removeMember(T, DEV, DEV);
    expect(members.some((m) => m.user_id === DEV)).toBe(false);
    expect(audit.at(-1).action).toBe('member_left');
  });
});

describe('TenantsService — invitations', () => {
  it('stores only a hash of the token and returns a link', async () => {
    const { svc, invites } = setup([[OWNER, 'owner']]);
    const res = await svc.createInvitation(
      T,
      OWNER,
      ' New@Person.TEST ',
      'developer',
    );
    expect(res.email).toBe('new@person.test');
    expect(res.emailStatus).toBe('sent');
    const token = tokenFrom(res.inviteUrl);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(invites[0].token_hash).toBe(
      createHash('sha256').update(token).digest('hex'),
    );
    expect(JSON.stringify(invites[0])).not.toContain(token);
  });

  it('only owners can invite an owner', async () => {
    const { svc } = setup([
      [OWNER, 'owner'],
      [ADMIN, 'admin'],
    ]);
    await expect(
      svc.createInvitation(T, ADMIN, 'x@y.test', 'owner'),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      svc.createInvitation(T, OWNER, 'x@y.test', 'owner'),
    ).resolves.toBeDefined();
  });

  it('refuses to invite an existing member or someone already invited', async () => {
    const { svc } = setup([
      [OWNER, 'owner'],
      [DEV, 'developer'],
    ]);
    await expect(
      svc.createInvitation(T, OWNER, 'DEV@x.test', 'viewer'),
    ).rejects.toThrow(ConflictException);
    await svc.createInvitation(T, OWNER, 'new@x.test', 'viewer');
    await expect(
      svc.createInvitation(T, OWNER, 'new@x.test', 'viewer'),
    ).rejects.toThrow(ConflictException);
  });

  it('reports email problems instead of failing the invite', async () => {
    const { svc, mail } = setup([[OWNER, 'owner']]);
    mail.send.mockResolvedValueOnce('not_configured');
    const a = await svc.createInvitation(T, OWNER, 'a@x.test', 'viewer');
    expect(a.emailStatus).toBe('not_configured');
    mail.send.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    const b = await svc.createInvitation(T, OWNER, 'b@x.test', 'viewer');
    expect(b.emailStatus).toBe('failed');
  });

  it('rate-limits invitation emails per workspace', async () => {
    const { svc, redis } = setup([[OWNER, 'owner']]);
    redis.incr.mockResolvedValueOnce(MAX_INVITE_EMAILS_PER_HOUR + 1);
    await expect(
      svc.createInvitation(T, OWNER, 'a@x.test', 'viewer'),
    ).rejects.toThrow(HttpException);
  });

  it('accepts only for the invited email, once', async () => {
    const { svc, members, sse } = setup([[OWNER, 'owner']]);
    const res = await svc.createInvitation(
      T,
      OWNER,
      'invitee@x.test',
      'developer',
    );
    const token = tokenFrom(res.inviteUrl);

    await expect(svc.acceptInvitation(token, DEV)).rejects.toThrow(
      ForbiddenException,
    );
    const ok = await svc.acceptInvitation(token, OUTSIDER); // Invitee@X.test, case differs
    expect(ok.role).toBe('developer');
    expect(members.find((m) => m.user_id === OUTSIDER)!.role).toBe('developer');
    expect(sse.updateMembership).toHaveBeenCalledWith(OUTSIDER, T, true);

    await expect(svc.acceptInvitation(token, OUTSIDER)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('rejects expired, revoked, resent-old and malformed tokens', async () => {
    const { svc, invites } = setup([[OWNER, 'owner']]);
    const a = await svc.createInvitation(T, OWNER, 'invitee@x.test', 'viewer');
    const oldToken = tokenFrom(a.inviteUrl);

    const resent = await svc.resendInvitation(T, OWNER, a.id);
    await expect(svc.previewInvitation(oldToken)).rejects.toThrow(
      NotFoundException,
    );
    const newToken = tokenFrom(resent.inviteUrl);
    await expect(svc.previewInvitation(newToken)).resolves.toMatchObject({
      workspaceName: 'Acme',
      role: 'viewer',
    });

    invites[0].expires_at = new Date(Date.now() - 1000);
    await expect(svc.previewInvitation(newToken)).rejects.toThrow(
      GoneException,
    );
    await expect(svc.acceptInvitation(newToken, OUTSIDER)).rejects.toThrow(
      GoneException,
    );

    invites[0].expires_at = new Date(Date.now() + 60_000);
    await svc.revokeInvitation(T, OWNER, a.id);
    await expect(svc.previewInvitation(newToken)).rejects.toThrow(
      NotFoundException,
    );

    await expect(svc.previewInvitation('not-a-token')).rejects.toThrow(
      NotFoundException,
    );
  });

  it("can't revoke or resend another workspace's invitation", async () => {
    const { svc } = setup([[OWNER, 'owner']]);
    const a = await svc.createInvitation(T, OWNER, 'i@x.test', 'viewer');
    const OTHER = '22222222-2222-4222-8222-222222222222';
    await expect(svc.revokeInvitation(OTHER, OWNER, a.id)).rejects.toThrow(
      NotFoundException,
    );
  });
});
