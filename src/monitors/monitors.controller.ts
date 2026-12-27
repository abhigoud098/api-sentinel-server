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
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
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
import { ChecksService } from './checks.service';
import { MonitorsService } from './monitors.service';

@ApiTags('Monitors')
@ApiBearerAuth()
@Roles(UserType.User)
@UseGuards(JwtAuthGuard, AccessGuard, RolesGuard)
@Controller('monitors')
export class MonitorsController extends BaseController {
  constructor(
    private readonly monitors: MonitorsService,
    private readonly checks: ChecksService,
  ) {
    super();
  }

  @Post()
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

  @Patch(':id')
  update(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateMonitorDto,
  ) {
    const ctx = this.getContext(req);
    return this.monitors.update(ctx.user.id, id, dto);
  }

  @Patch(':id/pause')
  pause(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const ctx = this.getContext(req);
    return this.monitors.setActive(ctx.user.id, id, false);
  }

  @Patch(':id/resume')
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

  @Post(':id/check')
  runManualCheck(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const ctx = this.getContext(req);
    return this.checks.runManualCheck(ctx.user.id, id);
  }

  @Get(':id/checks')
  findAllChecks(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Query() query: ListMonitorsDto,
  ) {
    const ctx = this.getContext(req);
    return this.checks.findAllChecks(ctx.user.id, id, query);
  }

  @Get(':id/checks/:checkId')
  findOneCheck(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('checkId', ParseIntPipe) checkId: number,
  ) {
    const ctx = this.getContext(req);
    return this.checks.findOneCheck(ctx.user.id, id, checkId);
  }
}
