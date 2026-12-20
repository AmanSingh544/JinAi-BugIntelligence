import {
  Body, Controller, Delete, ForbiddenException, Get, Param, Patch, Post, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { TenantAuthGuard } from '../auth/tenant-auth.guard';
import { AuthorizationService } from '../auth/authorization.service';
import { CurrentUser } from '../../shared/decorators/current-user.decorator';
import { ProjectRepositoriesService } from './project-repositories.service';
import { ConnectRepositoryDto } from './dto/connect-repository.dto';
import { UpdateRepositoryDto } from './dto/update-repository.dto';

@ApiTags('project-repositories')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, TenantAuthGuard)
@Controller('projects/:projectId/repository')
export class ProjectRepositoriesController {
  constructor(
    private readonly service: ProjectRepositoriesService,
    private readonly authz: AuthorizationService,
  ) {}

  /** Linking a repository controls where Autofix pushes code: admins/owners only. */
  private async assertCanManage(userId: string, projectId: string) {
    if (!(await this.authz.canManageProject(userId, projectId))) {
      throw new ForbiddenException('You do not have permission to manage the repository for this project');
    }
  }

  @Post()
  @ApiOperation({ summary: 'Connect a GitHub repository to this project' })
  async connect(
    @CurrentUser('sub') userId: string,
    @Param('projectId') projectId: string,
    @Body() dto: ConnectRepositoryDto,
  ) {
    await this.assertCanManage(userId, projectId);
    return this.service.connect(projectId, dto);
  }

  @Get()
  @ApiOperation({
    summary: 'Get connected repository config',
    description: 'Returns null (200) when no repository is connected.',
  })
  findOne(@Param('projectId') projectId: string) {
    return this.service.findOne(projectId);
  }

  @Patch()
  @ApiOperation({ summary: 'Update repository settings' })
  async update(
    @CurrentUser('sub') userId: string,
    @Param('projectId') projectId: string,
    @Body() dto: UpdateRepositoryDto,
  ) {
    await this.assertCanManage(userId, projectId);
    return this.service.update(projectId, dto);
  }

  @Delete()
  @ApiOperation({ summary: 'Disconnect repository from project' })
  async disconnect(@CurrentUser('sub') userId: string, @Param('projectId') projectId: string) {
    await this.assertCanManage(userId, projectId);
    return this.service.disconnect(projectId);
  }

  @Get('validate')
  @ApiOperation({ summary: 'Validate GitHub connection is working' })
  validate(@Param('projectId') projectId: string) {
    return this.service.validateConnection(projectId);
  }
}
