import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export const ASSESSMENT_OUTCOMES = [
  'pending',
  'successful',
  'uncertain',
  'unsupported',
  'failed',
] as const;

export type AssessmentOutcome = (typeof ASSESSMENT_OUTCOMES)[number];

/** Request DTO for POST /v1/internal/assessments (draft OpenAPI v0.2). */
export class AssessmentRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  attemptId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  caseId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  photoId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  cropId!: string;
}

/** Normalized preliminary Assessment DTO (no raw vendor payload). */
export class AssessmentDto {
  @ApiProperty({ enum: ASSESSMENT_OUTCOMES })
  outcome!: AssessmentOutcome;

  @ApiProperty({ type: String, nullable: true })
  label!: string | null;

  @ApiProperty({ type: Number, nullable: true, minimum: 0, maximum: 1 })
  confidence!: number | null;

  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;
}
