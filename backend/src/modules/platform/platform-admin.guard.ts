import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { PlatformAdminService } from './platform-admin.service';

/**
 * Allows the request only for platform admins. Use after JwtAuthGuard.
 * Checked against the database on every request, so revoking admin takes
 * effect immediately, without waiting for the user's token to expire.
 */
@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(private readonly platformAdmins: PlatformAdminService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user } = context
      .switchToHttp()
      .getRequest<{ user?: { sub?: string } }>();
    if (!user?.sub || !(await this.platformAdmins.isPlatformAdmin(user.sub))) {
      throw new ForbiddenException('Platform administrator access required');
    }
    return true;
  }
}
