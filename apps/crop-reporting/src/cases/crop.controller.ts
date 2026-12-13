import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import {
  CurrentUser,
  JwtAuthGuard,
  Roles,
  type AuthUser,
} from '@app/common';
import { CropService } from './crop.service';
import {
  CaseDto,
  CaseInputDto,
  CasePageDto,
  LookupPageDto,
} from './dto/crop.dto';
import { MAX_PHOTO_BYTES } from './photo-storage';

@ApiTags('crop-reporting')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class CropController {
  constructor(private readonly crops: CropService) {}

  /** GET /v1/admin-areas */
  @Get('admin-areas')
  @ApiOkResponse({ type: LookupPageDto })
  listAdminAreas(
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ): Promise<LookupPageDto> {
    return this.crops.listAdminAreas(cursor, limit ? Number(limit) : undefined);
  }

  /** GET /v1/crops */
  @Get('crops')
  @ApiOkResponse({ type: LookupPageDto })
  listCrops(
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ): Promise<LookupPageDto> {
    return this.crops.listCrops(cursor, limit ? Number(limit) : undefined);
  }

  /** PUT /v1/cases/{caseId} */
  @Put('cases/:caseId')
  @Roles('farmer')
  @ApiOkResponse({ type: CaseDto })
  saveCase(
    @Param('caseId', new ParseUUIDPipe({ version: '4' })) caseId: string,
    @CurrentUser() user: AuthUser,
    @Body() body: CaseInputDto,
  ): Promise<CaseDto> {
    return this.crops.saveCase(caseId, user, body);
  }

  /** GET /v1/cases */
  @Get('cases')
  @Roles('farmer')
  @ApiOkResponse({ type: CasePageDto })
  listCases(
    @CurrentUser() user: AuthUser,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ): Promise<CasePageDto> {
    return this.crops.listCases(
      user,
      cursor,
      limit ? Number(limit) : undefined,
    );
  }

  /** GET /v1/cases/{caseId} */
  @Get('cases/:caseId')
  @Roles('farmer')
  @ApiOkResponse({ type: CaseDto })
  getCase(
    @Param('caseId', new ParseUUIDPipe({ version: '4' })) caseId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<CaseDto> {
    return this.crops.getCase(caseId, user);
  }

  /** POST /v1/cases/{caseId}/photos */
  @Post('cases/:caseId/photos')
  @HttpCode(HttpStatus.OK)
  @Roles('farmer')
  @ApiConsumes('multipart/form-data')
  @ApiOkResponse({ type: CaseDto })
  @UseInterceptors(
    FileInterceptor('photo', {
      limits: { fileSize: MAX_PHOTO_BYTES + 1024 },
    }),
  )
  uploadPhoto(
    @Param('caseId', new ParseUUIDPipe({ version: '4' })) caseId: string,
    @CurrentUser() user: AuthUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<CaseDto> {
    return this.crops.uploadPhoto(
      caseId,
      user,
      idempotencyKey,
      file?.buffer ?? Buffer.alloc(0),
    );
  }

  /** GET /v1/cases/{caseId}/photos/{photoId} */
  @Get('cases/:caseId/photos/:photoId')
  @Roles('farmer', 'extension_worker')
  async getPhoto(
    @Param('caseId', new ParseUUIDPipe({ version: '4' })) caseId: string,
    @Param('photoId', new ParseUUIDPipe({ version: '4' })) photoId: string,
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, mime } = await this.crops.getPhotoForUser(
      caseId,
      photoId,
      user,
    );
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buffer);
  }

  /** POST /v1/cases/{caseId}/refer */
  @Post('cases/:caseId/refer')
  @HttpCode(HttpStatus.OK)
  @Roles('farmer')
  @ApiOkResponse({ type: CaseDto })
  referCase(
    @Param('caseId', new ParseUUIDPipe({ version: '4' })) caseId: string,
    @CurrentUser() user: AuthUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<CaseDto> {
    return this.crops.referCase(caseId, user, idempotencyKey);
  }
}
