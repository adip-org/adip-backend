import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsISO8601,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const CASE_STATUSES = [
  'submitted',
  'assessed',
  'referred',
  'answered',
] as const;

export type CaseStatus = (typeof CASE_STATUSES)[number];

export class ReportFilterQueryDto {
  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsISO8601({ strict: true })
  to?: string;

  @ApiPropertyOptional({ enum: CASE_STATUSES })
  @IsOptional()
  @IsIn(CASE_STATUSES)
  status?: CaseStatus;
}

export class ReportCasesQueryDto extends ReportFilterQueryDto {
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

export class ReportRowDto {
  @ApiProperty({ format: 'uuid' })
  caseId!: string;

  @ApiProperty()
  cropName!: string;

  @ApiProperty({ enum: CASE_STATUSES })
  status!: CaseStatus;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiPropertyOptional({ nullable: true, minimum: 0 })
  replySeconds!: number | null;
}

export class ReportRowPageDto {
  @ApiProperty({ type: [ReportRowDto] })
  items!: ReportRowDto[];

  @ApiPropertyOptional({ nullable: true })
  nextCursor!: string | null;
}

export class SummaryDto {
  @ApiProperty({ minimum: 0 })
  pending!: number;

  @ApiProperty({ minimum: 0 })
  answered!: number;

  @ApiPropertyOptional({ nullable: true, minimum: 0 })
  averageReplySeconds!: number | null;
}
