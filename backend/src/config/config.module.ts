import { Module } from '@nestjs/common';
import { ConfigModule as NestConfigModule } from '@nestjs/config';
import configuration from './configuration.js';
import { validateS3Env } from './env.validation.js';

@Module({
  imports: [
    NestConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: process.env.AI_V2_ISOLATED_TEST === '1',
      load: [configuration],
      validate: validateS3Env,
    }),
  ],
})
export class AppConfigModule {}
