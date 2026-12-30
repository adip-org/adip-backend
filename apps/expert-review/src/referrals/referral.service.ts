import { Injectable } from '@nestjs/common';
import {
  ReferralAckDto,
  ReferralRequestDto,
  ReferralStateDto,
} from './dto/referral.dto';
import { ReferralRepository } from './referral.repository';

@Injectable()
export class ReferralService {
  constructor(private readonly repo: ReferralRepository) {}

  create(input: ReferralRequestDto): Promise<ReferralAckDto> {
    return this.repo.createOrGet(input);
  }

  stateForCase(caseId: string): Promise<ReferralStateDto> {
    return this.repo.stateForCase(caseId);
  }

  cancelForCase(caseId: string): Promise<ReferralStateDto> {
    return this.repo.cancelForCase(caseId);
  }
}
