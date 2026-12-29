import { requestPipe } from './common/request-pipe';
import { type INestApplication } from '@nestjs/common';
import { GlobalExceptionFilter } from './common/filters/http-exception.filter';
export function configureHttp(app: INestApplication) {
  // Global Validation Pipe
  app.useGlobalPipes(requestPipe());
  // Global Exception Filter
  app.useGlobalFilters(new GlobalExceptionFilter());
}
