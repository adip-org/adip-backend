import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser, JwtAuthGuard, Roles, type AuthUser } from '@app/common';
import {
  ReportCasesQueryDto,
  ReportFilterQueryDto,
  ReportRowPageDto,
  SummaryDto,
} from './dto/report.dto';
import { ReportsService } from './reports.service';

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@ApiTags('report-management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Roles('extension_worker')
@Controller('worker/reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** GET /v1/worker/reports/cases */
  @Get('cases')
  @ApiOkResponse({ type: ReportRowPageDto })
  listCases(
    @CurrentUser() user: AuthUser,
    @Query() query: ReportCasesQueryDto,
  ): Promise<ReportRowPageDto> {
    return this.reports.listCases(user, query);
  }

  /** GET /v1/worker/reports/summary */
  @Get('summary')
  @ApiOkResponse({ type: SummaryDto })
  getSummary(
    @CurrentUser() user: AuthUser,
    @Query() query: ReportFilterQueryDto,
  ): Promise<SummaryDto> {
    return this.reports.getSummary(user, query);
  }

  /** GET /v1/worker/reports/export */
  @Get('export')
  @ApiProduces(XLSX_MIME)
  async exportExcel(
    @CurrentUser() user: AuthUser,
    @Query() query: ReportFilterQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, filename } = await this.reports.exportExcel(user, query);
    res.setHeader('Content-Type', XLSX_MIME);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buffer);
  }
}
