import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, JwtAuthGuard, Roles, type AuthUser } from '@app/common';
import { DeviceTokenRegistrationDto } from './dto/device-token.dto';
import { DeviceTokensService } from './device-tokens.service';

@ApiTags('Notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Roles('farmer')
@Controller('notifications/device-tokens')
export class DeviceTokensController {
  constructor(private readonly service: DeviceTokensService) {}

  /** PUT /v1/notifications/device-tokens: register or move this device. */
  @Put()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async register(
    @CurrentUser() user: AuthUser,
    @Body() body: DeviceTokenRegistrationDto,
  ): Promise<void> {
    await this.service.register(user.id, body.token, body.platform);
  }

  /** DELETE /v1/notifications/device-tokens/:token (sign-out). */
  @Delete(':token')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async unregister(
    @CurrentUser() user: AuthUser,
    @Param('token') token: string,
  ): Promise<void> {
    await this.service.unregister(user.id, token);
  }
}
