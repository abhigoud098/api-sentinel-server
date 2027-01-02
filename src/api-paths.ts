import { INestApplication, RequestMethod } from '@nestjs/common';

export const API_PREFIX = 'api/v1';
export const API_PATH = '/' + API_PREFIX;
export const AUTH_PATH = API_PATH + '/auth';

export function configureApiRoutes(app: INestApplication) {
  app.setGlobalPrefix(API_PREFIX, {
    exclude: [
      { path: 'health', method: RequestMethod.GET },
      { path: 'ready', method: RequestMethod.GET },
    ],
  });
}
