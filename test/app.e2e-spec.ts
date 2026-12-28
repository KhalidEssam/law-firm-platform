import { configureHttp } from '../src/configure-http';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider('IWhatsAppService')
      .useValue({})
      .compile();

    app = moduleFixture.createNestApplication({ rawBody: true });
    configureHttp(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });
  it('requires authentication for GET /', () => {
    return request(app.getHttpServer()).get('/').expect(401);
  });
});
