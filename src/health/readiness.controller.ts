import {
  Controller,
  Get,
  Header,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { DisableCache } from '@Common';
import { ReadinessService } from './readiness.service';

const readinessSchema = (status: 'ready' | 'not_ready') => ({
  type: 'object',
  required: ['status', 'timestamp'],
  properties: {
    status: { type: 'string', enum: [status] },
    timestamp: { type: 'string', format: 'date-time' },
  },
});

@ApiTags('Health')
@Controller('ready')
export class ReadinessController {
  constructor(private readonly readiness: ReadinessService) {}

  @Get()
  @DisableCache()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Check whether the API is ready for traffic' })
  @ApiOkResponse({
    description: 'All required dependencies are available.',
    schema: readinessSchema('ready'),
  })
  @ApiServiceUnavailableResponse({
    description: 'A required dependency is unavailable or timed out.',
    schema: {
      ...readinessSchema('not_ready'),
      required: [
        'status',
        'timestamp',
        'statusCode',
        'code',
        'message',
        'requestId',
      ],
      properties: {
        ...readinessSchema('not_ready').properties,
        statusCode: { type: 'integer', example: 503 },
        code: { type: 'string', example: 'SERVICE_UNAVAILABLE' },
        message: { type: 'string', example: 'Service Unavailable' },
        requestId: { type: 'string', format: 'uuid' },
      },
    },
  })
  async getReadiness() {
    const { status, timestamp } = await this.readiness.getReadiness();
    if (status !== 'ready') {
      throw new ServiceUnavailableException({ status, timestamp });
    }
    return { status, timestamp };
  }
}
