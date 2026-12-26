import type {
  CropPhotoData,
  RawAiPrediction,
} from '../../domain/assessment.types';

export const AI_VISION_PROVIDER = Symbol('AI_VISION_PROVIDER');

export interface AnalyzeCropPhotoInput {
  caseId: string;
  cropId: string;
  photo: CropPhotoData;
}

/**
 * Output port for AI crop-image inference providers.
 * Implementations adapt vendor-specific APIs without leaking vendor types into domain/application.
 */
export interface AiVisionProviderPort {
  readonly providerName: string;
  readonly modelName: string;
  analyzeCropPhoto(input: AnalyzeCropPhotoInput): Promise<RawAiPrediction>;
}
