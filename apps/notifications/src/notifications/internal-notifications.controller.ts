import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { AllowedCallers, ServiceTokenGuard } from '@app/common';
import { WorkerRepliedEventDto } from './dto/worker-replied-event.dto';
import { NotificationsService } from './notifications.service';

@ApiExcludeController()
@Controller('internal/events/worker-replied')
@UseGuards(ServiceTokenGuard)
export class InternalNotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  /** POST /v1/internal/events/worker-replied */
  @Post()
  @HttpCode(HttpStatus.NO_CONTENT)
  @AllowedCallers('expert-review')
  async workerReplied(@Body() event: WorkerRepliedEventDto): Promise<void> {
    await this.notificationsService.processWorkerReplied(event);
  }
}
