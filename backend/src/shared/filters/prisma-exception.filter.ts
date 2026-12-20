import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';

/**
 * Turns database errors caused by the request into proper 4xx answers
 * instead of "500 Internal server error":
 *
 * - P2007 / P2023: malformed value, e.g. "not-a-uuid" in a URL  → 400
 * - P2002: unique constraint, e.g. a release version that exists → 409
 * - P2025: the record to update/delete doesn't exist            → 404
 *
 * Anything else is still a 500 and is logged as before.
 */
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('PrismaExceptionFilter');

  catch(exception: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const mapped = mapPrismaError(exception);
    if (!mapped) {
      this.logger.error(exception.message, exception.stack);
      res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        message: 'Internal server error',
      });
      return;
    }
    res.status(mapped.status).json({
      statusCode: mapped.status,
      error: mapped.error,
      message: mapped.message,
    });
  }
}

export function mapPrismaError(
  e: Prisma.PrismaClientKnownRequestError,
): { status: number; error: string; message: string } | null {
  switch (e.code) {
    case 'P2007':
    case 'P2023':
      return {
        status: 400,
        error: 'Bad Request',
        message: 'Invalid identifier or value in the request',
      };
    case 'P2002':
      return {
        status: 409,
        error: 'Conflict',
        message: 'A record with these values already exists',
      };
    case 'P2025':
      return { status: 404, error: 'Not Found', message: 'Not found' };
    default:
      return null;
  }
}
