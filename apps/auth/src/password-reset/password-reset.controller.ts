import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiAcceptedResponse, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  PasswordResetAcceptedDto,
  PasswordResetConfirmDto,
  PasswordResetRequestDto,
} from './dto/password-reset.dto';
import { PasswordResetService } from './password-reset.service';

@ApiTags('auth')
@Controller()
export class PasswordResetController {
  constructor(private readonly resets: PasswordResetService) {}

  /**
   * POST /v1/auth/password-reset/request: 202 with the same generic body
   * whether or not the phone is registered (CR-010). Per-IP throttle here;
   * per-phone cooldown/cap in the service.
   */
  @Post('auth/password-reset/request')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiAcceptedResponse({ type: PasswordResetAcceptedDto })
  request(
    @Body() body: PasswordResetRequestDto,
  ): Promise<PasswordResetAcceptedDto> {
    return this.resets.request(body.phone);
  }

  /** POST /v1/auth/password-reset/confirm: 204, or one generic code error. */
  @Post('auth/password-reset/confirm')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async confirm(@Body() body: PasswordResetConfirmDto): Promise<void> {
    await this.resets.confirm(body.phone, body.code, body.newPassword);
  }
}
