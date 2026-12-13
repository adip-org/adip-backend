import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';
import { ROLES, type Role } from '@app/common';

/** OpenAPI `Login`. */
export class LoginDto {
  @ApiProperty({ example: '0911223344' })
  @IsString()
  @Length(1, 32)
  phone!: string;

  @ApiProperty({ format: 'password' })
  @IsString()
  @Length(1, 128)
  password!: string;
}

/** OpenAPI `User` (also used as `Identity`). */
export class UserDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ROLES })
  role!: Role;

  @ApiProperty({ type: [String], format: 'uuid' })
  woredaIds!: string[];
}

/** OpenAPI `Session`. */
export class SessionDto {
  @ApiProperty()
  accessToken!: string;

  @ApiProperty({ example: 3600 })
  expiresIn!: number;

  @ApiProperty({ type: UserDto })
  user!: UserDto;
}
