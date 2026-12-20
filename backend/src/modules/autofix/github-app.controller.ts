import { Controller, ForbiddenException, Get, Query, Redirect, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { TenantAuthGuard } from '../auth/tenant-auth.guard';
import { GitHubAppService } from './github-app.service';
import { AuthorizationService } from '../auth/authorization.service';
import { CurrentUser } from '../../shared/decorators/current-user.decorator';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@ApiTags('github-app')
@Controller('github-app')
export class GitHubAppController {
  constructor(
    private readonly githubApp: GitHubAppService,
    private readonly authz: AuthorizationService,
  ) {}

  @Get('install-url')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, TenantAuthGuard)
  @ApiOperation({ summary: 'Get GitHub App installation URL for a project' })
  @ApiQuery({ name: 'projectId', required: true })
  async getInstallUrl(@CurrentUser('sub') userId: string, @Query('projectId') projectId: string) {
    // projectId comes from the query string, which TenantAuthGuard doesn't
    // check, so verify here that the caller can manage this project.
    if (!UUID_RE.test(projectId ?? '') || !(await this.authz.canManageProject(userId, projectId))) {
      throw new ForbiddenException('You do not have permission to manage this project');
    }
    return { url: this.githubApp.getInstallUrl(projectId) };
  }

  @Get('callback')
  @ApiOperation({
    summary: 'GitHub App installation callback — redirects to project settings',
    description:
      'GitHub redirects here after the user installs the App. The `state` param contains the projectId. ' +
      'This endpoint is public (GitHub calls it without our login), so it never writes anything: it sends the ' +
      'browser to the project settings page with the installation_id pre-filled, and a signed-in project admin ' +
      'saves it there.',
  })
  @ApiQuery({ name: 'installation_id', required: true })
  @ApiQuery({ name: 'state', required: true, description: 'projectId passed as state during install' })
  @Redirect()
  callback(
    @Query('installation_id') installationId: string,
    @Query('state') projectId: string,
  ) {
    const dashboardUrl = process.env.DASHBOARD_URL ?? process.env.MERIDIAN_BASE_URL ?? 'http://localhost:5173';
    if (!UUID_RE.test(projectId ?? '')) {
      return { url: `${dashboardUrl}/`, statusCode: 302 };
    }
    const params = /^\d{1,12}$/.test(installationId ?? '')
      ? `?github_installed=1&installation_id=${installationId}`
      : '';
    return {
      url: `${dashboardUrl}/projects/${projectId}/settings${params}`,
      statusCode: 302,
    };
  }
}
