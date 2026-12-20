import { ForbiddenException } from '@nestjs/common';
import { ProjectRepositoriesController } from './project-repositories.controller';

describe('ProjectRepositoriesController permissions', () => {
  const service = {
    connect: jest.fn(),
    update: jest.fn(),
    disconnect: jest.fn(),
    findOne: jest.fn(),
    validateConnection: jest.fn(),
  };
  const authz = { canManageProject: jest.fn() };
  const controller = new ProjectRepositoriesController(
    service as any,
    authz as any,
  );
  const dto = {
    github_owner: 'acme',
    github_repo: 'shop',
    installation_id: 1,
  } as any;

  beforeEach(() => jest.clearAllMocks());

  it.each([
    ['connect', () => controller.connect('u1', 'p1', dto)],
    [
      'update',
      () => controller.update('u1', 'p1', { default_branch: 'main' } as any),
    ],
    ['disconnect', () => controller.disconnect('u1', 'p1')],
  ])('%s is refused below admin', async (_name, call) => {
    authz.canManageProject.mockResolvedValue(false);
    await expect(call()).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.connect).not.toHaveBeenCalled();
    expect(service.update).not.toHaveBeenCalled();
    expect(service.disconnect).not.toHaveBeenCalled();
  });

  it('lets an admin connect', async () => {
    authz.canManageProject.mockResolvedValue(true);
    service.connect.mockResolvedValue({ id: 'r1' });
    await expect(controller.connect('u1', 'p1', dto)).resolves.toEqual({
      id: 'r1',
    });
  });
});
