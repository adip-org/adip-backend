import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  CurrentUser,
  JwtAuthGuard,
  Roles,
  ValidationError,
  type AuthUser,
} from '@app/common';
import {
  ReferralDto,
  ReferralPageDto,
  ReferralQueryDto,
  ReplyDto,
  ReplyInputDto,
} from './dto/worker.dto';
import { WorkerService } from './worker.service';

@ApiTags('expert-review')
@Controller('worker/referrals')
@UseGuards(JwtAuthGuard)
@Roles('extension_worker')
export class WorkerController {
  constructor(private readonly worker: WorkerService) {}

  @Get()
  @ApiOkResponse({ type: ReferralPageDto })
  list(
    @CurrentUser() user: AuthUser,
    @Query() query: ReferralQueryDto,
  ): Promise<ReferralPageDto> {
    return this.worker.list(user, query);
  }

  @Get(':referralId')
  @ApiOkResponse({ type: ReferralDto })
  getOne(
    @CurrentUser() user: AuthUser,
    @Param('referralId', new ParseUUIDPipe({ version: '4' }))
    referralId: string,
  ): Promise<ReferralDto> {
    return this.worker.getOne(user, referralId);
  }

  @Post(':referralId/reply')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: ReplyDto })
  reply(
    @CurrentUser() user: AuthUser,
    @Param('referralId', new ParseUUIDPipe({ version: '4' }))
    referralId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: ReplyInputDto,
  ): Promise<ReplyDto> {
    const key = idempotencyKey?.trim() ?? '';
    if (!key || key.length > 128) {
      throw new ValidationError({
        'Idempotency-Key': ['Idempotency-Key header is required.'],
      });
    }
    return this.worker.reply(user, referralId, key, body);
  }
}
