import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { SessionDto } from '../sessions/dto/session.dto';
import { UsersRepository } from '../users/users.repository';
import {
  AreaPageDto,
  AreasQueryDto,
  FarmerSignUpDto,
  PendingApprovalDto,
  WorkerSignUpDto,
} from './dto/registration.dto';
import { RegistrationService } from './registration.service';

/** Sign-ups per IP per minute. Override with AUTH_SIGNUP_RATE_LIMIT (tests raise it). */
const signupLimit = () => Number(process.env.AUTH_SIGNUP_RATE_LIMIT ?? 5);

/** Public sign-up routes (A02–A05). Approved registration change. */
@ApiTags('registration')
@Controller('auth')
@UseGuards(ThrottlerGuard)
export class RegistrationController {
  constructor(
    private readonly registration: RegistrationService,
    private readonly users: UsersRepository,
  ) {}

  /**
   * GET /v1/auth/areas: Ethiopian region › zone › woreda picker (public).
   * No parentId → regions; a region → its zones; a zone → its woredas.
   */
  @Get('areas')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOkResponse({ type: AreaPageDto })
  async areas(@Query() query: AreasQueryDto): Promise<AreaPageDto> {
    return {
      items: await this.users.listAreas(query.parentId ?? null),
      nextCursor: null,
    };
  }

  /** POST /v1/auth/register/farmer → 201 Session (signed in, A04). */
  @Post('register/farmer')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: signupLimit, ttl: 60_000 } })
  @ApiCreatedResponse({ type: SessionDto })
  registerFarmer(@Body() body: FarmerSignUpDto): Promise<SessionDto> {
    return this.registration.registerFarmer(body);
  }

  /** POST /v1/auth/register/extension-worker → 202 pending approval (A05). */
  @Post('register/extension-worker')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: signupLimit, ttl: 60_000 } })
  @ApiAcceptedResponse({ type: PendingApprovalDto })
  registerWorker(@Body() body: WorkerSignUpDto): Promise<PendingApprovalDto> {
    return this.registration.registerExtensionWorker(body);
  }
}
