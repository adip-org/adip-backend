import {
  Controller,
  DynamicModule,
  Get,
  Inject,
  Module,
  Optional,
} from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module';
import { DependencyUnavailableError } from '../errors/app-errors';

const SERVICE_NAME = Symbol('SERVICE_NAME');

/** GET /health (outside /v1). Checks the database when the service has one. */
@Controller('health')
class HealthController {
  constructor(
    @Inject(SERVICE_NAME) private readonly service: string,
    @Optional() @Inject(PG_POOL) private readonly pool?: Pool,
  ) {}

  @Get()
  async check(): Promise<{ status: 'ok'; service: string; database?: 'ok' }> {
    if (!this.pool) return { status: 'ok', service: this.service };
    try {
      await this.pool.query('SELECT 1');
    } catch {
      throw new DependencyUnavailableError();
    }
    return { status: 'ok', service: this.service, database: 'ok' };
  }
}

@Module({})
export class HealthModule {
  static forService(service: string): DynamicModule {
    return {
      module: HealthModule,
      controllers: [HealthController],
      providers: [{ provide: SERVICE_NAME, useValue: service }],
    };
  }
}
