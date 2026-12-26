import { Injectable } from '@nestjs/common';
import { ReferralAckDto, ReferralRequestDto } from './dto/referral.dto';
import { ReferralRepository } from './referral.repository';

@Injectable()
export class ReferralService {
  constructor(private readonly repo: ReferralRepository) {}

  create(input: ReferralRequestDto): Promise<ReferralAckDto> {
    return this.repo.createOrGet(input);
  }
}
