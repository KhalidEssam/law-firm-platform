import { identifierPattern } from './request-validation';
import {
  BadRequestException,
  ValidationPipe,
  type Type,
  type ArgumentMetadata,
} from '@nestjs/common';
import type { ValidationError } from 'class-validator';

// Only expose known field paths and constraint names. Unknown keys, values
// and validator messages can all contain client-supplied secrets.
function issues(errors: ValidationError[], prefix = ''): string[] {
  return errors.flatMap((error) => {
    const unknown = error.constraints?.whitelistValidation;
    const path =
      prefix + (unknown ? 'unknown field' : (error.property ?? 'input'));
    return [
      ...(error.constraints
        ? [path + ' (' + Object.keys(error.constraints).join(', ') + ')']
        : []),
      ...issues(error.children ?? [], path + '.'),
    ];
  });
}

class RequestPipe extends ValidationPipe {
  // Primitive conversion otherwise runs before explicit route pipes.
  protected transformPrimitive(value: unknown, _metadata: ArgumentMetadata) {
    return value;
  }
  async transform(value: unknown, metadata: ArgumentMetadata) {
    const target = this.expectedType ?? metadata.metatype;
    if (
      metadata.type === 'param' &&
      target === String &&
      metadata.data &&
      /^(id|[a-zA-Z]+Id)$/.test(metadata.data)
    ) {
      if (typeof value !== 'string' || !identifierPattern.test(value))
        throw new BadRequestException('Invalid identifier');
    }
    if (
      metadata.type === 'body' &&
      target &&
      target !== Array &&
      target !== Object &&
      value !== undefined &&
      (!value || typeof value !== 'object' || Array.isArray(value))
    ) {
      throw new BadRequestException('Expected a request object');
    }
    return super.transform(value, metadata);
  }
}

export function requestPipe(expectedType?: Type): ValidationPipe {
  return new RequestPipe({
    expectedType,
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
    validationError: { target: false, value: false },
    exceptionFactory: (errors) =>
      new BadRequestException(issues(errors).slice(0, 20)),
  });
}
