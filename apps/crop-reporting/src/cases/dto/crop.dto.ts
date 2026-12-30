import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class LookupDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;
}

export class LookupPageDto {
  @ApiProperty({ type: [LookupDto] })
  items!: LookupDto[];

  @ApiPropertyOptional({ nullable: true })
  nextCursor!: string | null;
}

export class AssignedLocationDto {
  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  regionId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  regionName!: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  zoneId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  zoneName!: string | null;

  @ApiProperty({ format: 'uuid' })
  woredaId!: string;

  @ApiProperty()
  woredaName!: string;
}

export class AssignedLocationsDto {
  @ApiProperty({ type: [AssignedLocationDto] })
  items!: AssignedLocationDto[];
}

export class CaseInputDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  cropId!: string;

  @ApiPropertyOptional({ maxLength: 2000, default: '' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  symptoms?: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  woredaId!: string;
}

export class UpdateCaseDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  cropId?: string;

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  symptoms?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  woredaId?: string;
}

export class AssessmentDto {
  @ApiProperty({
    enum: ['pending', 'successful', 'uncertain', 'unsupported', 'failed'],
  })
  outcome!: 'pending' | 'successful' | 'uncertain' | 'unsupported' | 'failed';

  @ApiPropertyOptional({ nullable: true })
  label!: string | null;

  @ApiPropertyOptional({ nullable: true, minimum: 0, maximum: 1 })
  confidence!: number | null;

  @ApiPropertyOptional({ nullable: true })
  reason!: string | null;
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

  /** E03 correction of the preliminary AI assessment (CR-009), if any. */
  @ApiPropertyOptional({
    enum: ['correct', 'partly_correct', 'incorrect'],
    nullable: true,
  })
  correctionVerdict!: 'correct' | 'partly_correct' | 'incorrect' | null;

  @ApiPropertyOptional({ nullable: true })
  correctedLabel!: string | null;
}

export class CaseDto {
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

  /** Newest photo (the current one); null when the case has no photo. */
  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  photoId!: string | null;

  /** CR-013: every photo on the case, oldest first (max 5). */
  @ApiProperty({ type: [String], format: 'uuid' })
  photoIds!: string[];

  @ApiProperty()
  referralPending!: boolean;

  @ApiPropertyOptional({ type: AssessmentDto, nullable: true })
  assessment!: AssessmentDto | null;

  @ApiPropertyOptional({ type: ReplyDto, nullable: true })
  workerReply!: ReplyDto | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiPropertyOptional({ format: 'date-time', nullable: true })
  referredAt!: string | null;

  @ApiPropertyOptional()
  woredaName?: string;
}

export class CasePageDto {
  @ApiProperty({ type: [CaseDto] })
  items!: CaseDto[];

  @ApiPropertyOptional({ nullable: true })
  nextCursor!: string | null;
}

export class WorkerRepliedDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  eventId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  caseId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  replyId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  recipientId!: string;

  @ApiProperty({ format: 'date-time' })
  @IsISO8601()
  occurredAt!: string;
}
