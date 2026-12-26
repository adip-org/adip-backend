import ExcelJS from 'exceljs';
import type { ReportRowDto } from './dto/report.dto';

/** Neutralizes spreadsheet formula prefixes so cell text never executes as a formula. */
export function sanitizeExcelCell(value: string): string {
  return /^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

/** Builds a deterministic, header-safe attachment filename for an XLSX export. */
export function buildReportFilename(now: Date = new Date()): string {
  const datePart = now.toISOString().slice(0, 10);
  return `FarmWise-cases-${datePart}.xlsx`;
}

/** Builds an ExcelJS workbook containing only scoped report columns (no PII or photos). */
export async function buildReportWorkbookBuffer(
  rows: readonly ReportRowDto[],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.created = new Date();
  const sheet = workbook.addWorksheet('Crop Cases', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = [
    { header: 'Case ID', key: 'caseId', width: 38 },
    { header: 'Crop', key: 'cropName', width: 22 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Created At (UTC)', key: 'createdAt', width: 26 },
    { header: 'Reply Duration (s)', key: 'replySeconds', width: 20 },
  ];
  sheet.getRow(1).font = { bold: true };

  for (const row of rows) {
    sheet.addRow({
      caseId: sanitizeExcelCell(row.caseId),
      cropName: sanitizeExcelCell(row.cropName),
      status: sanitizeExcelCell(row.status),
      createdAt: sanitizeExcelCell(row.createdAt),
      replySeconds: row.replySeconds,
    });
  }

  const out = await workbook.xlsx.writeBuffer();
  return Buffer.from(out);
}
