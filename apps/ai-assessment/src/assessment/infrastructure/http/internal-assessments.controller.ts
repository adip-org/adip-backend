import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AllowedCallers, ServiceTokenGuard } from '@app/common';
import { AssessCropUseCase } from '../../application/use-cases/assess-crop.use-case';
import { AssessmentDto, AssessmentRequestDto } from './dto/assessment.dto';

@ApiTags('ai-assessment')
@UseGuards(ServiceTokenGuard)
@Controller('internal')
export class InternalAssessmentsController {
  constructor(private readonly assessCrop: AssessCropUseCase) {}

  /** POST /v1/internal/assessments */
  @Post('assessments')
  @HttpCode(HttpStatus.OK)
  @AllowedCallers('crop-reporting')
  @ApiOkResponse({ type: AssessmentDto })
  assess(@Body() body: AssessmentRequestDto): Promise<AssessmentDto> {
    return this.assessCrop.execute({
      attemptId: body.attemptId,
      caseId: body.caseId,
      photoId: body.photoId,
      cropId: body.cropId,
    });
  }
}
