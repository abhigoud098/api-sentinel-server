import { Body, Controller, Get, Patch, Req, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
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
import { AlertSettingsService } from './alert-settings.service';
import {
  AlertSettingsResponseDto,
  UpdateAlertSettingsDto,
} from './dto/alert-settings.dto';

@ApiTags('Alert Settings')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Authentication required' })
@Roles(UserType.User)
@UseGuards(JwtAuthGuard, AccessGuard, RolesGuard)
@Controller('alert-settings')
export class AlertSettingsController extends BaseController {
  constructor(private readonly alertSettings: AlertSettingsService) {
    super();
  }

  @Get()
  @ApiOperation({ summary: 'Get your email alert settings' })
  @ApiOkResponse({ type: AlertSettingsResponseDto })
  get(@Req() req: AuthenticatedRequest) {
    return this.alertSettings.get(this.getContext(req).user.id);
  }

  @Patch()
  @ApiOperation({ summary: 'Update your email alert settings' })
  @ApiOkResponse({ type: AlertSettingsResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid alert setting value' })
  update(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateAlertSettingsDto,
  ) {
    return this.alertSettings.update(this.getContext(req).user.id, dto);
  }
}
