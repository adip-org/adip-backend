import type { CropPhotoData } from '../../domain/assessment.types';

export const CROP_PHOTO_PORT = Symbol('CROP_PHOTO_PORT');

export interface FetchCropPhotoInput {
  caseId: string;
  photoId: string;
  attemptId: string;
}

/**
 * Output port for fetching authorized crop case photos from crop-reporting.
 */
export interface CropPhotoPort {
  getAuthorizedPhoto(input: FetchCropPhotoInput): Promise<CropPhotoData>;
}
