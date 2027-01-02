import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiTags,
  ApiOperation,
  ApiOkResponse,
  ApiNotFoundResponse,
  ApiUnauthorizedResponse,
  ApiBadRequestResponse,
} from '@nestjs/swagger';
import {
  MonitorAnalyticsDto,
  MonitorAnalyticsQueryDto,
} from './dto/monitor-analytics.dto';
import { MonitorAnalyticsService } from './monitor-analytics.service';
import {
  AccessGuard,
  AuthenticatedRequest,
  BaseController,
  JwtAuthGuard,
  Roles,
  RolesGuard,
  UserType,
} from '@Common';
import { CreateMonitorDto, ListMonitorsDto, UpdateMonitorDto } from './dto';
import { MAX_MONITORS_PER_USER, MonitorsService } from './monitors.service';

@ApiTags('Monitors')
@ApiBearerAuth()
@Roles(UserType.User)
@UseGuards(JwtAuthGuard, AccessGuard, RolesGuard)
@Controller('monitors')
export class MonitorsController extends BaseController {
  constructor(
    private readonly monitors: MonitorsService,
    private readonly analytics: MonitorAnalyticsService,
  ) {
    super();
  }

  @Post()
  @ApiConflictResponse({
    description: `The user already has ${MAX_MONITORS_PER_USER} monitors, including paused monitors.`,
  })
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateMonitorDto) {
    const ctx = this.getContext(req);
    return this.monitors.create(ctx.user.id, dto);
  }

  @Get()
  findAll(@Req() req: AuthenticatedRequest, @Query() query: ListMonitorsDto) {
    const ctx = this.getContext(req);
    return this.monitors.findAll(ctx.user.id, query);
  }

  @Get(':id')
  findOne(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const ctx = this.getContext(req);
    return this.monitors.findOne(ctx.user.id, id);
  }

  @Get(':id/analytics')
  @ApiOperation({
    summary:
      'Get uptime, latency and chart data for your monitor over a rolling window',
  })
  @ApiOkResponse({ type: MonitorAnalyticsDto })
  @ApiBadRequestResponse({ description: 'Invalid monitor ID or range' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiNotFoundResponse({ description: 'Monitor not found' })
  getAnalytics(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Query() query: MonitorAnalyticsQueryDto,
  ) {
    return this.analytics.get(this.getContext(req).user.id, id, query.range);
  }

  @Patch(':id')
  update(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateMonitorDto,
  ) {
    const ctx = this.getContext(req);
    return this.monitors.update(ctx.user.id, id, dto);
  }

  @Post(':id/pause')
  @HttpCode(200)
  pause(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const ctx = this.getContext(req);
    return this.monitors.setActive(ctx.user.id, id, false);
  }

  @Post(':id/resume')
  @HttpCode(200)
  resume(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const ctx = this.getContext(req);
    return this.monitors.setActive(ctx.user.id, id, true);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const ctx = this.getContext(req);
    return this.monitors.remove(ctx.user.id, id);
  }
}
