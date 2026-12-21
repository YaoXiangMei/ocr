import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';

/**
 * 健康检查模块：组装健康检查控制器。
 */
@Module({
  controllers: [HealthController],
})
export class HealthModule {}
