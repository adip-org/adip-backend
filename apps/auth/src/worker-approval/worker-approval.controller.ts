import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { AllowedCallers, ServiceTokenGuard } from '@app/common';
import { ApproveWorkerDto, RejectWorkerDto } from './dto/worker-approval.dto';
import {
  WorkerApprovalService,
  type ApprovalResult,
  type PendingWorkerView,
  type RejectionResult,
} from './worker-approval.service';

/**
 * Worker approval for the office (D8 / CR-011). Internal only: the caller
 * must present the `admin-console` service credential
 * (X-Service-Token matching the `admin-console:<secret>` entry the
 * operator adds to auth's INTERNAL_SERVICE_CREDENTIALS). No admin user
 * role exists yet, and the mobile app can never call these routes.
 * Without that credential configured, every call fails closed (401).
 */
@ApiExcludeController()
@Controller('internal/worker-approvals')
@UseGuards(ServiceTokenGuard)
@AllowedCallers('admin-console')
export class WorkerApprovalController {
  constructor(private readonly approvals: WorkerApprovalService) {}

  /** GET /v1/internal/worker-approvals: pending workers, oldest first. */
  @Get()
  listPending(): Promise<{ items: PendingWorkerView[] }> {
    return this.approvals.listPending();
  }

  /** POST /v1/internal/worker-approvals/{userId}/approve */
  @Post(':userId/approve')
  approve(
    @Param('userId', new ParseUUIDPipe({ version: '4' })) userId: string,
    @Body() body: ApproveWorkerDto,
  ): Promise<ApprovalResult> {
    return this.approvals.approve(userId, body);
  }

  /** POST /v1/internal/worker-approvals/{userId}/reject */
  @Post(':userId/reject')
  reject(
    @Param('userId', new ParseUUIDPipe({ version: '4' })) userId: string,
    // Accepted and validated, deliberately not stored in this slice.
    @Body() body: RejectWorkerDto,
  ): Promise<RejectionResult> {
    void body;
    return this.approvals.reject(userId);
  }
}
