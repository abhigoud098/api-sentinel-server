import { Controller, Get, Header } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DisableCache } from '@Common';
import { HealthService } from './health.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  @DisableCache()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Check whether the API process is responsive' })
  @ApiOkResponse({
    description: 'The process is alive. External dependencies are not checked.',
    schema: {
      type: 'object',
      required: ['status', 'timestamp', 'uptime'],
      properties: {
        status: { type: 'string', enum: ['ok'] },
        timestamp: { type: 'string', format: 'date-time' },
        uptime: {
          type: 'integer',
          minimum: 0,
          description: 'Process uptime in whole seconds',
        },
      },
    },
  })
  getLiveness() {
    return this.health.getLiveness();
  }
}
