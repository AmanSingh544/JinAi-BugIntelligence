import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { createHash, randomBytes, randomUUID } from 'crypto';
import type Redis from 'ioredis';
import { EventsSseService } from './events-sse.service';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { REDIS_CLIENT } from '../../shared/redis/redis.provider';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../shared/decorators/current-user.decorator';

/** How long a stream ticket can be used after it is issued. */
export const SSE_TICKET_TTL_SECONDS = 30;

const ticketKey = (ticket: string) =>
  `sse:ticket:${createHash('sha256').update(ticket).digest('hex')}`;

@ApiTags('events')
@Controller('events')
export class EventsController {
  constructor(
    private readonly sse: EventsSseService,
    private readonly prisma: PrismaService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  /**
   * Browsers can't send an Authorization header when opening an event stream,
   * so the dashboard trades its login token (sent in the header as usual) for a
   * one-time ticket and puts only that ticket in the stream URL. A ticket that
   * ends up in a proxy or access log is already used or expired.
   */
  @Post('ticket')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: `Get a one-time ticket (valid ${SSE_TICKET_TTL_SECONDS}s, single use) for GET /events/stream`,
  })
  async ticket(@CurrentUser() user: { sub: string }) {
    const ticket = randomBytes(32).toString('hex');
    await this.redis.set(
      ticketKey(ticket),
      user.sub,
      'EX',
      SSE_TICKET_TTL_SECONDS,
    );
    return { ticket, expiresIn: SSE_TICKET_TTL_SECONDS };
  }

  @Get('stream')
  @ApiOperation({
    summary:
      'Live updates (server-sent events). Pass ?ticket= from POST /events/ticket',
  })
  async stream(
    @Query('ticket') ticket: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (!ticket || !/^[0-9a-f]{64}$/.test(ticket)) {
      throw new UnauthorizedException(
        'A stream ticket is required (POST /events/ticket)',
      );
    }
    // GETDEL makes the ticket single-use even with parallel requests.
    const userId = await this.redis.getdel(ticketKey(ticket));
    if (!userId) {
      throw new UnauthorizedException('Stream ticket is invalid or expired');
    }

    const members = await this.prisma.tenantMember.findMany({
      where: { user_id: userId },
      select: { tenant_id: true },
    });
    const tenantIds = members.map((m) => m.tenant_id);

    const clientId = randomUUID();

    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.flushHeaders();

    this.sse.subscribe({
      id: clientId,
      userId,
      tenantIds,
      response: res,
    });

    req.on('close', () => {
      this.sse.unsubscribe(clientId);
    });
  }
}
