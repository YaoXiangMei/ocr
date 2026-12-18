/**
 * OCR 业务用到的枚举（固定取值）。
 */

/**
 * 内置模板名称。当前只有一个“领料单”模板。
 */
export enum TemplateName {
  MaterialRequisition = 'materialRequisition',
}

/**
 * 允许上传的文件类型（MIME 类型）。
 * 例如 image/png 表示 PNG 图片，application/pdf 表示 PDF 文件。
 */
export enum AllowedMimeType {
  Png = 'image/png',
  Jpeg = 'image/jpeg',
  Webp = 'image/webp',
  Pdf = 'application/pdf',
}

/**
 * 输入文件属于哪种类型。
 */
export enum SourceKind {
  Image = 'image',
  Pdf = 'pdf',
}

/**
 * 调用大模型失败的具体原因，会放在错误响应的 data.details.reason 里。
 */
export enum ModelErrorReason {
  Timeout = 'timeout', // 超时
  ProviderError = 'provider_error', // 模型服务商返回报错
  EmptyStructuredResponse = 'empty_structured_response', // 模型没有返回结构化结果
}

/**
 * 让模型“重新观察”页面时选择的区域。
 */
export enum InspectAspect {
  Header = 'header', // 页面顶部
  Items = 'items', // 中部明细表
  Footer = 'footer', // 底部签名区
}

/**
 * PDF 渲染成图片时的输出格式。
 */
export enum PdfImageFormat {
  Png = 'png',
}
