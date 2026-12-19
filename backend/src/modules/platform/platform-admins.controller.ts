import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../shared/decorators/current-user.decorator';
import { PlatformAdminGuard } from './platform-admin.guard';
import { PlatformAdminService } from './platform-admin.service';
import { GrantPlatformAdminDto } from './dto/grant-platform-admin.dto';

@ApiTags('platform')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PlatformAdminGuard)
@Controller('platform')
export class PlatformAdminsController {
  constructor(private readonly platformAdmins: PlatformAdminService) {}

  @Get('admins')
  async list() {
    return { admins: await this.platformAdmins.listAdmins() };
  }

  @Post('admins')
  async grant(
    @Body() dto: GrantPlatformAdminDto,
    @CurrentUser() actor: { sub: string; email: string },
  ) {
    return this.platformAdmins.grant(dto.email, {
      id: actor.sub,
      email: actor.email,
    });
  }

  @Delete('admins/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revoke(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @CurrentUser() actor: { sub: string; email: string },
  ) {
    await this.platformAdmins.revoke(userId, {
      id: actor.sub,
      email: actor.email,
    });
  }

  @Get('audit-log')
  async auditLog(@Query('limit') limit?: string) {
    const parsed = parseInt(limit ?? '50', 10);
    return {
      entries: await this.platformAdmins.auditLog(
        Number.isFinite(parsed) ? parsed : 50,
      ),
    };
  }
}
