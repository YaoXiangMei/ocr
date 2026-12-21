import { Controller, Get } from '@nestjs/common';
import { type ApiSuccessResponse, SUCCESS_MESSAGE } from '../common/errors';
import { ApiStatus } from '../common/enums';
import { HealthStatus } from './enums';
import type { HealthResponseData } from './types';

/**
 * 健康检查控制器：用来确认服务进程是否在正常运行。
 * 加上全局前缀 /api 后，路由是 GET /api/health。
 */
@Controller('health')
export class HealthController {
  @Get()
  check(): ApiSuccessResponse<HealthResponseData> {
    return {
      status: ApiStatus.Success,
      msg: SUCCESS_MESSAGE,
      data: {
        status: HealthStatus.Ok,
        uptime: process.uptime(),
      },
    };
  }
}
