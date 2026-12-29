import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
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
import { ListMonitorsDto } from '../monitors/dto';
import { ChecksService } from './checks.service';

@ApiTags('Checks')
@ApiBearerAuth()
@Roles(UserType.User)
@UseGuards(JwtAuthGuard, AccessGuard, RolesGuard)
@Controller('monitors/:id')
export class ChecksController extends BaseController {
  constructor(private readonly checks: ChecksService) {
    super();
  }

  @Post('check')
  runManualCheck(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const ctx = this.getContext(req);
    return this.checks.runManualCheck(ctx.user.id, id);
  }

  @Get('checks')
  findAllChecks(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Query() query: ListMonitorsDto,
  ) {
    const ctx = this.getContext(req);
    return this.checks.findAllChecks(ctx.user.id, id, query);
  }

  @Get('checks/:checkId')
  findOneCheck(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('checkId', ParseIntPipe) checkId: number,
  ) {
    const ctx = this.getContext(req);
    return this.checks.findOneCheck(ctx.user.id, id, checkId);
  }
}
