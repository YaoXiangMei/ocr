import type { HealthStatus } from './enums';

/**
 * 健康检查接口成功响应里 data 字段的结构。
 * - status：健康状态（目前只有 ok）
 * - uptime：Node 进程已运行的秒数
 */
export interface HealthResponseData {
  status: HealthStatus;
  uptime: number;
}
