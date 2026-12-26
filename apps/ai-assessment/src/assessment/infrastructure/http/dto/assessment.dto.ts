import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import {
  ASSESSMENT_OUTCOMES,
  type AssessmentOutcome,
} from '../../../domain/assessment.types';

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

export class AssessmentDto {
  @ApiProperty({ enum: ASSESSMENT_OUTCOMES })
  outcome!: AssessmentOutcome;

  @ApiPropertyOptional({ nullable: true })
  label!: string | null;

  @ApiPropertyOptional({ nullable: true, minimum: 0, maximum: 1 })
  confidence!: number | null;

  @ApiPropertyOptional({ nullable: true })
  reason!: string | null;
}
