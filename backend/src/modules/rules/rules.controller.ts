import {
  BadRequestException,
  Body,
  NotFoundException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { TenantAuthGuard } from '../auth/tenant-auth.guard';
import { CurrentUser } from '../../shared/decorators/current-user.decorator';
import { CurrentTenant } from '../../shared/tenant/current-tenant.decorator';
import type { TenantContext } from '../../shared/tenant/tenant-context';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../auth/authorization.service';
import { RULE_ACTIONS, validateRuleConditions } from './rule-evaluator';

@ApiTags('rules')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, TenantAuthGuard)
@Controller('projects/:projectId/rules')
export class RulesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@Param('projectId') projectId: string) {
    return this.prisma.rule.findMany({
      where: { project_id: projectId },
      orderBy: { created_at: 'desc' },
    });
  }

  @Post()
  async create(
    @Param('projectId') projectId: string,
    @Body() body: { name: string; conditions: unknown; action: string; is_active?: boolean },
    @CurrentUser('sub') userId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    if (!(await this.authz.canManageProject(userId, projectId))) {
      throw new ForbiddenException('You do not have permission to create rules in this project');
    }
    if (typeof body.name !== 'string' || body.name.trim() === '') {
      throw new BadRequestException('name is required');
    }
    this.assertValidRule(body.conditions, body.action);
    const rule = await this.prisma.rule.create({
      data: {
        project_id: projectId,
        name: body.name,
        conditions: body.conditions as object,
        action: body.action,
        is_active: body.is_active ?? true,
      },
    });
    await this.audit.log({
      tenantId: tenant.tenantId,
      actorId: userId,
      action: 'rule_created',
      entityType: 'rule',
      entityId: rule.id,
      metadata: { projectId, name: body.name, action: body.action },
    });
    return rule;
  }

  /** Rule ids are global, so every lookup must also match the project in the URL. */
  private async findRuleOrThrow(projectId: string, id: string) {
    const rule = await this.prisma.rule.findFirst({ where: { id, project_id: projectId } });
    if (!rule) throw new NotFoundException('Rule not found');
    return rule;
  }

  private assertValidRule(conditions: unknown, action: unknown, partial = false) {
    if (!partial || conditions !== undefined) {
      const reason = validateRuleConditions(conditions);
      if (reason) throw new BadRequestException(reason);
    }
    if (!partial || action !== undefined) {
      if (typeof action !== 'string' || !(RULE_ACTIONS as readonly string[]).includes(action)) {
        throw new BadRequestException(`action must be one of ${RULE_ACTIONS.join(', ')}`);
      }
    }
  }

  @Get(':id')
  async findOne(@Param('projectId') projectId: string, @Param('id') id: string) {
    return this.prisma.rule.findUnique({ where: { id, project_id: projectId } });
  }

  @Patch(':id')
  async update(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: { name?: string; conditions?: unknown; action?: string; is_active?: boolean },
    @CurrentUser('sub') userId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    if (!(await this.authz.canManageProject(userId, projectId))) {
      throw new ForbiddenException('You do not have permission to update rules in this project');
    }
    if (body.conditions !== undefined || body.action !== undefined) {
      this.assertValidRule(body.conditions, body.action, true);
    }
    const data: Record<string, unknown> = {};
    if (body.name !== undefined) data.name = body.name;
    if (body.conditions !== undefined) data.conditions = body.conditions as object;
    if (body.action !== undefined) data.action = body.action;
    if (body.is_active !== undefined) data.is_active = body.is_active;

    await this.findRuleOrThrow(projectId, id);
    const updated = await this.prisma.rule.update({ where: { id, project_id: projectId }, data });
    await this.audit.log({
      tenantId: tenant.tenantId,
      actorId: userId,
      action: 'rule_updated',
      entityType: 'rule',
      entityId: id,
      metadata: { projectId, changes: Object.keys(data) },
    });
    return updated;
  }

  @Delete(':id')
  async remove(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @CurrentUser('sub') userId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    if (!(await this.authz.canManageProject(userId, projectId))) {
      throw new ForbiddenException('You do not have permission to delete rules in this project');
    }
    await this.findRuleOrThrow(projectId, id);
    await this.prisma.rule.delete({ where: { id, project_id: projectId } });
    await this.audit.log({
      tenantId: tenant.tenantId,
      actorId: userId,
      action: 'rule_deleted',
      entityType: 'rule',
      entityId: id,
      metadata: { projectId },
    });
    return { deleted: true };
  }

  @Post(':id/toggle')
  async toggle(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @CurrentUser('sub') userId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    if (!(await this.authz.canManageProject(userId, projectId))) {
      throw new ForbiddenException('You do not have permission to toggle rules in this project');
    }
    const rule = await this.findRuleOrThrow(projectId, id);
    const toggled = await this.prisma.rule.update({
      where: { id, project_id: projectId },
      data: { is_active: !rule.is_active },
    });
    await this.audit.log({
      tenantId: tenant.tenantId,
      actorId: userId,
      action: toggled.is_active ? 'rule_activated' : 'rule_paused',
      entityType: 'rule',
      entityId: id,
      metadata: { projectId },
    });
    return toggled;
  }
}
