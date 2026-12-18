import { Injectable } from '@nestjs/common';
import { definePDFJSModule, getDocumentProxy, renderPageAsImage } from 'unpdf';
import { ErrorCode } from '../../common/enums';
import { AppError } from '../../common/errors';
import { AllowedMimeType, PdfImageFormat } from '../enums';
import type { RenderedPage } from '../types';

// pdfjs-dist 的 legacy build 子路径没有附带类型声明，用变量传入避免 TS 解析该 .mjs
const PDFJS_LEGACY_BUILD = 'pdfjs-dist/legacy/build/pdf.mjs';

// unpdf 文档要求：在任何方法调用前注册 PDF.js 构建（Node 必须用 legacy build）
definePDFJSModule(() => import(PDFJS_LEGACY_BUILD));

// PDF 渲染放大倍数的上限，防止图片过大导致内存或 token 爆掉
export const MAX_PDF_RENDER_SCALE = 4;

/**
 * PDF 渲染选项：
 * - maxPages：最多允许多少页
 * - scale：渲染放大倍数（越大越清晰，但也越大）
 */
export interface PdfRenderOptions {
  maxPages: number;
  scale: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 把 PDF 文件逐页转换成 PNG 图片（base64）。
 * 底层用 unpdf + pdfjs-dist 解析 PDF，用 @napi-rs/canvas 把页面画成图片。
 */
@Injectable()
export class PdfRenderer {
  async renderPdfToImages(
    buffer: Buffer,
    options: PdfRenderOptions,
  ): Promise<RenderedPage[]> {
    // 1. 先解析 PDF 文档，拿到“文档对象”
    let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
    try {
      pdf = await getDocumentProxy(new Uint8Array(buffer));
    } catch (error) {
      throw new AppError(
        ErrorCode.InvalidFile,
        `Failed to parse PDF: ${errorMessage(error)}`,
      );
    }

    // 用 try/finally 保证无论成功失败，最后都会释放 PDF 文档占用的资源
    try {
      const totalPages = pdf.numPages;
      // 2. 页数超过上限直接报错，不进行任何渲染
      if (totalPages > options.maxPages) {
        throw new AppError(
          ErrorCode.InvalidFile,
          `PDF has ${totalPages} pages, exceeding the limit of ${options.maxPages}`,
        );
      }

      // 3. 逐页渲染成 PNG 图片
      const pages: RenderedPage[] = [];
      for (let page = 1; page <= totalPages; page += 1) {
        let bytes: Uint8Array;
        try {
          bytes = (await renderPageAsImage(pdf, page, {
            // 告诉 unpdf 用哪个 canvas 库来画图（动态 import）
            canvasImport: () => import('@napi-rs/canvas'),
            scale: options.scale,
            format: PdfImageFormat.Png,
          })) as Uint8Array;
        } catch (error) {
          throw new AppError(
            ErrorCode.InvalidFile,
            `Failed to render PDF page ${page}: ${errorMessage(error)}`,
          );
        }
        // 把图片字节转成 base64 字符串，和页码一起收集起来
        pages.push({
          page,
          mimeType: AllowedMimeType.Png,
          base64: Buffer.from(bytes).toString('base64'),
        });
      }
      return pages;
    } finally {
      // 释放 PDF 文档资源
      await pdf.loadingTask.destroy();
    }
  }
}
