import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../shared/prisma/prisma.service';

export interface PlatformAdmin {
  id: string;
  email: string;
  since: Date | null;
}

export interface PlatformActor {
  id: string;
  email: string;
}

/**
 * Platform administrators run the jinAi deployment itself. They can use
 * cross-tenant endpoints and grant or revoke platform admin for other users.
 *
 * Admin status is stored on the user (User.is_platform_admin). The env var
 * PLATFORM_ADMIN_EMAILS is only a bootstrap for initial setup: a verified
 * user whose email is listed is promoted at startup or on their next request,
 * but only while no admin exists or every admin came from this bootstrap and
 * nobody has granted or revoked admin through the API. After the first API
 * grant or revoke the list is ignored, so a revoked admin cannot regain
 * access through it, and admins are managed through the API instead.
 */
@Injectable()
export class PlatformAdminService implements OnApplicationBootstrap {
  private readonly logger = new Logger(PlatformAdminService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.bootstrapFromEnv();
    } catch (err) {
      // Never block startup on this; the lazy path in isPlatformAdmin retries.
      this.logger.warn(
        `Platform admin bootstrap skipped: ${(err as Error).message}`,
      );
    }
  }

  /** True only for a verified user who holds (or is bootstrapped into) platform admin. */
  async isPlatformAdmin(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        email_verified: true,
        is_platform_admin: true,
      },
    });
    if (!user || !user.email_verified) return false;
    if (user.is_platform_admin) return true;
    if (!this.bootstrapEmails().includes(user.email.toLowerCase()))
      return false;
    return this.promoteIfNoAdmins(user);
  }

  async listAdmins(): Promise<PlatformAdmin[]> {
    const users = await this.prisma.user.findMany({
      where: { is_platform_admin: true },
      select: { id: true, email: true, platform_admin_since: true },
      orderBy: { platform_admin_since: 'asc' },
    });
    return users.map((u) => ({
      id: u.id,
      email: u.email,
      since: u.platform_admin_since,
    }));
  }

  async grant(email: string, actor: PlatformActor): Promise<PlatformAdmin> {
    const target = await this.prisma.user.findFirst({
      where: { email: { equals: email.trim(), mode: 'insensitive' } },
      select: {
        id: true,
        email: true,
        email_verified: true,
        is_platform_admin: true,
        platform_admin_since: true,
      },
    });
    if (!target) {
      throw new NotFoundException(
        'No account uses this email. Ask them to sign up first, then try again.',
      );
    }
    if (!target.email_verified) {
      throw new BadRequestException(
        'This account has not verified its email yet. Ask them to verify it, then try again.',
      );
    }
    if (target.is_platform_admin) {
      return {
        id: target.id,
        email: target.email,
        since: target.platform_admin_since,
      };
    }

    const since = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: target.id },
        data: { is_platform_admin: true, platform_admin_since: since },
      }),
      this.prisma.platformAuditLog.create({
        data: {
          actor_id: actor.id,
          actor_email: actor.email,
          action: 'platform_admin.granted',
          target_user_id: target.id,
          target_email: target.email,
        },
      }),
    ]);
    this.logger.log(
      `Platform admin granted to ${target.email} by ${actor.email}`,
    );
    return { id: target.id, email: target.email, since };
  }

  async revoke(targetUserId: string, actor: PlatformActor): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // Lock every admin row so two concurrent revokes cannot both pass the
      // last-admin check and leave the platform with no admin.
      const admins = await tx.$queryRaw<{ id: string; email: string }[]>`
        SELECT id, email FROM "User" WHERE is_platform_admin = true FOR UPDATE
      `;
      const target = admins.find((a) => a.id === targetUserId);
      if (!target) {
        throw new NotFoundException('This user is not a platform admin.');
      }
      if (admins.length <= 1) {
        throw new ConflictException(
          'You cannot remove the last platform admin. Add another admin first.',
        );
      }
      await tx.user.update({
        where: { id: targetUserId },
        data: { is_platform_admin: false, platform_admin_since: null },
      });
      await tx.platformAuditLog.create({
        data: {
          actor_id: actor.id,
          actor_email: actor.email,
          action: 'platform_admin.revoked',
          target_user_id: target.id,
          target_email: target.email,
        },
      });
      this.logger.log(
        `Platform admin revoked from ${target.email} by ${actor.email}`,
      );
    });
  }

  async auditLog(limit = 50) {
    return this.prisma.platformAuditLog.findMany({
      orderBy: { created_at: 'desc' },
      take: Math.min(Math.max(limit, 1), 200),
    });
  }

  private bootstrapEmails(): string[] {
    return (this.config.get<string>('PLATFORM_ADMIN_EMAILS') ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
  }

  /** Startup pass: promote verified listed users, but only if no admin exists yet. */
  private async bootstrapFromEnv(): Promise<void> {
    const emails = this.bootstrapEmails();
    if (emails.length === 0) return;
    const candidates = await this.prisma.user.findMany({
      where: {
        email_verified: true,
        OR: emails.map((e) => ({
          email: { equals: e, mode: 'insensitive' as const },
        })),
      },
      select: { id: true, email: true },
    });
    for (const user of candidates) {
      await this.promoteIfNoAdmins(user);
    }
  }

  private async promoteIfNoAdmins(user: {
    id: string;
    email: string;
  }): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // Serialise bootstraps on a transaction-scoped advisory lock.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('platform_admin_bootstrap'))`;
      const existing = await tx.user.findMany({
        where: { is_platform_admin: true },
        select: { id: true },
      });
      if (existing.some((u) => u.id === user.id)) return true;
      // Several listed emails may bootstrap together; once someone outside
      // this bootstrap pass exists, the env list no longer applies.
      if (
        existing.length > 0 &&
        !(await this.allBootstrapped(
          tx,
          existing.map((u) => u.id),
        ))
      ) {
        return false;
      }
      await tx.user.update({
        where: { id: user.id },
        data: { is_platform_admin: true, platform_admin_since: new Date() },
      });
      await tx.platformAuditLog.create({
        data: {
          actor_id: null,
          actor_email: null,
          action: 'platform_admin.bootstrapped',
          target_user_id: user.id,
          target_email: user.email,
        },
      });
      this.logger.warn(
        `Platform admin bootstrapped from PLATFORM_ADMIN_EMAILS: ${user.email}`,
      );
      return true;
    });
  }

  private async allBootstrapped(
    tx: Prisma.TransactionClient,
    adminIds: string[],
  ): Promise<boolean> {
    // Every current admin got there via bootstrap and nobody has been granted
    // or revoked through the API yet: still the initial setup window.
    const manual = await tx.platformAuditLog.count({
      where: {
        action: { in: ['platform_admin.granted', 'platform_admin.revoked'] },
      },
    });
    if (manual > 0) return false;
    const bootstrapped = await tx.platformAuditLog.count({
      where: {
        action: 'platform_admin.bootstrapped',
        target_user_id: { in: adminIds },
      },
    });
    return bootstrapped === adminIds.length;
  }
}
