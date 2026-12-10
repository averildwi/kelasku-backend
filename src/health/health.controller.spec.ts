import type { Response } from 'express';
import { RawResponse } from '../common/interceptors/transform.interceptor';
import { PrismaService } from '../prisma/prisma.service';
import { HealthController, type HealthStatus } from './health.controller';

function createResponse(): Response {
  return { status: jest.fn() } as unknown as Response;
}

function createPrisma(queryRaw: jest.Mock): PrismaService {
  return { $queryRaw: queryRaw } as unknown as PrismaService;
}

describe('HealthController', () => {
  it('reports ok when the database answers', async () => {
    const res = createResponse();
    const controller = new HealthController(
      createPrisma(jest.fn().mockResolvedValue([{ '?column?': 1 }])),
    );

    const result = await controller.check(res);

    expect(res.status).not.toHaveBeenCalled();
    expect((result as RawResponse<HealthStatus>).payload).toMatchObject({
      status: 'ok',
      database: 'up',
    });
  });

  it('returns 503 and degraded when the database is unreachable', async () => {
    const res = createResponse();
    const controller = new HealthController(
      createPrisma(jest.fn().mockRejectedValue(new Error('connection refused'))),
    );

    const result = await controller.check(res);

    expect(res.status).toHaveBeenCalledWith(503);
    expect((result as RawResponse<HealthStatus>).payload).toMatchObject({
      status: 'degraded',
      database: 'down',
    });
  });
});
