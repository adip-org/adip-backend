import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class ReferralRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  caseId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  farmerId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  woredaId!: string;

  @ApiProperty({ minLength: 1, maxLength: 200 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  reason!: string;
}

export class ReferralAckDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  caseId!: string;
}
