import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import {
  DEFAULT_MAX_FILE_SIZE_MB,
  EnvKey,
  readNumberConfig,
} from '../config/env';
import { OcrAgentFactory } from './agent/ocr-agent.factory';
import { OcrController } from './ocr.controller';
import { OcrService } from './ocr.service';
import { PdfRenderer } from './pdf/pdf-renderer';

/**
 * OCR 模块：把处理 /api/ocr/extract 请求相关的类组装在一起。
 * - controllers：对外提供 HTTP 接口的类
 * - providers：内部服务类，可以被控制器注入使用
 * - imports：这个模块需要用到的其他模块
 */
@Module({
  imports: [
    // 配置文件上传中间件 Multer 的行为。
    // registerAsync 表示可以异步读取配置（这里等 ConfigService 就绪后再算大小上限）。
    MulterModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        // 文件存到内存里（Buffer），不写磁盘；请求结束就释放
        storage: memoryStorage(),
        limits: {
          // 单个文件大小上限：配置的 MB 数 × 1024 × 1024 得到字节数
          fileSize:
            readNumberConfig(
              config,
              EnvKey.MaxFileSizeMb,
              DEFAULT_MAX_FILE_SIZE_MB,
            ) *
            1024 *
            1024,
          // 一次请求最多允许 1 个文件
          files: 1,
        },
      }),
    }),
  ],
  controllers: [OcrController],
  providers: [OcrService, PdfRenderer, OcrAgentFactory],
})
export class OcrModule {}
