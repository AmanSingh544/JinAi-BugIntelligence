import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import {
  IsEmail,
  IsEnum,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { TenantRole } from '@prisma/client';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../shared/decorators/current-user.decorator';
import { TenantsService } from './tenants.service';

export class CreateInvitationDto {
  @ApiProperty({ example: 'teammate@example.com' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: 'Enter a valid email address' })
  @MaxLength(254)
  email!: string;

  @ApiProperty({ enum: TenantRole, example: TenantRole.developer })
  @IsEnum(TenantRole, {
    message: 'role must be one of owner, admin, developer, viewer',
  })
  role!: TenantRole;
}

export class ChangeRoleDto {
  @ApiProperty({ enum: TenantRole })
  @IsEnum(TenantRole, {
    message: 'role must be one of owner, admin, developer, viewer',
  })
  role!: TenantRole;
}

export class RenameWorkspaceDto {
  @ApiProperty({ example: 'Acme Engineering' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1, { message: 'Workspace name cannot be empty' })
  @MaxLength(100)
  name!: string;
}

/** Workspaces (tenants), their members and invitations. */
@ApiTags('team')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('tenants')
export class TenantsController {
  constructor(private readonly tenants: TenantsService) {}

  @Get()
  @ApiOperation({
    summary: 'List the workspaces you belong to, with your role in each',
  })
  listMine(@CurrentUser() user: { sub: string }) {
    return this.tenants.listMyWorkspaces(user.sub);
  }

  @Get(':tenantId')
  @ApiOperation({ summary: 'Get a workspace (any member)' })
  get(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: { sub: string },
  ) {
    return this.tenants.getWorkspace(tenantId, user.sub);
  }

  @Patch(':tenantId')
  @ApiOperation({ summary: 'Rename a workspace (admin or owner)' })
  rename(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Body() dto: RenameWorkspaceDto,
    @CurrentUser() user: { sub: string },
  ) {
    return this.tenants.renameWorkspace(tenantId, user.sub, dto.name);
  }

  @Get(':tenantId/members')
  @ApiOperation({ summary: 'List workspace members (any member)' })
  members(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: { sub: string },
  ) {
    return this.tenants.findMembers(tenantId, user.sub);
  }

  @Patch(':tenantId/members/:userId')
  @ApiOperation({
    summary:
      "Change a member's role (admin or owner; only owners can change owners or grant owner)",
  })
  changeRole(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('userId', new ParseUUIDPipe()) memberUserId: string,
    @Body() dto: ChangeRoleDto,
    @CurrentUser() user: { sub: string },
  ) {
    return this.tenants.changeRole(tenantId, user.sub, memberUserId, dto.role);
  }

  @Delete(':tenantId/members/:userId')
  @ApiOperation({
    summary:
      'Remove a member (admin or owner), or leave the workspace (your own user id)',
  })
  remove(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('userId', new ParseUUIDPipe()) memberUserId: string,
    @CurrentUser() user: { sub: string },
  ) {
    return this.tenants.removeMember(tenantId, user.sub, memberUserId);
  }

  @Get(':tenantId/invitations')
  @ApiOperation({ summary: 'List pending invitations (admin or owner)' })
  invitations(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @CurrentUser() user: { sub: string },
  ) {
    return this.tenants.listInvitations(tenantId, user.sub);
  }

  @Post(':tenantId/invitations')
  @ApiOperation({
    summary:
      'Invite someone by email (admin or owner). Returns a one-time invite link to share if email is not set up.',
  })
  invite(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Body() dto: CreateInvitationDto,
    @CurrentUser() user: { sub: string },
  ) {
    return this.tenants.createInvitation(
      tenantId,
      user.sub,
      dto.email,
      dto.role,
    );
  }

  @Post(':tenantId/invitations/:invitationId/resend')
  @ApiOperation({
    summary:
      'Resend an invitation with a fresh link; the old link stops working (admin or owner)',
  })
  resend(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('invitationId', new ParseUUIDPipe()) invitationId: string,
    @CurrentUser() user: { sub: string },
  ) {
    return this.tenants.resendInvitation(tenantId, user.sub, invitationId);
  }

  @Delete(':tenantId/invitations/:invitationId')
  @ApiOperation({ summary: 'Revoke a pending invitation (admin or owner)' })
  revoke(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('invitationId', new ParseUUIDPipe()) invitationId: string,
    @CurrentUser() user: { sub: string },
  ) {
    return this.tenants.revokeInvitation(tenantId, user.sub, invitationId);
  }
}
