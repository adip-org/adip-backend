import type {
  AiVisionProviderPort,
  AnalyzeCropPhotoInput,
} from '../../../application/ports/ai-vision-provider.port';
import type { RawAiPrediction } from '../../../domain/assessment.types';

/**
 * Deterministic fake adapter for automated tests (`AI_PROVIDER=fake`).
 * Not used in production configurations.
 */
export class DeterministicFakeVisionAdapter implements AiVisionProviderPort {
  readonly providerName = 'fake';
  readonly modelName: string;

  constructor(modelName: string) {
    this.modelName = modelName;
  }

  analyzeCropPhoto(input: AnalyzeCropPhotoInput): Promise<RawAiPrediction> {
    if (input.photo.bytes.byteLength < 10) {
      return Promise.resolve({
        status: 'unsupported',
        label: null,
        confidence: null,
        reason: 'Image is too small for deterministic fake analysis.',
        provider: this.providerName,
        model: this.modelName,
      });
    }

    return Promise.resolve({
      status: 'classified',
      label: 'Leaf blight',
      confidence: 0.84,
      reason: 'Deterministic test prediction.',
      provider: this.providerName,
      model: this.modelName,
    });
  }
}
