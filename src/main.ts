import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { DEFAULT_PORT, EnvKey, readNumberConfig } from './config/env';

/**
 * 程序入口：创建 NestJS 应用并让它开始监听端口。
 * 当你执行 `npm run start` 时，Node 会先运行这个文件。
 */
async function bootstrap() {
  // 用根模块 AppModule 创建整个应用（AppModule 里又挂载了配置模块、OCR 模块和全局异常过滤器）
  const app = await NestFactory.create(AppModule);

  // 所有模块的接口统一加 /api 前缀（例如 POST /api/ocr/extract）
  app.setGlobalPrefix('api');

  // 允许跨源访问：前端页面可能以 file:// 或其它端口打开，需要浏览器放行对 /api/ocr/extract 的请求
  app.enableCors();

  // 从应用中取出配置服务（ConfigService），后面用它读取环境变量
  const config = app.get(ConfigService);

  // 读取端口：优先用 .env 里的 PORT；没写就用默认的 3000
  const port = readNumberConfig(config, EnvKey.Port, DEFAULT_PORT);

  // 开始监听端口，之后浏览器/curl 就能访问 http://localhost:<port>
  await app.listen(port);
}

// 启动应用。函数本身是 async 的，调用时用 void 表示“我知道它返回 Promise，这里不需要结果”
void bootstrap();
