import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';
import { ROLES, type Role } from '@app/common';

const NOT_BLANK = /\S/;

export class WoredaRefDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: "Ada'a" })
  name!: string;

  @ApiProperty({ type: String, nullable: true, example: 'East Shewa' })
  zone!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'Oromia' })
  region!: string | null;
}

/** OpenAPI `Profile`: GET/PATCH /v1/me/profile. Only returned to its owner. */
export class ProfileDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ROLES })
  role!: Role;

  @ApiProperty({ example: 'Almaz Bekele' })
  fullName!: string;

  @ApiProperty({ example: '+251911223344', description: 'E.164' })
  phone!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Extension workers: set by the office. Farmers: null.',
  })
  staffId!: string | null;

  @ApiProperty({
    type: [WoredaRefDto],
    description: 'Farmer: own woreda. Extension worker: assigned woredas.',
  })
  woredas!: WoredaRefDto[];
}

/** OpenAPI `ProfileUpdate`: PATCH /v1/me/profile. Omitted fields are kept. */
export class ProfileUpdateDto {
  @ApiProperty({ required: false, example: 'Almaz Bekele' })
  @IsOptional()
  @IsString()
  @Length(1, 120)
  @Matches(NOT_BLANK, { message: 'Enter your name.' })
  fullName?: string;

  @ApiProperty({ required: false, example: '0911223344' })
  @IsOptional()
  @IsString()
  @Length(1, 32)
  phone?: string;

  @ApiProperty({
    required: false,
    format: 'uuid',
    description: 'Farmers only: a woreda (level 3) from GET /auth/areas',
  })
  @IsOptional()
  @IsUUID('4', { message: 'Choose your woreda.' })
  woredaId?: string;
}

/** OpenAPI `PasswordChange`: POST /v1/me/password. */
export class PasswordChangeDto {
  @ApiProperty({ format: 'password' })
  @IsString()
  @Length(1, 128)
  currentPassword!: string;

  @ApiProperty({ format: 'password', minLength: 8 })
  @IsString()
  @Length(8, 128, { message: 'Use at least 8 characters.' })
  newPassword!: string;
}

/** OpenAPI `AccountExport`: GET /v1/me/export (CR-015). Own account only. */
export class AccountExportDto {
  @ApiProperty({ format: 'date-time' })
  exportedAt!: string;

  @ApiProperty({
    description:
      'Auth-service account data only; cases/photos/referrals/notifications are not included yet.',
  })
  account!: ProfileDto & { status: string; createdAt: string };
}
