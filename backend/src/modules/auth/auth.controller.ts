import {
  Body,
  Controller,
  Get,
  Post,
  UseGuards,
  Req,
  Res,
  HttpCode,
  HttpStatus,
  Headers,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuthGuard } from '@nestjs/passport';
import { AuthService } from './auth.service';
import { AuthRateLimitService } from '../../shared/rate-limit/auth-rate-limit.service';
import { PlatformAdminService } from '../platform/platform-admin.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../shared/decorators/current-user.decorator';
import { PrismaService } from '../../shared/prisma/prisma.service';

/** Same client-IP rule the forgot-password limiter has always used. */
function clientIp(req: Request): string {
  return (
    req.headers['x-forwarded-for']?.toString().split(',')[0].trim() ??
    req.ip ??
    req.socket?.remoteAddress ??
    'unknown'
  );
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
    private readonly rateLimit: AuthRateLimitService,
    private readonly platformAdmins: PlatformAdminService,
  ) {}

  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @Post('login')
  async login(@Body() dto: LoginDto, @Req() req: Request) {
    const ip = clientIp(req);
    await this.rateLimit.assertLoginAllowed(dto.email, ip);
    try {
      const result = await this.auth.login(dto);
      await this.rateLimit.clearLoginFailures(dto.email);
      return result;
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        await this.rateLimit.recordLoginFailure(dto.email, ip);
      }
      throw err;
    }
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  logout(@Headers('authorization') authHeader: string) {
    const token = authHeader?.replace(/^Bearer\s+/i, '') ?? '';
    return this.auth.logout(token);
  }

  @Post('refresh')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  refresh(@CurrentUser() user: { sub: string; email: string }) {
    // Re-issues a fresh access token while the current one is still valid.
    // The old token expires naturally (≤15m); it is not blacklisted so
    // in-flight requests carrying it don't race a revocation.
    return { token: this.auth.sign(user.sub, user.email) };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async me(@CurrentUser() user: { sub: string; email: string }) {
    const [memberships, userRecord, isPlatformAdmin] = await Promise.all([
      this.prisma.tenantMember.findMany({
        where: { user_id: user.sub },
        select: {
          tenant_id: true,
          role: true,
          tenant: {
            select: { name: true, projects: { select: { id: true } } },
          },
        },
      }),
      this.prisma.user.findUnique({
        where: { id: user.sub },
        select: { email_verified: true },
      }),
      this.platformAdmins.isPlatformAdmin(user.sub),
    ]);
    return {
      id: user.sub,
      email: user.email,
      emailVerified: userRecord?.email_verified ?? false,
      isPlatformAdmin,
      memberships: memberships.map((m) => ({
        tenantId: m.tenant_id,
        tenantName: m.tenant.name,
        role: m.role,
        projectIds: m.tenant.projects.map((p) => p.id),
      })),
    };
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  async forgotPassword(@Body() dto: ForgotPasswordDto, @Req() req: Request) {
    await this.rateLimit.checkForgotPassword(dto.email, clientIp(req));
    return this.auth.forgotPassword(dto.email);
  }

  @Post('reset-password')
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto.token, dto.newPassword);
  }

  @Post('verify-email')
  async verifyEmail(@Body() dto: VerifyEmailDto) {
    return this.auth.verifyEmail(dto.token);
  }

  @Post('resend-verification')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async resendVerification(@CurrentUser() user: { sub: string }) {
    await this.rateLimit.checkResendVerification(user.sub);
    return this.auth.resendVerification(user.sub);
  }

  @Get('google')
  @UseGuards(AuthGuard('google'))
  googleAuth() {}

  @Get('google/callback')
  @UseGuards(AuthGuard('google'))
  googleAuthCallback(@Req() req: Request, @Res() res: Response) {
    const user = req.user as { id: string; email: string };
    const token = this.auth.sign(user.id, user.email);
    const dashboardUrl = process.env.DASHBOARD_URL ?? 'http://localhost:5173';
    res.redirect(`${dashboardUrl}/?token=${token}`);
  }

  @Get('github')
  @UseGuards(AuthGuard('github'))
  githubAuth() {}

  @Get('github/callback')
  @UseGuards(AuthGuard('github'))
  githubAuthCallback(@Req() req: Request, @Res() res: Response) {
    const user = req.user as { id: string; email: string };
    const token = this.auth.sign(user.id, user.email);
    const dashboardUrl = process.env.DASHBOARD_URL ?? 'http://localhost:5173';
    res.redirect(`${dashboardUrl}/?token=${token}`);
  }
}
