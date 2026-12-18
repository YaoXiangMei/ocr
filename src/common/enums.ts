/**
 * 枚举：把固定的取值集中定义在一处，避免代码里到处写“魔法数字/字符串”。
 * 这样写错名字时 TypeScript 会在编译阶段就提醒你。
 */

/**
 * 表示一次请求在“业务上”是成功还是失败。
 * 注意：HTTP 状态码永远是 200，真正的成败看响应体里的 status 字段。
 */
export enum ApiStatus {
  Failure = 0, // 业务失败
  Success = 1, // 业务成功
}

/**
 * 业务错误码。失败时放在响应体的 data.code 里，方便调用方按类型处理错误。
 */
export enum ErrorCode {
  InvalidFile = 'INVALID_FILE', // 文件缺失、类型不支持、PDF 解析失败等
  InvalidSchema = 'INVALID_SCHEMA', // 模板或自定义 schema 不合法
  InvalidPage = 'INVALID_PAGE', // page 参数不是正整数或超出 PDF 页数
  ModelError = 'MODEL_ERROR', // 调用大模型失败、超时、返回空结果
  FileTooLarge = 'FILE_TOO_LARGE', // 上传文件超过大小上限
  RequestError = 'REQUEST_ERROR', // 其他 4xx 请求错误（例如访问了不存在的路由）
  InternalError = 'INTERNAL_ERROR', // 程序内部未预料到的错误
}
