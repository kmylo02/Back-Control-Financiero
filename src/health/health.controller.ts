import { Controller, Get, Res } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Connection, ConnectionStates } from 'mongoose';

export const API_VERSION = '1.4.0';

export interface HealthPayload {
  status: 'ok' | 'degraded';
  db: 'connected' | 'disconnected';
  uptime: number;
  ts: string;
  v: string;
}

/** Healthcheck público (sin prefijo /api). Responde 503 si la base no está conectada. */
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  @Get()
  check(@Res({ passthrough: true }) res: Response): HealthPayload {
    const dbOk = this.connection.readyState === ConnectionStates.connected;
    res.status(dbOk ? 200 : 503);
    return {
      status: dbOk ? 'ok' : 'degraded',
      db: dbOk ? 'connected' : 'disconnected',
      uptime: Math.floor(process.uptime()),
      ts: new Date().toISOString(),
      v: API_VERSION,
    };
  }
}
