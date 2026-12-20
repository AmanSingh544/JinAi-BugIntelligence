import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Logger,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { existsSync } from 'fs';
import { basename, resolve } from 'path';
import { PaginatedResult } from '../../shared/dto/pagination.dto';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import type { Prisma } from '@prisma/client';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { TenantAuthGuard } from '../auth/tenant-auth.guard';
import { AuthorizationService } from '../auth/authorization.service';
import { CurrentUser } from '../../shared/decorators/current-user.decorator';
import { CurrentTenant } from '../../shared/tenant/current-tenant.decorator';
import type { TenantContext } from '../../shared/tenant/tenant-context';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { EventsSseService } from '../events/events-sse.service';
import { SearchBugsDto } from './dto/search-bugs.dto';
import { ArchiveOldBugsDto } from './dto/archive-old-bugs.dto';
import { bugVisibilityWhere } from '../../shared/helpers/bug-visibility.helper';
import { ArchiveQueue } from './archive.queue';
import { FixGenerationQueue } from '../autofix/fix-generation.queue';
import { GitHubAppService } from '../autofix/github-app.service';
import { DispatchQueue } from '../integrations/dispatch.queue';

interface SimilarBug {
  id: string;
  summary: string | null;
  severity: string | null;
  status: string;
  createdAt: Date;
  distance: number;
}

interface ClusterMember {
  id: string;
  summary: string | null;
  severity: string | null;
  status: string;
  createdAt: Date;
  errorMessage: string;
}

const SETTABLE_STATUSES = ['open', 'dispatched', 'resolved', 'ignored'];

class UpdateStatusDto {
  @IsIn(SETTABLE_STATUSES)
  status!: string;
}

class BulkStatusDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  bugIds!: string[];

  @IsIn(SETTABLE_STATUSES)
  status!: string;
}

class AssignBugDto {
  @IsString()
  userId!: string;
}

class UpdateBugDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  summary?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  rootCause?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  fixSuggestion?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(1000, { each: true })
  stepsToReproduce?: string[];
}

const SCREENSHOT_DIR = resolve(process.cwd(), 'uploads', 'screenshots');

/** Default cosine-distance cutoff for "Similar bugs". */
const SIMILAR_BUGS_MAX_DISTANCE = 0.3;

@ApiTags('bugs')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, TenantAuthGuard)
@Controller('projects/:projectId/bugs')
export class BugsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
    private readonly sse: EventsSseService,
    private readonly archiveQueue: ArchiveQueue,
    private readonly fixQueue: FixGenerationQueue,
    private readonly githubApp: GitHubAppService,
    private readonly dispatchQueue: DispatchQueue,
  ) {}

  @Get()
  async findAll(
    @Param('projectId') projectId: string,
    @CurrentUser('sub') userId: string,
    @CurrentTenant() tenant: TenantContext,
    @Query() query: SearchBugsDto,
  ): Promise<PaginatedResult<unknown>> {
    const where: any = {
      project_id: projectId,
      ...bugVisibilityWhere(query.includeArchived === 'true'),
    };

    if (query.search && query.search.trim().length > 0) {
      const term = query.search.trim();
      where.OR = [
        { summary: { contains: term, mode: 'insensitive' } },
        { error: { message: { contains: term, mode: 'insensitive' } } },
      ];
    }

    if (query.severities && query.severities.length > 0) {
      where.severity = { in: query.severities };
    }

    if (query.statuses && query.statuses.length > 0) {
      where.status = { in: query.statuses };
    }

    if (query.dateFrom || query.dateTo) {
      where.created_at = {};
      if (query.dateFrom) where.created_at.gte = new Date(query.dateFrom);
      if (query.dateTo) where.created_at.lte = new Date(query.dateTo);
    }

    if (query.assignedTo) {
      if (query.assignedTo === 'unassigned') {
        where.assigned_to = null;
      } else if (query.assignedTo === 'me') {
        where.assigned_to = userId;
      } else {
        where.assigned_to = query.assignedTo;
      }
    }

    if (query.hasRegression === 'true') {
      where.regression_detected_at = { not: null };
    }

    const orderBy: any = {};
    orderBy[query.sortBy ?? 'created_at'] = query.sortOrder ?? 'desc';

    const skip = ((query.page ?? 1) - 1) * (query.limit ?? 20);
    const [items, total] = await Promise.all([
      this.prisma.bug.findMany({
        where,
        orderBy,
        skip,
        take: query.limit,
        include: {
          assignee: { select: { id: true, email: true } },
          regression_release: { select: { id: true, version: true } },
        },
      }),
      this.prisma.bug.count({ where }),
    ]);
    return { items, total };
  }

  /**
   * Streams a bug's error screenshot. Screenshots can contain whatever was on
   * the user's screen, so they are only served to members of the bug's project.
   */
  @Get(':bugId/screenshot')
  async getScreenshot(
    @Param('projectId') projectId: string,
    @Param('bugId') bugId: string,
    @Res() res: Response,
  ) {
    const bug = await this.prisma.bug.findFirst({
      where: { id: bugId, project_id: projectId },
      select: { screenshot_url: true },
    });
    if (!bug?.screenshot_url) throw new NotFoundException('Screenshot not found');

    // Only the file name is trusted; it is resolved inside the screenshot directory.
    const filePath = resolve(SCREENSHOT_DIR, basename(bug.screenshot_url));
    if (!filePath.startsWith(SCREENSHOT_DIR) || !existsSync(filePath)) {
      throw new NotFoundException('Screenshot not found');
    }

    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.sendFile(filePath);
  }

  @Get(':bugId')
  async findOne(
    @Param('projectId') projectId: string,
    @Param('bugId') bugId: string,
    @Query('includeArchived') includeArchived?: string,
  ) {
    const bug = await this.prisma.bug.findFirstOrThrow({
      where: {
        id: bugId,
        project_id: projectId,
        ...bugVisibilityWhere(includeArchived === 'true'),
      },
      include: {
        assignee: { select: { id: true, email: true } },
        regression_release: { select: { id: true, version: true } },
        error: {
          include: {
            release: { select: { id: true, version: true } },
            cluster: { select: { id: true, occurrence_count: true } },
          },
        },
        deliveries: {
          where: { status: 'success' },
          select: { id: true },
          take: 1,
        },
      },
    });

    const { deliveries, ...rest } = bug;
    return {
      ...rest,
      // Same rule as PATCH: once sent to a tracker, the text can't be edited.
      textLocked: bug.status === 'dispatched' || deliveries.length > 0,
      regressionDetectedAt: bug.regression_detected_at,
      assignee: bug.assignee
        ? { id: bug.assignee.id, email: bug.assignee.email }
        : undefined,
      regressionRelease: bug.regression_release
        ? {
            id: bug.regression_release.id,
            version: bug.regression_release.version,
          }
        : undefined,
      release: bug.error.release
        ? { id: bug.error.release.id, version: bug.error.release.version }
        : undefined,
      cluster: bug.error.cluster
        ? {
            id: bug.error.cluster.id,
            occurrenceCount: bug.error.cluster.occurrence_count,
          }
        : undefined,
    };
  }

  @Patch(':bugId')
  async updateBug(
    @Param('projectId') projectId: string,
    @Param('bugId') bugId: string,
    @Body() dto: UpdateBugDto,
    @CurrentUser('sub') userId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    const canEdit = await this.authz.canResolveBug(userId, bugId);
    if (!canEdit) {
      throw new ForbiddenException('You do not have permission to edit this bug');
    }

    const existing = await this.prisma.bug.findFirst({
      where: { id: bugId, project_id: projectId },
      select: {
        status: true,
        deliveries: { where: { status: 'success' }, select: { id: true }, take: 1 },
      },
    });
    if (!existing) throw new NotFoundException('Bug not found');

    // Once dispatched, the text is locked — the external ticket already carries it
    // and edits here would silently diverge from what was filed.
    if (existing.status === 'dispatched' || existing.deliveries.length > 0) {
      throw new ConflictException(
        'This bug has already been dispatched to an integration — its text can no longer be edited',
      );
    }

    const data: Prisma.BugUncheckedUpdateInput = {};
    if (dto.summary !== undefined) data.summary = dto.summary;
    if (dto.rootCause !== undefined) data.root_cause = dto.rootCause;
    if (dto.fixSuggestion !== undefined) data.fix_suggestion = dto.fixSuggestion;
    if (dto.stepsToReproduce !== undefined) data.steps_to_reproduce = dto.stepsToReproduce;

    if (Object.keys(data).length === 0) {
      throw new BadRequestException('No editable fields provided');
    }

    const bug = await this.prisma.bug.update({
      where: { id: bugId },
      data,
    });

    await this.audit.log({
      tenantId: tenant.tenantId,
      actorId: userId,
      action: 'bug_updated',
      entityType: 'bug',
      entityId: bugId,
      metadata: { projectId, fields: Object.keys(data) },
    });

    return bug;
  }

  @Patch(':bugId/status')
  async updateStatus(
    @Param('projectId') projectId: string,
    @Param('bugId') bugId: string,
    @Body() dto: UpdateStatusDto,
    @CurrentUser('sub') userId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    const canResolve = await this.authz.canResolveBug(userId, bugId);
    if (!canResolve) {
      throw new ForbiddenException(
        "You do not have permission to change this bug's status",
      );
    }
    const bug = await this.prisma.bug.update({
      where: { id: bugId, project_id: projectId },
      data: { status: dto.status },
    });
    await this.audit.log({
      tenantId: tenant.tenantId,
      actorId: userId,
      action: `bug_status_${dto.status}`,
      entityType: 'bug',
      entityId: bugId,
      metadata: { projectId, previousStatus: bug.status },
    });
    this.sse.broadcast(
      {
        event: 'bug:status_changed',
        data: { bugId, projectId, status: dto.status },
      },
      { tenantId: tenant.tenantId },
    );

    // Close any open autofix PR when bug is manually resolved or archived
    if (dto.status === 'resolved' || dto.status === 'archived') {
      void this.closeOpenAutofixPr(bugId);
    }

    return bug;
  }

  private readonly logger = new Logger(BugsController.name);

  private async closeOpenAutofixPr(bugId: string): Promise<void> {
    try {
      const attempt = await this.prisma.bugFixAttempt.findFirst({
        where: { bug_id: bugId, status: 'pr_open' },
        include: { repository: true },
      });
      if (!attempt || !attempt.pr_number) return;

      const { installation_id, github_owner, github_repo } = attempt.repository;
      const res = await this.githubApp.apiRequest(
        installation_id,
        `/repos/${github_owner}/${github_repo}/pulls/${attempt.pr_number}`,
        { method: 'PATCH', body: JSON.stringify({ state: 'closed' }) },
      );
      if (!res.ok) {
        this.logger.warn(
          `Could not close PR #${attempt.pr_number} for bug=${bugId} [${res.status}]`,
        );
      } else {
        this.logger.log(
          `Closed PR #${attempt.pr_number} for bug=${bugId} (bug resolved manually)`,
        );
      }

      await this.prisma.bugFixAttempt.update({
        where: { id: attempt.id },
        data: {
          status: 'cancelled',
          failure_reason: 'Bug resolved manually before PR was merged',
        },
      });
    } catch (err) {
      // Never let PR close failure affect the bug status update
      this.logger.warn(
        `closeOpenAutofixPr failed for bug=${bugId}: ${(err as Error).message}`,
      );
    }
  }

  @Post(':bugId/dispatch')
  async manualDispatch(
    @Param('projectId') projectId: string,
    @Param('bugId') bugId: string,
    @CurrentUser('sub') userId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    const bug = await this.prisma.bug.findUnique({
      where: { id: bugId, project_id: projectId },
    });
    if (!bug) throw new NotFoundException('Bug not found');
    // Same bar as changing a bug's status: viewers can't send bugs to trackers.
    if (!(await this.authz.canResolveBug(userId, bugId))) {
      throw new ForbiddenException('You do not have permission to dispatch this bug');
    }

    const integrations = await this.prisma.projectIntegration.findMany({
      where: { project_id: projectId, is_active: true },
    });
    if (integrations.length === 0)
      throw new BadRequestException(
        'No active integrations configured for this project',
      );

    for (const integration of integrations) {
      await this.dispatchQueue.add({
        bugId,
        integrationId: integration.id,
        attempt: 1,
      });
    }

    await this.audit.log({
      tenantId: tenant.tenantId,
      actorId: userId,
      action: 'bug_manual_dispatch',
      entityType: 'bug',
      entityId: bugId,
      metadata: { projectId, integrationCount: integrations.length },
    });

    return { queued: integrations.length };
  }

  @Patch(':bugId/assign')
  async assignBug(
    @Param('projectId') projectId: string,
    @Param('bugId') bugId: string,
    @Body() dto: AssignBugDto,
    @CurrentUser('sub') userId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    const canAssign = await this.authz.canAssignBug(userId, bugId);
    if (!canAssign) {
      throw new ForbiddenException(
        'You do not have permission to assign this bug',
      );
    }
    const bug = await this.prisma.bug.update({
      where: { id: bugId, project_id: projectId },
      data: { assigned_to: dto.userId },
      include: { assignee: { select: { id: true, email: true } } },
    });

    await this.audit.log({
      tenantId: tenant.tenantId,
      actorId: userId,
      action: 'bug_assigned',
      entityType: 'bug',
      entityId: bugId,
      metadata: { projectId, assignedTo: dto.userId },
    });
    this.sse.broadcast(
      {
        event: 'bug:assigned',
        data: { bugId, projectId, assignedTo: dto.userId },
      },
      { tenantId: tenant.tenantId },
    );

    // Notify the assignee
    await this.prisma.userNotification.create({
      data: {
        user_id: dto.userId,
        project_id: projectId,
        bug_id: bugId,
        type: 'bug_assigned',
        title: `Assigned: ${bug.summary ?? 'Bug'}`,
        body: `You have been assigned to a bug in project ${projectId}.`,
        severity: bug.severity ?? 'medium',
      },
    });

    return {
      ...bug,
      assignee: bug.assignee
        ? { id: bug.assignee.id, email: bug.assignee.email }
        : undefined,
    };
  }

  /**
   * Find semantically similar bugs using vector similarity search.
   * Uses the error's embedding vector to find other errors with close vectors,
   * then returns their associated bugs with a similarity distance score.
   */
  @Get(':bugId/similar')
  async findSimilar(
    @Param('projectId') projectId: string,
    @Param('bugId') bugId: string,
    @Query('limit') limit?: string,
    @Query('maxDistance') maxDistance?: string,
  ): Promise<{ similar: SimilarBug[] }> {
    const bug = await this.prisma.bug.findFirst({
      where: { id: bugId, project_id: projectId, ...bugVisibilityWhere(false) },
      include: { error: true },
    });

    if (!bug) {
      return { similar: [] };
    }

    const take = Math.min(parseInt(limit ?? '10', 10) || 10, 50);
    // Cosine distance cutoff: without it every bug in the project is listed,
    // however unrelated. 0 = identical, 1 = unrelated.
    const parsedMax = parseFloat(maxDistance ?? '');
    const maxDist =
      Number.isFinite(parsedMax) && parsedMax > 0 && parsedMax <= 2
        ? parsedMax
        : SIMILAR_BUGS_MAX_DISTANCE;

    // Compare against the source error's vector inside Postgres. Reading the
    // vector into JS first returns it as a string ("[0.1,...]"), and
    // re-serialising that string double-quotes it into an invalid vector literal.
    const similar = await this.prisma.$queryRaw<SimilarBug[]>`
      WITH source AS (
        SELECT vector FROM "Error" WHERE id = ${bug.error.id}::uuid AND vector IS NOT NULL
      )
      SELECT
        b.id,
        b.summary,
        b.severity,
        b.status,
        b.created_at AS "createdAt",
        (e.vector <=> source.vector) AS distance
      FROM source, "Error" e
      JOIN "Bug" b ON b.error_id = e.id
      WHERE e.project_id = ${projectId}::uuid
        AND e.id != ${bug.error.id}::uuid
        AND e.vector IS NOT NULL
        AND b.archived_at IS NULL
        AND (e.vector <=> source.vector) <= ${maxDist}
      ORDER BY e.vector <=> source.vector
      LIMIT ${take}
    `;

    return { similar };
  }

  @Post('bulk-status')
  async bulkUpdateStatus(
    @Param('projectId') projectId: string,
    @Body() dto: BulkStatusDto,
    @CurrentUser('sub') userId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    const bugIds = [...new Set(dto.bugIds)];
    const found = await this.prisma.bug.findMany({
      where: { id: { in: bugIds }, project_id: projectId, archived_at: null },
      select: { id: true },
    });
    if (found.length !== bugIds.length) {
      throw new NotFoundException('Some bugs were not found in this project');
    }
    // Same permission as the single-bug status change (developer and above).
    if (!(await this.authz.canResolveBug(userId, bugIds[0]))) {
      throw new ForbiddenException("You do not have permission to change these bugs' status");
    }
    dto = { ...dto, bugIds };
    const results = await this.prisma.$transaction(
      dto.bugIds.map((bugId) =>
        this.prisma.bug.update({
          where: { id: bugId, project_id: projectId, archived_at: null },
          data: { status: dto.status },
        }),
      ),
    );
    for (const bugId of dto.bugIds) {
      await this.audit.log({
        tenantId: tenant.tenantId,
        actorId: userId,
        action: `bug_status_${dto.status}`,
        entityType: 'bug',
        entityId: bugId,
        metadata: { projectId, bulk: true },
      });
      this.sse.broadcast(
        {
          event: 'bug:status_changed',
          data: { bugId, projectId, status: dto.status },
        },
        { tenantId: tenant.tenantId },
      );
      if (dto.status === 'resolved') void this.closeOpenAutofixPr(bugId);
    }
    return { updated: results.length };
  }

  /**
   * Return all bugs that belong to the same cluster as this bug.
   */
  @Get(':bugId/cluster-members')
  async findClusterMembers(
    @Param('projectId') projectId: string,
    @Param('bugId') bugId: string,
  ): Promise<{ members: ClusterMember[] }> {
    const bug = await this.prisma.bug.findFirst({
      where: { id: bugId, project_id: projectId },
      include: { error: { select: { cluster_id: true } } },
    });

    if (!bug?.error.cluster_id) {
      return { members: [] };
    }

    const members = await this.prisma.bug.findMany({
      where: {
        project_id: projectId,
        error: { cluster_id: bug.error.cluster_id },
        id: { not: bugId },
        ...bugVisibilityWhere(false),
      },
      select: {
        id: true,
        summary: true,
        severity: true,
        status: true,
        created_at: true,
        error: { select: { message: true } },
      },
      orderBy: { created_at: 'desc' },
      take: 100,
    });

    return {
      members: members.map((m) => ({
        id: m.id,
        summary: m.summary,
        severity: m.severity,
        status: m.status,
        createdAt: m.created_at,
        errorMessage: m.error.message,
      })),
    };
  }

  @Post('archive-old')
  async archiveOld(
    @Param('projectId') projectId: string,
    @Body() dto: ArchiveOldBugsDto,
    @CurrentUser('sub') userId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    if (!(await this.authz.canManageProject(userId, projectId))) {
      throw new ForbiddenException(
        'You do not have permission to archive bugs in this project',
      );
    }
    const job = await this.archiveQueue.add({
      projectId,
      daysOld: dto.daysOld,
      triggeredBy: userId,
    });
    await this.audit.log({
      tenantId: tenant.tenantId,
      actorId: userId,
      action: 'archive_old_bugs_requested',
      entityType: 'project',
      entityId: projectId,
      metadata: { daysOld: dto.daysOld, jobId: job.id },
    });
    return { jobId: job.id, message: 'Archival job queued' };
  }

  @Post(':bugId/unarchive')
  async unarchive(
    @Param('projectId') projectId: string,
    @Param('bugId') bugId: string,
    @CurrentUser('sub') userId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    if (!(await this.authz.canManageProject(userId, projectId))) {
      throw new ForbiddenException(
        'You do not have permission to unarchive bugs in this project',
      );
    }
    const bug = await this.prisma.bug.update({
      where: { id: bugId, project_id: projectId },
      data: { archived_at: null },
    });
    await this.audit.log({
      tenantId: tenant.tenantId,
      actorId: userId,
      action: 'bug_unarchived',
      entityType: 'bug',
      entityId: bugId,
      metadata: { projectId },
    });
    this.sse.broadcast(
      { event: 'bug:unarchived', data: { bugId, projectId } },
      { tenantId: tenant.tenantId },
    );
    return bug;
  }

  // ── Fix Attempts ────────────────────────────────────────────────────────────

  @Get(':bugId/fix-attempts')
  async getFixAttempts(
    @Param('projectId') projectId: string,
    @Param('bugId') bugId: string,
  ) {
    const bug = await this.prisma.bug.findFirst({
      where: { id: bugId, project_id: projectId },
      select: { id: true },
    });
    if (!bug) throw new NotFoundException('Bug not found');

    const attempts = await this.prisma.bugFixAttempt.findMany({
      where: { bug_id: bugId },
      orderBy: { attempt_number: 'asc' },
    });
    return { attempts };
  }

  @Post(':bugId/fix-attempts')
  async triggerFixAttempt(
    @Param('projectId') projectId: string,
    @Param('bugId') bugId: string,
    @Body() body: { requireApproval?: boolean },
    @CurrentUser('sub') userId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    if (!(await this.authz.canManageProject(userId, projectId))) {
      throw new ForbiddenException(
        'You do not have permission to trigger fix attempts',
      );
    }

    const bug = await this.prisma.bug.findFirst({
      where: { id: bugId, project_id: projectId },
      include: { error: { select: { id: true } } },
    });
    if (!bug) throw new NotFoundException('Bug not found');
    if (bug.status === 'resolved' || bug.status === 'ignored') {
      throw new BadRequestException(`Cannot fix a ${bug.status} bug`);
    }

    const repo = await this.prisma.projectRepository.findUnique({
      where: { project_id: projectId },
    });
    if (!repo)
      throw new BadRequestException('No repository connected to this project');

    const active = await this.prisma.bugFixAttempt.count({
      where: { bug_id: bugId, status: { notIn: ['failed', 'cancelled'] } },
    });
    if (active > 0)
      throw new BadRequestException('A fix attempt is already in progress');

    await this.fixQueue.add({
      bugId,
      projectId,
      errorId: bug.error.id,
      requireApproval: body.requireApproval ?? true,
    });

    await this.prisma.bug.update({
      where: { id: bugId },
      data: { fix_status: 'fix_pending' },
    });

    await this.audit.log({
      tenantId: tenant.tenantId,
      actorId: userId,
      action: 'fix_attempt_triggered',
      entityType: 'bug',
      entityId: bugId,
      metadata: {
        projectId,
        manual: true,
        requireApproval: body.requireApproval ?? true,
      },
    });

    return { message: 'Fix generation queued', bugId };
  }

  @Patch(':bugId/fix-attempts/:attemptId/cancel')
  async cancelFixAttempt(
    @Param('projectId') projectId: string,
    @Param('bugId') bugId: string,
    @Param('attemptId') attemptId: string,
    @CurrentUser('sub') userId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    if (!(await this.authz.canManageProject(userId, projectId))) {
      throw new ForbiddenException(
        'You do not have permission to cancel fix attempts',
      );
    }

    const attempt = await this.prisma.bugFixAttempt.findFirst({
      where: { id: attemptId, bug_id: bugId },
    });
    if (!attempt) throw new NotFoundException('Fix attempt not found');
    if (['failed', 'cancelled', 'merged'].includes(attempt.status)) {
      throw new BadRequestException(
        `Cannot cancel attempt in status: ${attempt.status}`,
      );
    }

    const updated = await this.prisma.bugFixAttempt.update({
      where: { id: attemptId },
      data: { status: 'cancelled' },
    });

    await this.audit.log({
      tenantId: tenant.tenantId,
      actorId: userId,
      action: 'fix_attempt_cancelled',
      entityType: 'bug',
      entityId: bugId,
      metadata: { projectId, attemptId },
    });

    return updated;
  }
}
