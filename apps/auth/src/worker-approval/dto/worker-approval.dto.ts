import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
} from 'class-validator';

const NOT_BLANK = /\S/;

/**
 * Body of POST /v1/internal/worker-approvals/{userId}/approve (CR-011).
 * Internal only; never sent by the mobile app.
 */
export class ApproveWorkerDto {
  /**
   * Woredas to assign. Omitted or empty = the woreda the worker asked for
   * at sign-up (requested_woreda_id).
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('4', { each: true, message: 'Choose a woreda.' })
  woredaIds?: string[];

  /** Office-issued staff ID, recorded on approval. Optional. */
  @IsOptional()
  @IsString()
  @Length(1, 64)
  @Matches(NOT_BLANK, { message: 'Enter a staff ID.' })
  staffId?: string;
}

/** Body of POST /v1/internal/worker-approvals/{userId}/reject (CR-011). */
export class RejectWorkerDto {
  /**
   * Office note for the decision. Accepted for the caller's own records;
   * it is NOT stored and never shown to the worker in this slice
   * (see docs/features/worker-approval.md).
   */
  @IsOptional()
  @IsString()
  @Length(1, 500)
  reason?: string;
}
