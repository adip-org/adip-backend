import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { CurrentUser, JwtAuthGuard, type AuthUser } from '@app/common';
import {
  AccountExportDto,
  PasswordChangeDto,
  ProfileDto,
  ProfileUpdateDto,
} from './dto/profile.dto';
import { ProfileService } from './profile.service';

/** The signed-in user's own account (F06–F08, E05–E07). Any active role. */
@ApiTags('profile')
@ApiBearerAuth()
@Controller('me')
@UseGuards(JwtAuthGuard)
export class ProfileController {
  constructor(private readonly profiles: ProfileService) {}

  /** GET /v1/me/profile */
  @Get('profile')
  @ApiOkResponse({ type: ProfileDto })
  get(@CurrentUser() user: AuthUser): Promise<ProfileDto> {
    return this.profiles.getProfile(user.id);
  }

  /**
   * GET /v1/me/export (CR-015): own account data as a JSON download.
   * Rate-limited like the password route: it returns personal data.
   */
  @Get('export')
  @Header(
    'Content-Disposition',
    'attachment; filename="farmwise-account-export.json"',
  )
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOkResponse({ type: AccountExportDto })
  exportAccount(@CurrentUser() user: AuthUser): Promise<AccountExportDto> {
    return this.profiles.exportAccount(user.id);
  }

  /** PATCH /v1/me/profile: absolute values, so a repeat is harmless. */
  @Patch('profile')
  @ApiOkResponse({ type: ProfileDto })
  update(
    @CurrentUser() user: AuthUser,
    @Body() body: ProfileUpdateDto,
  ): Promise<ProfileDto> {
    return this.profiles.updateProfile(user.id, body);
  }

  /** POST /v1/me/password → 204. Rate-limited: it checks a password. */
  @Post('password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiNoContentResponse()
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body() body: PasswordChangeDto,
  ): Promise<void> {
    await this.profiles.changePassword(user.id, body);
  }
}
