import { ForbiddenException } from '@nestjs/common';
import { GitHubAppController } from './github-app.controller';

const PROJECT = '736ddba4-540a-4a89-9a03-9b312df279f0';

describe('GitHubAppController', () => {
  const githubApp = {
    getInstallUrl: jest.fn(
      (id: string) => `https://github.com/apps/x/installations/new?state=${id}`,
    ),
  };
  const authz = { canManageProject: jest.fn() };
  const controller = new GitHubAppController(githubApp as any, authz as any);

  beforeEach(() => {
    process.env.DASHBOARD_URL = 'https://app.example.com';
    jest.clearAllMocks();
  });

  describe('callback (public)', () => {
    it('only redirects with the installation id pre-filled; it never writes', () => {
      expect(controller.callback('12345', PROJECT)).toEqual({
        url: `https://app.example.com/projects/${PROJECT}/settings?github_installed=1&installation_id=12345`,
        statusCode: 302,
      });
      // The controller no longer has database access at all.
      expect((controller as any).prisma).toBeUndefined();
    });

    it('drops a non-numeric installation id', () => {
      expect(controller.callback('abc', PROJECT).url).toBe(
        `https://app.example.com/projects/${PROJECT}/settings`,
      );
    });

    it('sends a bad state to the home page instead of building a path from it', () => {
      expect(controller.callback('1', '../../evil').url).toBe(
        'https://app.example.com/',
      );
    });
  });

  describe('install-url', () => {
    it('requires project admin rights for the projectId in the query', async () => {
      authz.canManageProject.mockResolvedValue(false);
      await expect(
        controller.getInstallUrl('u1', PROJECT),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('returns the URL for an admin', async () => {
      authz.canManageProject.mockResolvedValue(true);
      await expect(controller.getInstallUrl('u1', PROJECT)).resolves.toEqual({
        url: expect.stringContaining(PROJECT),
      });
    });
  });
});
