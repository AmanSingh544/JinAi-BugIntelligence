import {
  NotFoundException,
  BadRequestException,
  Body,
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
import { IntegrationRegistry } from './providers/integration.registry';
import { mergeConfig, redactConfigOf } from '../../shared/security/redact-config';

@ApiTags('integrations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, TenantAuthGuard)
@Controller('projects/:projectId/integrations')
export class IntegrationsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: IntegrationRegistry,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@Param('projectId') projectId: string) {
    const integrations = await this.prisma.projectIntegration.findMany({
      where: { project_id: projectId },
      orderBy: { created_at: 'desc' },
    });
    // Credentials (API tokens, passwords) are never returned, to anyone.
    return integrations.map(redactConfigOf);
  }

  @Post()
  async create(
    @Param('projectId') projectId: string,
    @Body() body: { provider_id: string; config: Record<string, unknown>; is_active?: boolean },
    @CurrentUser('sub') userId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    if (!(await this.authz.canCreateIntegration(userId, projectId))) {
      throw new ForbiddenException('You do not have permission to create integrations in this project');
    }
    if (body.provider_id === 'generic_http') {
      validateGenericConfig(body.config);
    }
    const integration = await this.prisma.projectIntegration.create({
      data: {
        project_id: projectId,
        provider_id: body.provider_id,
        config: body.config as object,
        is_active: body.is_active ?? true,
      },
    });
    await this.audit.log({
      tenantId: tenant.tenantId,
      actorId: userId,
      action: 'integration_created',
      entityType: 'integration',
      entityId: integration.id,
      metadata: { projectId, providerId: body.provider_id },
    });
    return redactConfigOf(integration);
  }

  @Post(':id/validate')
  async validate(
    @CurrentUser('sub') userId: string,
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ) {
    // Validation calls the tracker with the stored credentials, so it needs
    // the same role as adding an integration (developer and above).
    if (!(await this.authz.canCreateIntegration(userId, projectId))) {
      throw new ForbiddenException('You do not have permission to test integrations in this project');
    }
    const integration = await this.prisma.projectIntegration.findUnique({ where: { id, project_id: projectId } });
    if (!integration) return { valid: false, error: 'Integration not found' };

    const provider = this.registry.get(integration.provider_id);
    try {
      const valid = await provider.validateCredentials(integration.config as Record<string, unknown> as Record<string, string | number | boolean | null>);
      return { valid };
    } catch (err) {
      return { valid: false, error: (err as Error).message };
    }
  }

  @Patch(':id')
  async update(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: { config?: Record<string, unknown>; is_active?: boolean },
    @CurrentUser('sub') userId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    if (!(await this.authz.canManageProject(userId, projectId))) {
      throw new ForbiddenException('You do not have permission to update integrations in this project');
    }
    // Integration ids are global, so the lookup must also match the URL's project
    const integration = await this.prisma.projectIntegration.findFirst({
      where: { id, project_id: projectId },
    });
    if (!integration) throw new NotFoundException('Integration not found');
    const nextConfig =
      body.config !== undefined ? mergeConfig(integration.config, body.config) : undefined;
    if (nextConfig !== undefined && integration.provider_id === 'generic_http') {
      validateGenericConfig(nextConfig);
    }

    const data: Record<string, unknown> = {};
    if (nextConfig !== undefined) data.config = nextConfig;
    if (body.is_active !== undefined) data.is_active = body.is_active;

    const updated = await this.prisma.projectIntegration.update({
      where: { id, project_id: projectId },
      data,
    });
    await this.audit.log({
      tenantId: tenant.tenantId,
      actorId: userId,
      action: 'integration_updated',
      entityType: 'integration',
      entityId: id,
      metadata: { projectId, changes: Object.keys(data) },
    });
    return redactConfigOf(updated);
  }

  @Delete(':id')
  async remove(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @CurrentUser('sub') userId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    if (!(await this.authz.canManageProject(userId, projectId))) {
      throw new ForbiddenException('You do not have permission to delete integrations in this project');
    }
    const existing = await this.prisma.projectIntegration.findFirst({
      where: { id, project_id: projectId },
    });
    if (!existing) throw new NotFoundException('Integration not found');
    await this.prisma.projectIntegration.delete({ where: { id, project_id: projectId } });
    await this.audit.log({
      tenantId: tenant.tenantId,
      actorId: userId,
      action: 'integration_deleted',
      entityType: 'integration',
      entityId: id,
      metadata: { projectId },
    });
    return { deleted: true };
  }
}

@Controller('integrations')
export class IntegrationProvidersController {
  constructor(private readonly registry: IntegrationRegistry) {}

  @Get('providers')
  list() {
    return this.registry.list();
  }
}

function validateGenericConfig(config: Record<string, unknown>): void {
  const baseUrl = config.baseUrl;
  if (!baseUrl || typeof baseUrl !== 'string') {
    throw new BadRequestException('generic_http: baseUrl is required');
  }

  const auth = config.auth as Record<string, unknown> | undefined;
  if (!auth || !auth.type || typeof auth.type !== 'string') {
    throw new BadRequestException('generic_http: auth.type is required');
  }
  const validAuthTypes = ['none', 'bearer', 'basic', 'api_key', 'cookie'];
  if (!validAuthTypes.includes(auth.type)) {
    throw new BadRequestException(`generic_http: invalid auth.type "${auth.type}"`);
  }

  const endpoints = config.endpoints as Record<string, unknown> | undefined;
  const createTicket = endpoints?.createTicket as Record<string, unknown> | undefined;
  if (!createTicket?.url || typeof createTicket.url !== 'string') {
    throw new BadRequestException('generic_http: endpoints.createTicket.url is required');
  }
  const validMethods = ['POST', 'PUT', 'PATCH'];
  if (!createTicket.method || !validMethods.includes(createTicket.method as string)) {
    throw new BadRequestException('generic_http: endpoints.createTicket.method must be POST, PUT, or PATCH');
  }

  const templates = config.templates as Record<string, unknown> | undefined;
  if (!templates?.body) {
    throw new BadRequestException('generic_http: templates.body is required');
  }

  // Validate body is valid JSON
  try {
    JSON.stringify(templates.body);
  } catch {
    throw new BadRequestException('generic_http: templates.body must be valid JSON');
  }

  const responseMapping = config.responseMapping as Record<string, unknown> | undefined;
  if (!responseMapping?.ticketIdPath || typeof responseMapping.ticketIdPath !== 'string') {
    throw new BadRequestException('generic_http: responseMapping.ticketIdPath is required');
  }
}
