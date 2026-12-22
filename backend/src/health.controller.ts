import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from './common/decorators/public.decorator.js';
import { PrismaService } from './prisma/prisma.service.js';

@ApiTags('health')
@Controller('health')
export class HealthController {
  private databaseProbe?: Promise<unknown>;

  constructor(private readonly prisma: PrismaService) {}

  @Get('live')
  @Public()
  @ApiOperation({ summary: 'Check API process liveness' })
  liveness() {
    return { status: 'ok' };
  }

  @Get()
  @Public()
  @ApiOperation({ summary: 'Check API and database readiness' })
  async readiness() {
    // Share an outstanding query across probes when the database is unreachable.
    this.databaseProbe ??= this.prisma.$queryRaw`SELECT 1`.finally(() => {
      this.databaseProbe = undefined;
    });
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.databaseProbe,
        new Promise<never>((_, reject) => {
          deadline = setTimeout(() => reject(new Error('Readiness timeout')), 2000);
        }),
      ]);
    } catch {
      throw new ServiceUnavailableException('Database unavailable');
    } finally {
      clearTimeout(deadline);
    }
    return { status: 'ok' };
  }
}
