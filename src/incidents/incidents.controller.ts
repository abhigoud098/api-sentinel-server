import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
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
import { IncidentParamsDto, ListIncidentsDto } from './dto/list-incidents.dto';
import { IncidentResponseDto } from './dto/incident-response.dto';
import { IncidentDetailDto } from './dto/incident-detail.dto';
import { IncidentQueryService } from './incident-query.service';

@ApiTags('Incidents')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Authentication required' })
@ApiBadRequestResponse({
  description: 'Invalid incident ID or query parameters',
})
@Roles(UserType.User)
@UseGuards(JwtAuthGuard, AccessGuard, RolesGuard)
@Controller('incidents')
export class IncidentsController extends BaseController {
  constructor(private readonly incidents: IncidentQueryService) {
    super();
  }

  @Get()
  @ApiOperation({ summary: 'List your incidents, newest first' })
  @ApiOkResponse({ type: IncidentResponseDto, isArray: true })
  findAll(@Req() req: AuthenticatedRequest, @Query() query: ListIncidentsDto) {
    return this.incidents.findAll(this.getContext(req).user.id, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one of your incidents' })
  @ApiOkResponse({ type: IncidentDetailDto })
  @ApiNotFoundResponse({ description: 'Incident not found' })
  findOne(
    @Req() req: AuthenticatedRequest,
    @Param() params: IncidentParamsDto,
  ) {
    return this.incidents.findOne(this.getContext(req).user.id, params.id);
  }
}
