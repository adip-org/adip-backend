import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsString, Length, Matches } from 'class-validator';
import {
  DEVICE_PLATFORMS,
  type DevicePlatform,
} from '../device-tokens.repository';

/** OpenAPI `DeviceTokenRegistration`: PUT /v1/notifications/device-tokens. */
export class DeviceTokenRegistrationDto {
  @ApiProperty({ description: 'FCM registration token for this device.' })
  @IsString()
  @Length(1, 4096)
  @Matches(/^\S+$/, { message: 'Token must not contain spaces.' })
  token!: string;

  @ApiProperty({ enum: DEVICE_PLATFORMS })
  @IsIn(DEVICE_PLATFORMS)
  platform!: DevicePlatform;
}
