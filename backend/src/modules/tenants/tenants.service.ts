import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'crypto';
import type Redis from 'ioredis';
import { TenantRole } from '@prisma/client';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { REDIS_CLIENT } from '../../shared/redis/redis.provider';
import { MailService, escapeHtml } from '../../shared/mail/mail.service';
import { AuthorizationService } from '../auth/authorization.service';
import { AuditService } from '../audit/audit.service';
import { EventsSseService } from '../events/events-sse.service';

/** How long an invitation link stays valid. */
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** At most this many pending invitations per workspace. */
export const MAX_PENDING_INVITES = 100;
/** At most this many invitation emails (new + resent) per workspace per hour. */
export const MAX_INVITE_EMAILS_PER_HOUR = 30;

const ROLE_RANK: Record<TenantRole, number> = {
  viewer: 0,
  developer: 1,
  admin: 2,
  owner: 3,
};

export type EmailStatus = 'sent' | 'not_configured' | 'failed';

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

@Injectable()
export class TenantsService {
  private readonly logger = new Logger(TenantsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly sse: EventsSseService,
    private readonly config: ConfigService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  // ── Helpers ────────────────────────────────────────────────────────────────

  /** The caller's role in the workspace; 404 if they aren't a member (don't reveal it exists). */
  private async requireMember(
    tenantId: string,
    userId: string,
  ): Promise<TenantRole> {
    const m = await this.authz.resolveTenantMembership(userId, tenantId);
    if (!m) throw new NotFoundException('Workspace not found');
    return m.role;
  }

  private async requireAdmin(
    tenantId: string,
    userId: string,
  ): Promise<TenantRole> {
    const role = await this.requireMember(tenantId, userId);
    if (ROLE_RANK[role] < ROLE_RANK.admin) {
      throw new ForbiddenException(
        'Only workspace admins and owners can manage the team',
      );
    }
    return role;
  }

  private dashboardUrl(): string {
    return (
      this.config.get<string>('DASHBOARD_URL') ?? 'http://localhost:5173'
    ).replace(/\/$/, '');
  }

  private inviteUrl(token: string): string {
    return `${this.dashboardUrl()}/invite?token=${token}`;
  }

  private async countOwners(tenantId: string): Promise<number> {
    return this.prisma.tenantMember.count({
      where: { tenant_id: tenantId, role: TenantRole.owner },
    });
  }

  /** Throttle invitation emails per workspace so the feature can't be used to spam. */
  private async takeInviteEmailSlot(tenantId: string) {
    const key = `invite:rate:${tenantId}`;
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.expire(key, 3600);
    if (count > MAX_INVITE_EMAILS_PER_HOUR) {
      throw new HttpException(
        `Too many invitations sent from this workspace. Try again within the hour (limit ${MAX_INVITE_EMAILS_PER_HOUR} per hour).`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async sendInviteEmail(params: {
    to: string;
    token: string;
    workspaceName: string;
    inviterEmail: string;
    role: TenantRole;
  }): Promise<EmailStatus> {
    const url = this.inviteUrl(params.token);
    const ws = escapeHtml(params.workspaceName);
    const inviter = escapeHtml(params.inviterEmail);
    try {
      return await this.mail.send({
        to: params.to,
        subject: `You're invited to ${params.workspaceName} on Bug Intelligence`,
        text:
          `${params.inviterEmail} invited you to join the "${params.workspaceName}" workspace as ${params.role}.\n\n` +
          `Accept the invitation: ${url}\n\nThis link expires in 7 days. If you weren't expecting it, you can ignore this email.`,
        html:
          `<p>${inviter} invited you to join the <strong>${ws}</strong> workspace as <strong>${params.role}</strong>.</p>` +
          `<p><a href="${url}">Accept the invitation</a></p>` +
          `<p>This link expires in 7 days. If you weren't expecting it, you can ignore this email.</p>`,
      });
    } catch (err) {
      this.logger.error(
        `Failed to send invitation email: ${(err as Error).message}`,
      );
      return 'failed';
    }
  }

  // ── Workspaces ─────────────────────────────────────────────────────────────

  async createDefaultTenantForUser(userId: string, userEmail: string) {
    const tenant = await this.prisma.tenant.create({
      data: {
        name: `${userEmail.split('@')[0]}'s workspace`,
        members: { create: { user_id: userId, role: TenantRole.owner } },
      },
    });
    this.logger.log(
      `Default tenant created id=${tenant.id} for user=${userId}`,
    );
    return tenant;
  }

  /** Every workspace the user belongs to, with their role. */
  async listMyWorkspaces(userId: string) {
    const memberships = await this.prisma.tenantMember.findMany({
      where: { user_id: userId },
      orderBy: { created_at: 'asc' },
      select: {
        role: true,
        tenant: {
          select: {
            id: true,
            name: true,
            _count: { select: { projects: true, members: true } },
          },
        },
      },
    });
    return memberships.map((m) => ({
      id: m.tenant.id,
      name: m.tenant.name,
      role: m.role,
      projectCount: m.tenant._count.projects,
      memberCount: m.tenant._count.members,
    }));
  }

  async getWorkspace(tenantId: string, userId: string) {
    const role = await this.requireMember(tenantId, userId);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, name: true, created_at: true },
    });
    if (!tenant) throw new NotFoundException('Workspace not found');
    return { ...tenant, role };
  }

  async renameWorkspace(tenantId: string, userId: string, name: string) {
    await this.requireAdmin(tenantId, userId);
    const clean = name.trim();
    if (!clean) throw new BadRequestException('Workspace name cannot be empty');
    const before = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true },
    });
    const tenant = await this.prisma.tenant.update({
      where: { id: tenantId },
      data: { name: clean },
      select: { id: true, name: true },
    });
    await this.audit.log({
      tenantId,
      actorId: userId,
      action: 'workspace_renamed',
      entityType: 'tenant',
      entityId: tenantId,
      metadata: { from: before?.name, to: clean },
    });
    return tenant;
  }

  // ── Members ────────────────────────────────────────────────────────────────

  /** Any member can see who else is in the workspace. */
  async findMembers(tenantId: string, actorId: string) {
    await this.requireMember(tenantId, actorId);
    const members = await this.prisma.tenantMember.findMany({
      where: { tenant_id: tenantId },
      orderBy: { created_at: 'asc' },
      select: {
        role: true,
        created_at: true,
        user: { select: { id: true, email: true, email_verified: true } },
      },
    });
    return members.map((m) => ({
      userId: m.user.id,
      email: m.user.email,
      emailVerified: m.user.email_verified,
      role: m.role,
      joinedAt: m.created_at,
    }));
  }

  async changeRole(
    tenantId: string,
    actorId: string,
    memberUserId: string,
    newRole: TenantRole,
  ) {
    const actorRole = await this.requireAdmin(tenantId, actorId);
    const member = await this.prisma.tenantMember.findUnique({
      where: {
        tenant_id_user_id: { tenant_id: tenantId, user_id: memberUserId },
      },
      include: { user: { select: { email: true } } },
    });
    if (!member) throw new NotFoundException('Member not found');
    if (member.role === newRole) return { userId: memberUserId, role: newRole };

    // Only owners can touch owners, or make someone an owner.
    if (
      (member.role === TenantRole.owner || newRole === TenantRole.owner) &&
      actorRole !== TenantRole.owner
    ) {
      throw new ForbiddenException(
        'Only owners can change an owner or make someone an owner',
      );
    }
    if (
      member.role === TenantRole.owner &&
      (await this.countOwners(tenantId)) <= 1
    ) {
      throw new ConflictException(
        'The workspace needs at least one owner. Make someone else an owner first.',
      );
    }

    await this.prisma.tenantMember.update({
      where: {
        tenant_id_user_id: { tenant_id: tenantId, user_id: memberUserId },
      },
      data: { role: newRole },
    });
    await this.audit.log({
      tenantId,
      actorId,
      action: 'member_role_changed',
      entityType: 'tenant_member',
      entityId: member.id,
      metadata: {
        userId: memberUserId,
        email: member.user.email,
        from: member.role,
        to: newRole,
      },
    });
    return { userId: memberUserId, role: newRole };
  }

  /** Remove someone else (admins/owners), or leave the workspace yourself (anyone). */
  async removeMember(tenantId: string, actorId: string, memberUserId: string) {
    const leaving = actorId === memberUserId;
    const actorRole = leaving
      ? await this.requireMember(tenantId, actorId)
      : await this.requireAdmin(tenantId, actorId);

    const member = await this.prisma.tenantMember.findUnique({
      where: {
        tenant_id_user_id: { tenant_id: tenantId, user_id: memberUserId },
      },
      include: { user: { select: { email: true } } },
    });
    if (!member) throw new NotFoundException('Member not found');

    if (
      !leaving &&
      member.role === TenantRole.owner &&
      actorRole !== TenantRole.owner
    ) {
      throw new ForbiddenException('Only owners can remove an owner');
    }
    if (
      member.role === TenantRole.owner &&
      (await this.countOwners(tenantId)) <= 1
    ) {
      throw new ConflictException(
        leaving
          ? "You're the only owner. Make someone else an owner before leaving."
          : 'Cannot remove the last owner of the workspace',
      );
    }

    await this.prisma.$transaction([
      this.prisma.tenantMember.delete({
        where: {
          tenant_id_user_id: { tenant_id: tenantId, user_id: memberUserId },
        },
      }),
      // They can no longer see these bugs, so don't leave bugs assigned to them.
      this.prisma.bug.updateMany({
        where: { assigned_to: memberUserId, project: { tenant_id: tenantId } },
        data: { assigned_to: null },
      }),
    ]);
    // Stop live updates for this workspace on their open dashboards right away.
    this.sse.updateMembership(memberUserId, tenantId, false);

    await this.audit.log({
      tenantId,
      actorId,
      action: leaving ? 'member_left' : 'member_removed',
      entityType: 'tenant_member',
      entityId: member.id,
      metadata: {
        userId: memberUserId,
        email: member.user.email,
        role: member.role,
      },
    });
    return { success: true };
  }

  // ── Invitations ────────────────────────────────────────────────────────────

  async listInvitations(tenantId: string, actorId: string) {
    await this.requireAdmin(tenantId, actorId);
    const invites = await this.prisma.tenantInvitation.findMany({
      where: { tenant_id: tenantId, accepted_at: null, revoked_at: null },
      orderBy: { created_at: 'desc' },
      select: {
        id: true,
        email: true,
        role: true,
        expires_at: true,
        created_at: true,
        invited_by: true,
      },
    });
    const inviterIds = [
      ...new Set(
        invites.map((i) => i.invited_by).filter((x): x is string => !!x),
      ),
    ];
    const inviters = inviterIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: inviterIds } },
          select: { id: true, email: true },
        })
      : [];
    const emailById = new Map(inviters.map((u) => [u.id, u.email]));
    const now = Date.now();
    return invites.map((i) => ({
      id: i.id,
      email: i.email,
      role: i.role,
      invitedBy: i.invited_by ? (emailById.get(i.invited_by) ?? null) : null,
      createdAt: i.created_at,
      expiresAt: i.expires_at,
      expired: i.expires_at.getTime() < now,
    }));
  }

  async createInvitation(
    tenantId: string,
    actorId: string,
    rawEmail: string,
    role: TenantRole,
  ) {
    const actorRole = await this.requireAdmin(tenantId, actorId);
    if (role === TenantRole.owner && actorRole !== TenantRole.owner) {
      throw new ForbiddenException('Only owners can invite another owner');
    }
    const email = normalizeEmail(rawEmail);

    const existingMember = await this.prisma.tenantMember.findFirst({
      where: {
        tenant_id: tenantId,
        user: { email: { equals: email, mode: 'insensitive' } },
      },
      select: { id: true },
    });
    if (existingMember)
      throw new ConflictException(
        `${email} is already a member of this workspace`,
      );

    const pending = await this.prisma.tenantInvitation.findFirst({
      where: {
        tenant_id: tenantId,
        email,
        accepted_at: null,
        revoked_at: null,
        expires_at: { gt: new Date() },
      },
      select: { id: true },
    });
    if (pending) {
      throw new ConflictException(
        `${email} already has a pending invitation. Resend it instead.`,
      );
    }
    const pendingCount = await this.prisma.tenantInvitation.count({
      where: {
        tenant_id: tenantId,
        accepted_at: null,
        revoked_at: null,
        expires_at: { gt: new Date() },
      },
    });
    if (pendingCount >= MAX_PENDING_INVITES) {
      throw new ConflictException(
        `This workspace already has ${MAX_PENDING_INVITES} pending invitations. Revoke some first.`,
      );
    }
    await this.takeInviteEmailSlot(tenantId);

    const token = randomBytes(32).toString('hex');
    const invite = await this.prisma.tenantInvitation.create({
      data: {
        tenant_id: tenantId,
        email,
        role,
        token_hash: hashToken(token),
        invited_by: actorId,
        expires_at: new Date(Date.now() + INVITE_TTL_MS),
      },
      include: { tenant: { select: { name: true } } },
    });
    const inviter = await this.prisma.user.findUnique({
      where: { id: actorId },
      select: { email: true },
    });
    const emailStatus = await this.sendInviteEmail({
      to: email,
      token,
      workspaceName: invite.tenant.name,
      inviterEmail: inviter?.email ?? 'A teammate',
      role,
    });
    await this.audit.log({
      tenantId,
      actorId,
      action: 'member_invited',
      entityType: 'tenant_invitation',
      entityId: invite.id,
      metadata: { email, role, emailStatus },
    });
    return {
      id: invite.id,
      email,
      role,
      expiresAt: invite.expires_at,
      emailStatus,
      // Shown once to the admin, so they can share it themselves if email isn't set up.
      inviteUrl: this.inviteUrl(token),
    };
  }

  async resendInvitation(
    tenantId: string,
    actorId: string,
    invitationId: string,
  ) {
    const actorRole = await this.requireAdmin(tenantId, actorId);
    const invite = await this.prisma.tenantInvitation.findFirst({
      where: {
        id: invitationId,
        tenant_id: tenantId,
        accepted_at: null,
        revoked_at: null,
      },
      include: { tenant: { select: { name: true } } },
    });
    if (!invite) throw new NotFoundException('Invitation not found');
    if (invite.role === TenantRole.owner && actorRole !== TenantRole.owner) {
      throw new ForbiddenException(
        'Only owners can resend an owner invitation',
      );
    }
    await this.takeInviteEmailSlot(tenantId);

    // New token: the old link stops working.
    const token = randomBytes(32).toString('hex');
    const updated = await this.prisma.tenantInvitation.update({
      where: { id: invite.id },
      data: {
        token_hash: hashToken(token),
        expires_at: new Date(Date.now() + INVITE_TTL_MS),
      },
    });
    const inviter = await this.prisma.user.findUnique({
      where: { id: actorId },
      select: { email: true },
    });
    const emailStatus = await this.sendInviteEmail({
      to: invite.email,
      token,
      workspaceName: invite.tenant.name,
      inviterEmail: inviter?.email ?? 'A teammate',
      role: invite.role,
    });
    await this.audit.log({
      tenantId,
      actorId,
      action: 'member_invite_resent',
      entityType: 'tenant_invitation',
      entityId: invite.id,
      metadata: { email: invite.email, emailStatus },
    });
    return {
      id: invite.id,
      email: invite.email,
      role: invite.role,
      expiresAt: updated.expires_at,
      emailStatus,
      inviteUrl: this.inviteUrl(token),
    };
  }

  async revokeInvitation(
    tenantId: string,
    actorId: string,
    invitationId: string,
  ) {
    const actorRole = await this.requireAdmin(tenantId, actorId);
    const invite = await this.prisma.tenantInvitation.findFirst({
      where: {
        id: invitationId,
        tenant_id: tenantId,
        accepted_at: null,
        revoked_at: null,
      },
    });
    if (!invite) throw new NotFoundException('Invitation not found');
    if (invite.role === TenantRole.owner && actorRole !== TenantRole.owner) {
      throw new ForbiddenException(
        'Only owners can revoke an owner invitation',
      );
    }
    await this.prisma.tenantInvitation.update({
      where: { id: invite.id },
      data: { revoked_at: new Date() },
    });
    await this.audit.log({
      tenantId,
      actorId,
      action: 'member_invite_revoked',
      entityType: 'tenant_invitation',
      entityId: invite.id,
      metadata: { email: invite.email, role: invite.role },
    });
    return { success: true };
  }

  private async findUsableInvitation(token: string) {
    if (!/^[0-9a-f]{64}$/.test(token ?? '')) {
      throw new NotFoundException('This invitation link is not valid');
    }
    const invite = await this.prisma.tenantInvitation.findUnique({
      where: { token_hash: hashToken(token) },
      include: { tenant: { select: { id: true, name: true } } },
    });
    if (!invite || invite.revoked_at || invite.accepted_at) {
      throw new NotFoundException('This invitation link is not valid any more');
    }
    if (invite.expires_at.getTime() < Date.now()) {
      throw new GoneException(
        'This invitation has expired. Ask for a new one.',
      );
    }
    return invite;
  }

  /** Public preview for the invite page (the token itself is the secret). */
  async previewInvitation(token: string) {
    const invite = await this.findUsableInvitation(token);
    const inviter = invite.invited_by
      ? await this.prisma.user.findUnique({
          where: { id: invite.invited_by },
          select: { email: true },
        })
      : null;
    const account = await this.prisma.user.findFirst({
      where: { email: { equals: invite.email, mode: 'insensitive' } },
      select: { id: true },
    });
    return {
      workspaceName: invite.tenant.name,
      email: invite.email,
      role: invite.role,
      invitedBy: inviter?.email ?? null,
      expiresAt: invite.expires_at,
      hasAccount: Boolean(account),
    };
  }

  async acceptInvitation(token: string, userId: string) {
    const invite = await this.findUsableInvitation(token);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });
    if (!user) throw new NotFoundException('User not found');
    if (normalizeEmail(user.email) !== invite.email) {
      throw new ForbiddenException(
        `This invitation was sent to ${invite.email}. Sign in with that email to accept it.`,
      );
    }

    const existing = await this.prisma.tenantMember.findUnique({
      where: {
        tenant_id_user_id: { tenant_id: invite.tenant_id, user_id: userId },
      },
    });
    // Mark the invitation used first, conditionally, so two parallel accepts can't both win.
    const claimed = await this.prisma.tenantInvitation.updateMany({
      where: { id: invite.id, accepted_at: null, revoked_at: null },
      data: { accepted_at: new Date(), accepted_by: userId },
    });
    if (claimed.count === 0)
      throw new NotFoundException('This invitation link is not valid any more');

    let role = existing?.role ?? invite.role;
    if (!existing) {
      const created = await this.prisma.tenantMember.create({
        data: {
          tenant_id: invite.tenant_id,
          user_id: userId,
          role: invite.role,
        },
      });
      role = created.role;
      this.sse.updateMembership(userId, invite.tenant_id, true);
      await this.audit.log({
        tenantId: invite.tenant_id,
        actorId: userId,
        action: 'member_joined',
        entityType: 'tenant_member',
        entityId: created.id,
        metadata: {
          email: invite.email,
          role: invite.role,
          invitationId: invite.id,
        },
      });
    }
    const projects = await this.prisma.project.findMany({
      where: { tenant_id: invite.tenant_id },
      select: { id: true },
      orderBy: { created_at: 'asc' },
    });
    return {
      tenantId: invite.tenant_id,
      workspaceName: invite.tenant.name,
      role,
      alreadyMember: Boolean(existing),
      projectIds: projects.map((p) => p.id),
    };
  }
}
