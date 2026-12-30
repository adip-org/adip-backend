import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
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
import { CurrentUser, JwtAuthGuard, Roles, type AuthUser } from '@app/common';
import { CropService } from './crop.service';
import {
  AssignedLocationsDto,
  CaseDto,
  CaseInputDto,
  CasePageDto,
  LookupPageDto,
  UpdateCaseDto,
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

  /** GET /v1/admin-areas/assigned: authenticated user's permitted region › zone › woreda */
  @Get('admin-areas/assigned')
  @Roles('farmer', 'extension_worker')
  @ApiOkResponse({ type: AssignedLocationsDto })
  getAssignedLocations(
    @CurrentUser() user: AuthUser,
  ): Promise<AssignedLocationsDto> {
    return this.crops.getAssignedLocations(user);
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

  /** POST /v1/cases: create a new crop report */
  @Post('cases')
  @HttpCode(HttpStatus.CREATED)
  @Roles('farmer')
  @ApiOkResponse({ type: CaseDto })
  createCase(
    @CurrentUser() user: AuthUser,
    @Body() body: CaseInputDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<CaseDto> {
    return this.crops.createCase(user, body, idempotencyKey);
  }

  /** PUT /v1/cases/{caseId}: update an existing crop report */
  @Put('cases/:caseId')
  @Roles('farmer')
  @ApiOkResponse({ type: CaseDto })
  replaceCase(
    @Param('caseId', new ParseUUIDPipe({ version: '4' })) caseId: string,
    @CurrentUser() user: AuthUser,
    @Body() body: CaseInputDto,
  ): Promise<CaseDto> {
    return this.crops.updateCase(caseId, user, body);
  }

  /** PATCH /v1/cases/{caseId}: partially update an existing crop report */
  @Patch('cases/:caseId')
  @Roles('farmer')
  @ApiOkResponse({ type: CaseDto })
  updateCase(
    @Param('caseId', new ParseUUIDPipe({ version: '4' })) caseId: string,
    @CurrentUser() user: AuthUser,
    @Body() body: UpdateCaseDto,
  ): Promise<CaseDto> {
    return this.crops.updateCase(caseId, user, body);
  }

  /**
   * DELETE /v1/cases/{caseId}: farmer deletes their report (CR-007).
   * Only before an extension worker opens the referral; 409 after that.
   * The referral (if any) is cancelled in expert-review first.
   */
  @Delete('cases/:caseId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Roles('farmer')
  async deleteCase(
    @Param('caseId', new ParseUUIDPipe({ version: '4' })) caseId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    await this.crops.deleteCase(caseId, user);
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
