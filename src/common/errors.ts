import { ApiStatus, ErrorCode } from './enums';

/**
 * 这个文件定义了接口统一响应体的形状，以及项目自己的错误类。
 */

/**
 * 失败响应里 data 字段的结构：
 * - code：业务错误码（枚举值）
 * - details：可选的补充信息，比如允许的 MIME 列表、原因等
 */
export interface ApiErrorData {
  code: ErrorCode;
  details?: Record<string, unknown>;
}

/**
 * 失败时的完整响应体：{ status: 0, msg: "错误说明", data: { code, details? } }
 */
export interface ApiErrorResponse {
  status: ApiStatus.Failure;
  msg: string;
  data: ApiErrorData;
}

/**
 * 成功时的完整响应体：{ status: 1, msg: "success", data: 具体数据 }
 * <T> 是泛型，表示 data 可以是任意类型，由使用的地方决定。
 */
export interface ApiSuccessResponse<T> {
  status: ApiStatus.Success;
  msg: string;
  data: T;
}

// 成功响应里固定的提示文字
export const SUCCESS_MESSAGE = 'success';

/**
 * 项目自定义的“业务错误”类。
 * 只要在代码里 throw new AppError(...)，全局异常过滤器就会把它转成标准失败响应。
 * 继承自内置的 Error，所以它保留普通错误的 message 和堆栈信息。
 */
export class AppError extends Error {
  constructor(
    // 错误码：告诉调用方属于哪类错误（例如 INVALID_FILE）
    public readonly code: ErrorCode,
    // 错误说明文字：会出现在响应体的 msg 字段里
    message: string,
    // 额外细节：会放在响应体的 data.details 里（可选）
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = AppError.name;
  }
}
