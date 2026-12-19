import type { Response } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { HealthController } from './health.controller';

function createResponse() {
  const status = jest.fn();
  return {
    response: { status } as unknown as Response,
    status,
  };
}

function createPrisma(queryRaw: jest.Mock): PrismaService {
  return { $queryRaw: queryRaw } as unknown as PrismaService;
}

describe('HealthController', () => {
  it('reports ok when the database answers', async () => {
    const { response, status } = createResponse();
    const controller = new HealthController(
      createPrisma(jest.fn().mockResolvedValue([{ '?column?': 1 }])),
    );

    const result = await controller.check(response);

    expect(status).not.toHaveBeenCalled();
    expect(result.payload).toMatchObject({
      status: 'ok',
      database: 'up',
    });
  });

  it('returns 503 and degraded when the database is unreachable', async () => {
    const { response, status } = createResponse();
    const controller = new HealthController(
      createPrisma(
        jest.fn().mockRejectedValue(new Error('connection refused')),
      ),
    );

    const result = await controller.check(response);

    expect(status).toHaveBeenCalledWith(503);
    expect(result.payload).toMatchObject({
      status: 'degraded',
      database: 'down',
    });
  });
});
