import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AllowedCallers, ServiceTokenGuard } from '@app/common';
import { ReplyDto } from './dto/worker.dto';
import { WorkerService } from './worker.service';

/** GET /v1/internal/replies/{replyId} — crop reporting reads the stored reply. */
@ApiTags('expert-review-internal')
@Controller('internal/replies')
@UseGuards(ServiceTokenGuard)
@AllowedCallers('crop-reporting')
export class InternalReplyController {
  constructor(private readonly worker: WorkerService) {}

  @Get(':replyId')
  @ApiOkResponse({ type: ReplyDto })
  getReply(
    @Param('replyId', new ParseUUIDPipe({ version: '4' })) replyId: string,
  ): Promise<ReplyDto> {
    return this.worker.getInternalReply(replyId);
  }
}
