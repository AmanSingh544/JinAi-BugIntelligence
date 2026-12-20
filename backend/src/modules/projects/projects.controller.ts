import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { TenantAuthGuard } from '../auth/tenant-auth.guard';
import { CurrentUser } from '../../shared/decorators/current-user.decorator';
import { CurrentTenant } from '../../shared/tenant/current-tenant.decorator';
import type { TenantContext } from '../../shared/tenant/tenant-context';
import { ProjectsService } from './projects.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { AuthorizationService } from '../auth/authorization.service';
import { TenantRole } from '@prisma/client';

@ApiTags('projects')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, TenantAuthGuard)
@Controller('projects')
export class ProjectsController {
  constructor(
    private readonly projects: ProjectsService,
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
  ) {}

  @Post()
  async create(
    @CurrentUser('sub') userId: string,
    @Body() dto: CreateProjectDto,
  ) {
    const { tenant_id: requestedTenantId, ...fields } = dto;
    let tenantId: string;
    if (requestedTenantId) {
      // 404 rather than 403 for a workspace you aren't in, so ids can't be probed.
      const membership = await this.authz.resolveTenantMembership(
        userId,
        requestedTenantId,
      );
      if (!membership) throw new NotFoundException('Workspace not found');
      tenantId = requestedTenantId;
    } else {
      const manageable = await this.prisma.tenantMember.findFirst({
        where: {
          user_id: userId,
          role: { in: [TenantRole.owner, TenantRole.admin] },
        },
        select: { tenant_id: true },
        orderBy: { created_at: 'asc' },
      });
      if (!manageable) {
        throw new ForbiddenException(
          'Only workspace owners and admins can create projects',
        );
      }
      tenantId = manageable.tenant_id;
    }
    const canManage = await this.authz.canManageTenant(userId, tenantId);
    if (!canManage) {
      throw new ForbiddenException(
        'Only workspace owners and admins can create projects',
      );
    }
    return this.projects.create(tenantId, fields);
  }

  /**
   * Projects in every workspace you belong to. Any member can list them (the
   * dashboard's home page needs it); creating, deleting and rotating keys stay
   * admin-only.
   */
  @Get()
  async findAll(@CurrentUser('sub') userId: string) {
    const memberships = await this.prisma.tenantMember.findMany({
      where: { user_id: userId },
      select: {
        tenant_id: true,
        role: true,
        tenant: { select: { name: true } },
      },
    });
    if (memberships.length === 0) return [];
    const byTenant = new Map(memberships.map((m) => [m.tenant_id, m]));
    const projects = await this.projects.findAllForTenants([
      ...byTenant.keys(),
    ]);
    return projects.map(({ tenant_id, ...p }) => ({
      ...p,
      tenant_id,
      tenant_name: byTenant.get(tenant_id)?.tenant.name ?? null,
      role: byTenant.get(tenant_id)?.role ?? null,
    }));
  }

  @Get(':id')
  async findOne(
    @Param('id') id: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    return this.projects.findOne(tenant.tenantId, id);
  }

  @Delete(':id')
  async remove(
    @CurrentUser('sub') userId: string,
    @Param('id') id: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    const canManage = await this.authz.canManageProject(userId, id);
    if (!canManage) {
      throw new ForbiddenException(
        'You do not have permission to delete this project',
      );
    }
    return this.projects.remove(tenant.tenantId, id);
  }

  @Post(':id/rotate-key')
  async rotateKey(
    @CurrentUser('sub') userId: string,
    @Param('id') id: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    const canManage = await this.authz.canManageProject(userId, id);
    if (!canManage) {
      throw new ForbiddenException(
        'You do not have permission to rotate the API key for this project',
      );
    }
    return this.projects.rotateApiKey(tenant.tenantId, id);
  }
}
