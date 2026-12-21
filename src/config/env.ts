import type { ConfigService } from '@nestjs/config';

/**
 * 这个文件集中管理“环境变量”（也就是 .env 文件里的配置项）。
 * 把变量名写成枚举，可以避免代码里手写字符串拼错。
 */

/**
 * 所有支持的环境变量名称。
 * 等号右边的字符串要和 .env 文件里的键名完全一致。
 */
export enum EnvKey {
  Port = 'PORT',
  LlmBaseUrl = 'LLM_BASE_URL',
  LlmApiKey = 'LLM_API_KEY',
  LlmModel = 'LLM_MODEL',
  LlmTimeoutMs = 'LLM_TIMEOUT_MS',
  MaxFileSizeMb = 'MAX_FILE_SIZE_MB',
  MaxPdfPages = 'MAX_PDF_PAGES',
  OcrPdfScale = 'OCR_PDF_SCALE',
  OcrPageConcurrency = 'OCR_PAGE_CONCURRENCY',
}

/**
 * 这些环境变量是“必须填写”的，缺一个程序就启动不起来。
 * `as const` 让数组内容变成只读，TypeScript 能推送出每个元素的具体值。
 */
export const REQUIRED_ENV_KEYS = [
  EnvKey.LlmBaseUrl,
  EnvKey.LlmApiKey,
  EnvKey.LlmModel,
] as const;

// 下面都是环境变量没填时的默认值
export const DEFAULT_PORT = 3000;
export const DEFAULT_LLM_TIMEOUT_MS = 60000; // 大模型调用超时时间：60 秒
export const DEFAULT_MAX_FILE_SIZE_MB = 10; // 上传文件最大 10MB
export const DEFAULT_MAX_PDF_PAGES = 5; // PDF 最多处理 5 页
export const DEFAULT_OCR_PDF_SCALE = 3; // PDF 渲染成图片的放大倍数（3 倍让手写小字更清晰）
export const DEFAULT_OCR_PAGE_CONCURRENCY = 1; // 多页 PDF 同时处理几页（1 表示逐页串行）

/**
 * 启动时调用：检查必需的环境变量是否都填写了。
 * 如果缺失或是空白，直接抛出错误，让程序启动失败并打印清晰提示。
 */
export function validateEnv(
  config: Record<string, unknown>,
): Record<string, unknown> {
  for (const key of REQUIRED_ENV_KEYS) {
    const value = config[key];
    if (typeof value !== 'string' || value.trim() === '') {
      throw new Error(`Missing required environment variable: ${key}`);
    }
  }
  // 校验通过，原样返回配置对象（NestJS 要求 validate 函数返回配置）
  return config;
}

/**
 * 读取一个“数字类型”的环境变量。
 * @param config ConfigService，用来读取环境变量
 * @param key 变量名
 * @param fallback 如果没配置，就用这个默认值
 */
export function readNumberConfig(
  config: ConfigService,
  key: EnvKey,
  fallback: number,
): number {
  const raw = config.get<string | number>(key);
  // 没配置或配置为空字符串，返回默认值
  if (raw === undefined || raw === '') {
    return fallback;
  }
  // 环境变量读出来都是字符串，需要转成数字
  const value = Number(raw);
  // 不是有效数字，或者是 0/负数，就认为配置写错了，直接报错
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Invalid numeric environment variable: ${key}`);
  }
  return value;
}

/**
 * 读取一个“字符串类型”的环境变量，必须是非空的。
 */
export function readStringConfig(config: ConfigService, key: EnvKey): string {
  const value = config.get<string>(key);
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}
