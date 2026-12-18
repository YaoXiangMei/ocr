import type * as z from 'zod';
import type { AllowedMimeType } from './enums';

/**
 * 这个文件定义了 OCR 模块内部和接口用到的类型（TypeScript 的 interface/type）。
 */

/**
 * 抽取字段的定义，本质上是一个 zod 对象 schema。
 * zod 是一个校验库，用它描述“结果应该长什么样”。
 */
export type ExtractionSchema = z.ZodObject<any>;

/**
 * PDF 渲染出来的一页图片。
 * - page：第几页（从 1 开始）
 * - mimeType：图片类型，PDF 渲染后是 PNG
 * - base64：图片的 base64 字符串，方便直接发给大模型
 */
export interface RenderedPage {
  page: number;
  mimeType: AllowedMimeType.Png;
  base64: string;
}

/**
 * 准备交给模型处理的一页图片（可能是图片文件本身，也可能是 PDF 渲染出来的一页）。
 */
export interface ExtractionPageImage {
  page: number;
  mimeType: AllowedMimeType;
  base64: string;
}

/**
 * 多页 PDF 返回时的 data 结构：{ data: [每页结果, ...] }。
 * 数组里的每一项就是某一页抽取出的结果对象。
 */
export interface ExtractPagedResultData {
  data: Record<string, unknown>[];
}

/**
 * 成功响应里 data 字段可能的两种形态：
 * - 单页：直接是抽取结果对象 Record<string, unknown>
 * - 多页：{ data: [每页结果, ...] }
 */
export type ExtractResponseData =
  | Record<string, unknown>
  | ExtractPagedResultData;
