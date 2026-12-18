import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiStatus, ErrorCode } from './enums';
import { type ApiErrorResponse, AppError } from './errors';

// Multer（上传文件的中间件库）超过大小限制时会抛出 code 为 LIMIT_FILE_SIZE 的错误。
// 这是第三方库约定的固定字符串，所以单独定义成常量，不算业务枚举。
const MULTER_LIMIT_FILE_SIZE = 'LIMIT_FILE_SIZE';
// 发生内部错误时统一对外显示的提示（不暴露真实堆栈等敏感信息）
const INTERNAL_ERROR_MESSAGE = 'Internal server error';

/**
 * 判断一个异常是不是 Multer 的“文件太大”错误。
 * 写法解释：错误对象上有一个 code 属性，且值等于 LIMIT_FILE_SIZE 时返回 true。
 * 后面的 `: exception is Error` 是 TypeScript 的类型守卫，告诉编译器“如果返回 true，这个变量就是 Error 类型”。
 */
function isLimitFileSizeError(exception: unknown): exception is Error {
  return (
    typeof exception === 'object' &&
    exception !== null &&
    'code' in exception &&
    (exception as { code?: unknown }).code === MULTER_LIMIT_FILE_SIZE
  );
}

/**
 * NestJS 内置的 HttpException（比如 404 找不到路由）里可能存着 message 字段。
 * 这个函数把各种可能的形式统一取成一个字符串，方便放进响应体的 msg。
 */
function extractHttpMessage(exception: HttpException): string {
  const payload = exception.getResponse();
  // 情况 1：payload 本身就是字符串
  if (typeof payload === 'string') {
    return payload;
  }
  // 情况 2：payload 是对象且带 message 属性
  if (typeof payload === 'object' && payload !== null && 'message' in payload) {
    const message = (payload as { message?: unknown }).message;
    if (Array.isArray(message)) {
      return message.map(String).join('; ');
    }
    if (typeof message === 'string') {
      return message;
    }
  }
  // 兜底：直接用异常对象自带的 message
  return exception.message;
}

/**
 * 全局异常过滤器：捕获程序里所有没被处理的错误，统一改写成标准失败响应。
 *
 * 为什么要有它？
 * - NestJS 默认出错时会返回 4xx/5xx 的 HTTP 状态码；
 * - 但本项目约定：HTTP 状态码永远返回 200，成功/失败看响应体里的 status。
 * 这个类在应用启动时通过 AppModule 的 APP_FILTER 注册，全局生效。
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  // 用来往控制台/日志文件打印日志
  private readonly logger = new Logger(AllExceptionsFilter.name);

  /**
   * 每当有异常冒泡上来，NestJS 就会调用这个方法。
   * @param exception 抛出来的错误对象（类型未知，所以是 unknown）
   * @param host 提供当前请求/响应对象的信息，用来拿到 response 并发送内容
   */
  catch(exception: unknown, host: ArgumentsHost): void {
    // 从 host 里取出 HTTP 响应对象（就是 Express 的 res）
    const response = host.switchToHttp().getResponse<Response>();
    // 把任意异常转换成本项目定义的失败响应体
    const body = this.toErrorBody(exception);

    // 记录日志：内部错误打 error（带堆栈），其他业务错误打 warn（只打错误码和提示）
    if (body.data.code === ErrorCode.InternalError) {
      const stack =
        exception instanceof Error ? exception.stack : String(exception);
      this.logger.error(`Unhandled error: ${stack}`);
    } else {
      this.logger.warn(`[${body.data.code}] ${body.msg}`);
    }

    // 约定：HTTP 状态码无论成功或失败都固定返回 200，业务结果由 body.status 表达
    response.status(HttpStatus.OK).json(body);
  }

  /**
   * 把各种类型的异常“翻译”成统一的失败响应体。
   */
  private toErrorBody(exception: unknown): ApiErrorResponse {
    // 情况 1：我们主动抛出的业务错误（AppError），信息最完整
    if (exception instanceof AppError) {
      return {
        status: ApiStatus.Failure,
        msg: exception.message,
        data: {
          code: exception.code,
          // 有 details 才加到对象里；没有就不加这个字段
          ...(exception.details ? { details: exception.details } : {}),
        },
      };
    }

    // 情况 2：上传的文件超过大小限制
    if (isLimitFileSizeError(exception)) {
      return {
        status: ApiStatus.Failure,
        msg: exception.message,
        data: { code: ErrorCode.FileTooLarge },
      };
    }

    // 情况 3：NestJS 框架自己抛出的 HTTP 异常（比如 404、400 等）
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      // 5xx 属于服务器内部问题，对外统一显示 Internal server error，避免泄露内部细节
      if (statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
        return {
          status: ApiStatus.Failure,
          msg: INTERNAL_ERROR_MESSAGE,
          data: { code: ErrorCode.InternalError },
        };
      }
      // 4xx 属于请求方的问题，例如访问了不存在的路由
      return {
        status: ApiStatus.Failure,
        msg: extractHttpMessage(exception),
        data: {
          code: ErrorCode.RequestError,
          details: { statusCode },
        },
      };
    }

    // 情况 4：其他未知异常，一律当作内部错误处理
    return {
      status: ApiStatus.Failure,
      msg: INTERNAL_ERROR_MESSAGE,
      data: { code: ErrorCode.InternalError },
    };
  }
}
