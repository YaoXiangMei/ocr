import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { validateEnv } from './config/env';
import { OcrModule } from './ocr/ocr.module';
import { HealthModule } from './health/health.module';

/**
 * 根模块：NestJS 应用的“总装配车间”。
 * 它负责把配置模块、业务模块（OCR）和全局异常过滤器组装起来。
 */
@Module({
  imports: [
    // 加载 .env 环境变量；isGlobal: true 表示其他模块不用再单独 import 就能注入 ConfigService
    // validate: validateEnv 会在启动时检查必需的环境变量有没有填，缺失就直接报错、不启动
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    // 健康检查模块：包含 GET /api/health 接口
    HealthModule,
    // 业务模块：包含 /api/ocr/extract 接口
    OcrModule,
  ],
  // 注册全局异常过滤器。这样任何地方抛出的错误都会被它统一转换成 { status: 0, msg, data } 格式
  providers: [{ provide: APP_FILTER, useClass: AllExceptionsFilter }],
})
export class AppModule {}
