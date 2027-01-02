import {
  Controller,
  HttpCode,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiBadRequestResponse,
} from '@nestjs/swagger';
import {
  AccessGuard,
  AuthenticatedRequest,
  BaseController,
  JwtAuthGuard,
  Roles,
  RolesGuard,
  UserType,
} from '@Common';
import { StrictRateLimit } from '../../rate-limit.guard';
import { IncidentParamsDto } from '../dto/list-incidents.dto';
import { AnalysisService } from './analysis.service';

@ApiTags('Incidents')
@ApiBearerAuth()
@Roles(UserType.User)
@UseGuards(JwtAuthGuard, AccessGuard, RolesGuard)
@Controller('incidents')
export class AnalysisController extends BaseController {
  constructor(private readonly analyses: AnalysisService) {
    super();
  }

  @Post(':id/analyze')
  @StrictRateLimit()
  @HttpCode(202)
  @ApiOperation({
    summary: 'Request or retry incident analysis',
    description:
      'Read latestAnalysis on GET /api/v1/incidents/{id} for the result.',
  })
  @ApiAcceptedResponse({
    schema: {
      type: 'object',
      required: ['id', 'incidentId', 'status'],
      properties: {
        id: { type: 'integer' },
        incidentId: { type: 'integer' },
        status: { type: 'string', enum: ['PENDING'] },
      },
    },
  })
  @ApiBadRequestResponse({ description: 'Invalid incident ID' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiNotFoundResponse({ description: 'Incident not found' })
  @ApiConflictResponse({ description: 'Analysis already pending' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
  @ApiServiceUnavailableResponse({
    description: 'AI disabled or queue unavailable',
  })
  analyze(
    @Req() req: AuthenticatedRequest,
    @Param() params: IncidentParamsDto,
  ) {
    return this.analyses.request(this.getContext(req).user.id, params.id);
  }
}
