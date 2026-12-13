import {
  ValidationPipe,
  type ValidationError as CvError,
} from '@nestjs/common';
import { ValidationError } from './app-errors';

function collect(
  errors: CvError[],
  parent = '',
  out: Record<string, string[]> = {},
): Record<string, string[]> {
  for (const e of errors) {
    const path = parent ? `${parent}.${e.property}` : e.property;
    if (e.constraints) {
      // Constraint messages describe the rule, never the submitted value.
      out[path] = Object.values(e.constraints);
    }
    if (e.children?.length) collect(e.children, path, out);
  }
  return out;
}

/** Global pipe: whitelist + reject unknown fields + transform, with fieldErrors. */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    validationError: { target: false, value: false },
    exceptionFactory: (errors) => new ValidationError(collect(errors)),
  });
}
