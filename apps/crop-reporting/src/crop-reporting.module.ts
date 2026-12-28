import { Module } from '@nestjs/common';
import {
  AuthVerifierModule,
  DatabaseModule,
  HealthModule,
  configModule,
} from '@app/common';
import { CropController } from './cases/crop.controller';
import { CropRepository } from './cases/crop.repository';
import {
  AI_CLIENT,
  CropService,
  HttpAiClient,
  HttpIdentityClient,
  HttpReplyClient,
  HttpReviewClient,
  IDENTITY_CLIENT,
  REPLY_CLIENT,
  REVIEW_CLIENT,
} from './cases/crop.service';
import { CloudinaryPhotoStorage } from './cases/adapters/cloudinary-photo-storage';
import { InternalCropController } from './cases/internal-crop.controller';
import { PHOTO_STORAGE } from './cases/photo-storage';

/**
 * crop-reporting service (owner: Henok):
 * lookup areas/crops, durable case persistence, protected photos,
 * manual referral, internal scoped reads, and WorkerReplied projection.
 */
@Module({
  imports: [
    configModule(['CROP_DATABASE_URL', 'JWT_PUBLIC_KEY']),
    DatabaseModule.forService('CROP_DATABASE_URL'),
    AuthVerifierModule,
    HealthModule.forService('crop-reporting'),
  ],
  controllers: [CropController, InternalCropController],
  providers: [
    CropRepository,
    CropService,
    { provide: IDENTITY_CLIENT, useClass: HttpIdentityClient },
    { provide: REPLY_CLIENT, useClass: HttpReplyClient },
    { provide: REVIEW_CLIENT, useClass: HttpReviewClient },
    { provide: AI_CLIENT, useClass: HttpAiClient },
    CloudinaryPhotoStorage,
    { provide: PHOTO_STORAGE, useExisting: CloudinaryPhotoStorage },
  ],
})
export class CropReportingModule {}
