import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { AllowedCallers, NotFoundError, ServiceTokenGuard } from '@app/common';
import { UserDto } from '../sessions/dto/session.dto';
import { toUserView } from './domain/user';
import { UsersRepository } from './users.repository';

/**
 * GET /v1/internal/users/{userId}: identity and current woreda assignments
 * for other services. Service token + caller allowlist; never for clients.
 * Inactive or unknown users are 404 so callers fail closed.
 */
@ApiExcludeController()
@Controller('internal/users')
@UseGuards(ServiceTokenGuard)
@AllowedCallers(
  'crop-reporting',
  'ai-assessment',
  'expert-review',
  'notifications',
  'report-management',
)
export class InternalUsersController {
  constructor(private readonly users: UsersRepository) {}

  @Get(':userId')
  async identity(
    @Param('userId', new ParseUUIDPipe({ version: '4' })) userId: string,
  ): Promise<UserDto> {
    const user = await this.users.findById(userId);
    if (!user || user.status !== 'active') throw new NotFoundError();
    return toUserView(user);
  }

  /**
   * GET /v1/internal/users/{userId}/sms-contact: the phone number for an
   * SMS alert (CR-005). Notifications only; active farmers only, else 404.
   * Returns nothing but the phone. Never logged.
   */
  @Get(':userId/sms-contact')
  @AllowedCallers('notifications')
  async smsContact(
    @Param('userId', new ParseUUIDPipe({ version: '4' })) userId: string,
  ): Promise<{ phone: string }> {
    const user = await this.users.findById(userId);
    if (!user || user.status !== 'active' || user.role !== 'farmer') {
      throw new NotFoundError();
    }
    return { phone: user.phoneNormalized };
  }
}
