import { ApiProperty } from '@nestjs/swagger';
import { IsISO8601, IsUUID } from 'class-validator';

export class WorkerRepliedEventDto {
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
