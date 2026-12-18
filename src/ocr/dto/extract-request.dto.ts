import { AllowedMimeType } from '../enums';

/**
 * 这个文件描述“请求长什么样”，以及校验相关的小工具。
 */

/**
 * 表单字段（multipart 表单里除了文件以外的文本字段）。
 * 全都是可选的，因为调用方可能传 template，也可能传 schema，也可能都不传。
 */
export interface ExtractRequestBody {
  template?: string; // 内置模板名，比如 materialRequisition
  schema?: string; // 自定义 JSON Schema（注意：从表单传来时是字符串）
  page?: string; // 只处理 PDF 的第几页，传过来也是字符串
}

/**
 * 上传文件的精简信息。这里只保留业务需要的四个属性，
 * 而不是直接用 Express 的大对象，方便测试和阅读。
 */
export interface UploadedFileLike {
  originalname: string; // 原始文件名
  mimetype: string; // 文件类型，例如 image/png
  size: number; // 文件大小（字节）
  buffer: Buffer; // 文件内容（已经读进内存）
}

/**
 * 一次抽取请求需要的全部输入：文件 + 表单字段。
 */
export interface ExtractRequest {
  file: UploadedFileLike | undefined; // 文件可能没传，所以允许是 undefined
  body: ExtractRequestBody;
}

/**
 * 允许的 MIME 类型列表，直接从枚举生成，避免再手写一遍字符串数组。
 */
export const ALLOWED_MIME_TYPES: readonly AllowedMimeType[] =
  Object.values(AllowedMimeType);

/**
 * 判断一个字符串是不是允许的 MIME 类型。
 * 末尾的 `value is AllowedMimeType` 是类型守卫：返回 true 时 TS 会认为它就是枚举类型。
 */
export function isAllowedMimeType(value: string): value is AllowedMimeType {
  return (ALLOWED_MIME_TYPES as readonly string[]).includes(value);
}
