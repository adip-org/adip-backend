import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';
import { AREA_LEVELS, type AreaLevel } from '../../users/domain/user';

const NOT_BLANK = /\S/;

/** POST /v1/auth/register/farmer (A03). */
export class FarmerSignUpDto {
  @ApiProperty({ example: 'Almaz Bekele' })
  @IsString()
  @Length(1, 120)
  @Matches(NOT_BLANK, { message: 'Enter your name.' })
  fullName!: string;

  @ApiProperty({ example: '0911223344' })
  @IsString()
  @Length(1, 32)
  phone!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'A woreda (level 3), chosen via GET /auth/areas',
  })
  @IsUUID('4', { message: 'Choose your woreda.' })
  woredaId!: string;

  @ApiProperty({ format: 'password', minLength: 8 })
  @IsString()
  @Length(8, 128, { message: 'Use at least 8 characters.' })
  password!: string;
}

/** POST /v1/auth/register/extension-worker (A03-worker). */
export class WorkerSignUpDto extends FarmerSignUpDto {
  @ApiProperty({
    example: 'K7QM-3XPA',
    description:
      'Single-use invite code issued by the office to this staff member',
  })
  @IsString()
  @Length(1, 32)
  @Matches(NOT_BLANK, { message: 'Enter your invite code.' })
  inviteCode!: string;
}

export class PendingApprovalDto {
  @ApiProperty({ enum: ['pending_approval'] })
  status!: 'pending_approval';
}

/** GET /v1/auth/areas query. */
export class AreasQueryDto {
  @ApiProperty({
    required: false,
    format: 'uuid',
    description:
      'Omit for regions; a region id for its zones; a zone id for its woredas',
  })
  @IsOptional()
  @IsUUID('4')
  parentId?: string;
}

export class AdminAreaDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: AREA_LEVELS })
  level!: AreaLevel;
}

/** Same envelope as OpenAPI `LookupPage`, items carry their level. */
export class AreaPageDto {
  @ApiProperty({ type: [AdminAreaDto] })
  items!: AdminAreaDto[];

  @ApiProperty({ type: String, nullable: true })
  nextCursor!: string | null;
}
