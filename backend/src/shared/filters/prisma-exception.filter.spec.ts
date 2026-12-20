import { Prisma } from '@prisma/client';
import {
  PrismaExceptionFilter,
  mapPrismaError,
} from './prisma-exception.filter';

function prismaError(code: string) {
  return new Prisma.PrismaClientKnownRequestError('db error', {
    code,
    clientVersion: 'test',
  });
}

describe('PrismaExceptionFilter', () => {
  it.each([
    ['P2007', 400],
    ['P2023', 400],
    ['P2002', 409],
    ['P2025', 404],
  ])('maps %s to %i', (code, status) => {
    expect(mapPrismaError(prismaError(code))?.status).toBe(status);
  });

  it('keeps unknown database errors as 500 without leaking the message', () => {
    const json = jest.fn();
    const res = { status: jest.fn(() => ({ json })) };
    const host = { switchToHttp: () => ({ getResponse: () => res }) } as any;
    const filter = new PrismaExceptionFilter();
    jest
      .spyOn((filter as any).logger, 'error')
      .mockImplementation(() => undefined);

    filter.catch(prismaError('P1001'), host);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      message: 'Internal server error',
    });
  });
});
