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
import { AssessmentsService } from './assessments.service';
import { AssessmentDto, AssessmentRequestDto } from './dto/assessment.dto';

/**
 * Internal-only assessment endpoint (never exposed to clients).
 * Only crop-reporting may call this route using its X-Service-Token.
 */
@ApiTags('ai-assessment-internal')
@UseGuards(ServiceTokenGuard)
@Controller('internal')
export class AssessmentsController {
  constructor(private readonly assessments: AssessmentsService) {}

  /** POST /v1/internal/assessments */
  @Post('assessments')
  @HttpCode(HttpStatus.OK)
  @AllowedCallers('crop-reporting')
  @ApiOkResponse({ type: AssessmentDto })
  assess(@Body() body: AssessmentRequestDto): Promise<AssessmentDto> {
    return this.assessments.assess(body);
  }
}
