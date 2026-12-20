import { Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../shared/decorators/current-user.decorator';
import { TenantsService } from './tenants.service';

/** Invitation links, opened by the person being invited. */
@ApiTags('team')
@Controller('invitations')
export class InvitationsController {
  constructor(private readonly tenants: TenantsService) {}

  @Get(':token')
  @ApiOperation({
    summary:
      'Preview an invitation (public; the token is the secret). 404 if invalid or used, 410 if expired.',
  })
  preview(@Param('token') token: string) {
    return this.tenants.previewInvitation(token);
  }

  @Post(':token/accept')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary:
      'Accept an invitation. You must be signed in with the invited email.',
  })
  accept(@Param('token') token: string, @CurrentUser() user: { sub: string }) {
    return this.tenants.acceptInvitation(token, user.sub);
  }
}
