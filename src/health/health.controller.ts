import { Controller, Get, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { RawResponse } from '../common/interceptors/transform.interceptor';
import { PrismaService } from '../prisma/prisma.service';

export interface HealthStatus {
  status: 'ok' | 'degraded';
  database: 'up' | 'down';
  uptimeSeconds: number;
  version: string;
  timestamp: string;
}

/**
 * Liveness + readiness probe. Returns 200 when the API can reach Postgres and
 * 503 otherwise, so a supervisor or uptime monitor can act on it.
 */
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({
    summary: '[PUBLIC] Cek status API dan koneksi database',
    description: 'Mengembalikan 200 jika database terjangkau, 503 jika tidak.',
  })
  async check(
    @Res({ passthrough: true }) res: Response,
  ): Promise<RawResponse<HealthStatus>> {
    let database: HealthStatus['database'] = 'up';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      database = 'down';
    }

    if (database === 'down') res.status(503);

    return new RawResponse<HealthStatus>({
      status: database === 'up' ? 'ok' : 'degraded',
      database,
      uptimeSeconds: Math.round(process.uptime()),
      version: process.env.npm_package_version ?? '0.0.1',
      timestamp: new Date().toISOString(),
    });
  }
}
