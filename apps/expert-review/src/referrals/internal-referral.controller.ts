import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AllowedCallers, ServiceTokenGuard } from '@app/common';
import {
  ReferralAckDto,
  ReferralRequestDto,
  ReferralStateDto,
} from './dto/referral.dto';
import { ReferralService } from './referral.service';

/** POST /v1/internal/referrals — one referral per case, trusted crop-reporting caller. */
@ApiTags('expert-review-internal')
@Controller('internal/referrals')
@UseGuards(ServiceTokenGuard)
@AllowedCallers('crop-reporting')
export class InternalReferralController {
  constructor(private readonly referrals: ReferralService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: ReferralAckDto })
  create(@Body() body: ReferralRequestDto): Promise<ReferralAckDto> {
    return this.referrals.create(body);
  }

  /** GET /v1/internal/referrals/case/{caseId} — CR-007 edit/delete rule. */
  @Get('case/:caseId')
  @ApiOkResponse({ type: ReferralStateDto })
  stateForCase(
    @Param('caseId', new ParseUUIDPipe({ version: '4' })) caseId: string,
  ): Promise<ReferralStateDto> {
    return this.referrals.stateForCase(caseId);
  }

  /**
   * POST /v1/internal/referrals/case/{caseId}/cancel — CR-007: cancel an
   * unopened referral when the farmer deletes the report. 409 if a worker
   * already opened or answered it.
   */
  @Post('case/:caseId/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: ReferralStateDto })
  cancelForCase(
    @Param('caseId', new ParseUUIDPipe({ version: '4' })) caseId: string,
  ): Promise<ReferralStateDto> {
    return this.referrals.cancelForCase(caseId);
  }
}
