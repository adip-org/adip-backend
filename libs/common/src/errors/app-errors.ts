import { HttpStatus } from '@nestjs/common';

/**
 * Typed domain errors. Services throw these; the global filter turns them into
 * the standard error envelope. Never put user input or secrets in `message`.
 */
export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  constructor(fieldErrors: Record<string, string[]>) {
    super(
      HttpStatus.BAD_REQUEST,
      'VALIDATION_ERROR',
      'Check the highlighted fields.',
      fieldErrors,
    );
  }
}

export class UnauthenticatedError extends AppError {
  constructor(code = 'UNAUTHENTICATED', message = 'Sign in again.') {
    super(HttpStatus.UNAUTHORIZED, code, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(
    message = 'You do not have access to this action.',
    code = 'FORBIDDEN',
  ) {
    super(HttpStatus.FORBIDDEN, code, message);
  }
}

/** Use for both "does not exist" and "exists but is not yours". */
export class NotFoundError extends AppError {
  constructor(message = 'Not found.') {
    super(HttpStatus.NOT_FOUND, 'NOT_FOUND', message);
  }
}

export class ConflictError extends AppError {
  constructor(
    message = 'This conflicts with the current state.',
    code = 'CONFLICT',
  ) {
    super(HttpStatus.CONFLICT, code, message);
  }
}

export class DependencyUnavailableError extends AppError {
  constructor(message = 'Service unavailable. Try again.') {
    super(HttpStatus.SERVICE_UNAVAILABLE, 'SERVICE_UNAVAILABLE', message);
  }
}
