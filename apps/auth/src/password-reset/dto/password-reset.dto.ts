import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length, Matches } from 'class-validator';

/** POST /v1/auth/password-reset/request. Always answered generically. */
export class PasswordResetRequestDto {
  @ApiProperty({ example: '0911223344' })
  @IsString()
  @Length(1, 32)
  phone!: string;
}

export class PasswordResetAcceptedDto {
  @ApiProperty({
    example:
      'If this phone number is registered, a reset code has been sent by SMS.',
  })
  message!: string;
}

/** POST /v1/auth/password-reset/confirm. */
export class PasswordResetConfirmDto {
  @ApiProperty({ example: '0911223344' })
  @IsString()
  @Length(1, 32)
  phone!: string;

  @ApiProperty({ example: '123456', description: 'The 6-digit SMS code.' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'Enter the 6-digit code from the SMS.' })
  code!: string;

  @ApiProperty({ format: 'password', minLength: 8 })
  @IsString()
  @Length(8, 128, { message: 'Use at least 8 characters.' })
  newPassword!: string;
}
