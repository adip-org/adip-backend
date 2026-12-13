import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AppError } from './app-errors';

export interface ErrorEnvelope {
  statusCode: number;
  code: string;
  message: string;
  fieldErrors?: Record<string, string[]>;
  requestId: string;
}

const CODES: Record<number, string> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  429: 'RATE_LIMITED',
  503: 'SERVICE_UNAVAILABLE',
};

const MESSAGES: Record<number, string> = {
  400: 'Check the highlighted fields.',
  401: 'Sign in again.',
  403: 'You do not have access to this action.',
  404: 'Not found.',
  409: 'This conflicts with the current state.',
  413: 'The request is too large.',
  415: 'This file type is not supported.',
  429: 'Too many attempts. Try again shortly.',
  503: 'Service unavailable. Try again.',
};

/** Maps every error to `{statusCode, code, message, fieldErrors?, requestId}`. */
@Catch()
export class ErrorEnvelopeFilter implements ExceptionFilter {
  private readonly logger = new Logger('Error');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request & { requestId?: string }>();
    const res = http.getResponse<Response>();
    const requestId = req.requestId ?? 'unknown';

    const body = this.toEnvelope(exception, requestId);
    if (body.statusCode >= 500) {
      // Log only safe identifiers: no bodies, tokens or user data.
      const name = exception instanceof Error ? exception.name : 'Unknown';
      this.logger.error(
        `rid=${requestId} ${req.method} ${(req.route as { path?: string } | undefined)?.path ?? ''} ${name}`,
      );
    }
    res.status(body.statusCode).json(body);
  }

  private toEnvelope(exception: unknown, requestId: string): ErrorEnvelope {
    if (exception instanceof AppError) {
      return {
        statusCode: exception.statusCode,
        code: exception.code,
        message: exception.message,
        ...(exception.fieldErrors && { fieldErrors: exception.fieldErrors }),
        requestId,
      };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      return {
        statusCode: status,
        code: CODES[status] ?? 'ERROR',
        message: MESSAGES[status] ?? 'Request failed.',
        requestId,
      };
    }
    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong. Try again.',
      requestId,
    };
  }
}
