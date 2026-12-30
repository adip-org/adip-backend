import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class ReferralQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(512)
  cursor?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export type CorrectionVerdict = 'correct' | 'partly_correct' | 'incorrect';

export class ReplyInputDto {
  @ApiProperty({ enum: ['advise', 'request_clearer_photo'] })
  @IsIn(['advise', 'request_clearer_photo'])
  action!: 'advise' | 'request_clearer_photo';

  @ApiProperty({ minLength: 1, maxLength: 4000 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  message!: string;

  /**
   * Optional E03 correction of the preliminary AI assessment (CR-009).
   * `partly_correct`/`incorrect` require `correctedLabel`; `correct` must
   * not carry one. Enforced in WorkerService (cross-field rule).
   */
  @ApiPropertyOptional({ enum: ['correct', 'partly_correct', 'incorrect'] })
  @IsOptional()
  @IsIn(['correct', 'partly_correct', 'incorrect'])
  correctionVerdict?: CorrectionVerdict;

  /** The worker's corrected issue label, shown to the farmer. */
  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  correctedLabel?: string;

  /** Internal note for the project team. Never sent to the farmer. */
  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  correctionNote?: string;
}

export class ReplyDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ['advise', 'request_clearer_photo'] })
  action!: 'advise' | 'request_clearer_photo';

  @ApiProperty()
  message!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'uuid' })
  caseId!: string;

  @ApiPropertyOptional({
    enum: ['correct', 'partly_correct', 'incorrect'],
    nullable: true,
  })
  correctionVerdict!: CorrectionVerdict | null;

  @ApiPropertyOptional({ nullable: true })
  correctedLabel!: string | null;
}

export class CaseViewDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  cropName!: string;

  @ApiProperty()
  symptoms!: string;

  @ApiProperty({
    enum: ['submitted', 'assessed', 'referred', 'answered', 'photo_requested'],
  })
  status!:
    'submitted' | 'assessed' | 'referred' | 'answered' | 'photo_requested';

  @ApiProperty({ format: 'uuid', nullable: true })
  photoId!: string | null;

  /** CR-013: every photo on the case, oldest first (max 5). */
  @ApiProperty({ type: [String], format: 'uuid' })
  photoIds!: string[];

  @ApiProperty()
  referralPending!: boolean;

  @ApiProperty({ nullable: true, type: Object })
  assessment!: Record<string, unknown> | null;

  @ApiProperty({ type: ReplyDto, nullable: true })
  workerReply!: ReplyDto | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time', nullable: true })
  referredAt!: string | null;
}

export class ReferralDto {
  @ApiProperty()
  reason!: string;

  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  caseId!: string;

  @ApiProperty({ format: 'uuid' })
  woredaId!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: CaseViewDto })
  case!: CaseViewDto;
}

export class ReferralPageDto {
  @ApiProperty({ type: [ReferralDto] })
  items!: ReferralDto[];

  @ApiProperty({ nullable: true })
  nextCursor!: string | null;
}
