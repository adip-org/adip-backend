import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AllowedCallers, ServiceTokenGuard } from '@app/common';
import { CropService } from './crop.service';
import { CaseDto, CasePageDto, WorkerRepliedDto } from './dto/crop.dto';

@ApiTags('crop-reporting-internal')
@UseGuards(ServiceTokenGuard)
@Controller('internal')
export class InternalCropController {
  constructor(private readonly crops: CropService) {}

  /** GET /v1/internal/cases/{caseId} */
  @Get('cases/:caseId')
  @AllowedCallers('expert-review')
  @ApiOkResponse({ type: CaseDto })
  getCase(
    @Param('caseId', new ParseUUIDPipe({ version: '4' })) caseId: string,
    @Query('actorId') actorId: string,
  ): Promise<CaseDto> {
    return this.crops.getCaseInternal(caseId, actorId);
  }

  /** GET /v1/internal/cases/{caseId}/photos/{photoId} */
  @Get('cases/:caseId/photos/:photoId')
  @AllowedCallers('ai-assessment', 'expert-review')
  async getPhoto(
    @Param('caseId', new ParseUUIDPipe({ version: '4' })) caseId: string,
    @Param('photoId', new ParseUUIDPipe({ version: '4' })) photoId: string,
    @Query('actorId') actorId: string | undefined,
    @Query('attemptId') attemptId: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, mime } = await this.crops.getPhotoInternal(
      caseId,
      photoId,
      { actorId, attemptId },
    );
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buffer);
  }

  /** GET /v1/internal/cases */
  @Get('cases')
  @AllowedCallers('report-management')
  @ApiOkResponse({ type: CasePageDto })
  listCases(
    @Query('actorId') actorId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('status') status?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ): Promise<CasePageDto> {
    return this.crops.listCasesInternal({
      actorId,
      from,
      to,
      status,
      cursor,
      limit: limit ? Number(limit) : undefined,
    });
  }

  /** POST /v1/internal/events/worker-replied */
  @Post('events/worker-replied')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AllowedCallers('expert-review')
  workerReplied(@Body() event: WorkerRepliedDto): Promise<void> {
    return this.crops.handleWorkerReplied(event);
  }
}
