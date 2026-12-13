import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AllowedCallers, ServiceTokenGuard } from '@app/common';
import { ReferralAckDto, ReferralRequestDto } from './dto/referral.dto';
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
}
