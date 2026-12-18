import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HumanMessage } from '@langchain/core/messages';
import { ApiStatus, ErrorCode } from '../common/enums';
import {
  AppError,
  SUCCESS_MESSAGE,
  type ApiSuccessResponse,
} from '../common/errors';
import {
  DEFAULT_MAX_PDF_PAGES,
  DEFAULT_OCR_PAGE_CONCURRENCY,
  DEFAULT_OCR_PDF_SCALE,
  EnvKey,
  readNumberConfig,
} from '../config/env';
import { OcrAgentFactory, type OcrAgent } from './agent/ocr-agent.factory';
import type {
  ExtractRequestBody,
  ExtractRequest,
  UploadedFileLike,
} from './dto/extract-request.dto';
import {
  ALLOWED_MIME_TYPES,
  isAllowedMimeType,
} from './dto/extract-request.dto';
import {
  AllowedMimeType,
  ModelErrorReason,
  SourceKind,
  TemplateName,
} from './enums';
import { PdfRenderer, MAX_PDF_RENDER_SCALE } from './pdf/pdf-renderer';
import { getTemplateSchema, parseTemplateName } from './schemas';
import { parseCustomSchema } from './schemas/json-schema';
import type {
  ExtractResponseData,
  ExtractionPageImage,
  ExtractionSchema,
  RenderedPage,
} from './types';

// 多页 PDF 最多允许同时处理 5 页
export const MAX_PAGE_CONCURRENCY = 5;
// 模型错误信息最多保留 300 个字符，避免响应过长
const MAX_ERROR_MESSAGE_LENGTH = 300;
// 模型没返回结构化结果时，额外重试 1 次
const EMPTY_RESULT_RETRIES = 1;

/**
 * 加载出来的“页面集合”信息。
 */
interface PageSource {
  kind: SourceKind; // 输入是图片还是 PDF
  totalPages: number; // 总页数（图片固定是 1）
  pages: ExtractionPageImage[]; // 真正要送去识别的页（如果指定了 page，就只包含那一页）
}

/**
 * 判断一个错误是不是“超时”导致的。
 * 不同的库/底层网络会给出不同形式的超时信号，这里尽量都识别出来。
 */
function isTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const message = error.message.toLowerCase();
  const code = (error as { code?: unknown }).code;
  return (
    error.name === 'TimeoutError' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNABORTED' ||
    message.includes('timeout') ||
    message.includes('timed out')
  );
}

/**
 * 把模型调用异常包装成一段简短、安全的错误描述（放在响应 msg 里）。
 */
function modelErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return `Model invocation failed: ${raw.slice(0, MAX_ERROR_MESSAGE_LENGTH)}`;
}

/**
 * 核心业务服务：编排整个 OCR 流程。
 * 流程大概是：
 *   1. 校验文件和字段定义
 *   2. 把文件变成“一页页图片”
 *   3. 对每一页调用 AI 抽取结构化结果
 *   4. 组装成统一响应
 */
@Injectable()
export class OcrService {
  private readonly logger = new Logger(OcrService.name);

  constructor(
    private readonly config: ConfigService, // 读配置
    private readonly pdfRenderer: PdfRenderer, // PDF 转图片
    private readonly agentFactory: OcrAgentFactory, // 获取 AI Agent
  ) {}

  /**
   * 处理一次抽取请求，返回成功响应体。
   * 任何校验或处理失败都会通过 throw AppError 交给全局过滤器。
   */
  async extract(
    request: ExtractRequest,
  ): Promise<ApiSuccessResponse<ExtractResponseData>> {
    const startedAt = Date.now(); // 记录开始时间，最后用来算耗时
    const file = this.validateFile(request.file); // 校验上传的文件
    const resolved = this.resolveSchema(request.body); // 解析出字段定义（zod schema）
    const source = await this.loadPages(file, request.body); // 把文件准备好成一页页图片

    this.logger.log(
      `extract start: mime=${file.mimetype} size=${file.size} pages=${source.totalPages} kind=${source.kind}`,
    );

    // 根据字段定义获取（或创建）一个 AI Agent，然后逐页抽取
    const agent = this.agentFactory.getAgent(resolved);
    const results = await this.extractPages(agent, source.pages);

    // 单页（图片或单页 PDF）data 直接为抽取结果；多页 PDF 为分页数组形态
    const data: ExtractResponseData =
      results.length === 1 ? results[0] : { data: results };

    const response: ApiSuccessResponse<ExtractResponseData> = {
      status: ApiStatus.Success,
      msg: SUCCESS_MESSAGE,
      data,
    };

    this.logger.log(
      `extract done: pages=${results.length} elapsedMs=${Date.now() - startedAt}`,
    );
    return response;
  }

  /**
   * 校验上传的文件：必须存在、内容不为空、类型在允许列表中。
   * 校验通过就把文件对象原样返回，方便链式使用。
   */
  private validateFile(file: UploadedFileLike | undefined): UploadedFileLike {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new AppError(ErrorCode.InvalidFile, 'Missing or empty file');
    }
    if (!isAllowedMimeType(file.mimetype)) {
      // 把允许的类型列表一并告诉调用方，方便排查
      throw new AppError(
        ErrorCode.InvalidFile,
        `Unsupported file type: ${file.mimetype}`,
        { allowed: [...ALLOWED_MIME_TYPES] },
      );
    }
    return file;
  }

  /**
   * 解析“要抽取哪些字段”：
   * - 传了 schema 就优先用自定义 schema
   * - 否则尝试用 template 内置模板
   * - 两者都没有或者 template 不存在就报 INVALID_SCHEMA
   */
  private resolveSchema(body: ExtractRequestBody): ExtractionSchema {
    if (typeof body.schema === 'string' && body.schema.trim() !== '') {
      return parseCustomSchema(body.schema);
    }
    if (typeof body.template === 'string' && body.template !== '') {
      const template = parseTemplateName(body.template);
      if (!template) {
        throw new AppError(
          ErrorCode.InvalidSchema,
          `Unknown template: ${body.template}`,
          { allowed: Object.values(TemplateName) },
        );
      }
      return getTemplateSchema(template);
    }
    throw new AppError(
      ErrorCode.InvalidSchema,
      'Either "template" or "schema" is required',
    );
  }

  /**
   * 把上传的文件转换成“一页页图片”，供模型识别。
   * - 普通图片：本身就是一页，直接转 base64 即可
   * - PDF：先逐页渲染成 PNG，再转 base64
   */
  private async loadPages(
    file: UploadedFileLike,
    body: ExtractRequestBody,
  ): Promise<PageSource> {
    const mimeType = file.mimetype as AllowedMimeType;

    // 不是 PDF，就当作单页图片处理
    if (mimeType !== AllowedMimeType.Pdf) {
      return {
        kind: SourceKind.Image,
        totalPages: 1,
        pages: [{ page: 1, mimeType, base64: file.buffer.toString('base64') }],
      };
    }

    // 读取配置：PDF 最多多少页、渲染放大几倍
    const maxPages = readNumberConfig(
      this.config,
      EnvKey.MaxPdfPages,
      DEFAULT_MAX_PDF_PAGES,
    );
    // 放大倍数不能超过上限，否则内存和模型 token 会暴涨
    const scale = Math.min(
      readNumberConfig(this.config, EnvKey.OcrPdfScale, DEFAULT_OCR_PDF_SCALE),
      MAX_PDF_RENDER_SCALE,
    );
    // 渲染 PDF 的所有页（内部会检查页数上限）
    const rendered: RenderedPage[] = await this.pdfRenderer.renderPdfToImages(
      file.buffer,
      { maxPages, scale },
    );
    const totalPages = rendered.length;

    // 没有指定 page：处理全部页
    if (body.page === undefined || body.page === '') {
      return { kind: SourceKind.Pdf, totalPages, pages: rendered };
    }

    // 指定了 page：只保留那一页，并校验页码是否合法
    const pageNumber = Number(body.page);
    if (!Number.isInteger(pageNumber) || pageNumber < 1) {
      throw new AppError(
        ErrorCode.InvalidPage,
        `Invalid page number: ${body.page}`,
      );
    }
    if (pageNumber > totalPages) {
      throw new AppError(
        ErrorCode.InvalidPage,
        `Page ${pageNumber} is out of range (1-${totalPages})`,
      );
    }
    const selected = rendered.filter((page) => page.page === pageNumber);
    return { kind: SourceKind.Pdf, totalPages, pages: selected };
  }

  /**
   * 对多页图片依次抽取结果，返回一个数组，顺序和传入的页顺序一致。
   * 支持限制并发数（一次最多同时处理几页），默认是 1（逐页串行）。
   */
  private async extractPages(
    agent: OcrAgent,
    pages: ExtractionPageImage[],
  ): Promise<Record<string, unknown>[]> {
    // 读取配置的并发数，并把它限制在 1 ~ MAX_PAGE_CONCURRENCY 且不超过总页数
    const configured = Math.floor(
      readNumberConfig(
        this.config,
        EnvKey.OcrPageConcurrency,
        DEFAULT_OCR_PAGE_CONCURRENCY,
      ),
    );
    const concurrency = Math.min(
      Math.max(configured, 1),
      MAX_PAGE_CONCURRENCY,
      pages.length,
    );
    // 先按页数创建一个“占位”结果数组，后面把每页结果填回对应下标，保证顺序不乱
    const results: Record<string, unknown>[] = pages.map(() => ({}));
    let nextIndex = 0;

    // 每个 worker 不断领取下一页的任务，直到所有页都处理完
    const worker = async (): Promise<void> => {
      while (nextIndex < pages.length) {
        const index = nextIndex;
        nextIndex += 1;
        const page = pages[index];
        results[index] = await this.extractSinglePage(agent, page);
      }
    };

    // 同时启动 concurrency 个 worker（Promise.all 会等它们全部结束）
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    return results;
  }

  /**
   * 抽取单页内容。如果模型没返回结构化结果，会重试一次；
   * 仍然为空就抛出 MODEL_ERROR。
   */
  private async extractSinglePage(
    agent: OcrAgent,
    page: ExtractionPageImage,
  ): Promise<Record<string, unknown>> {
    const message = this.buildHumanMessage(page);
    let structured: unknown;
    for (let attempt = 0; attempt <= EMPTY_RESULT_RETRIES; attempt += 1) {
      structured = await this.invokeAgent(agent, message);
      if (structured !== undefined && structured !== null) {
        return structured as Record<string, unknown>;
      }
    }
    throw new AppError(
      ErrorCode.ModelError,
      'Model returned an empty structured response',
      { reason: ModelErrorReason.EmptyStructuredResponse },
    );
  }

  /**
   * 真正调用 AI Agent 的地方，并把调用过程中的异常翻译成业务错误。
   */
  private async invokeAgent(
    agent: OcrAgent,
    message: HumanMessage,
  ): Promise<unknown> {
    try {
      const response = await agent.invoke({ messages: [message] });
      // structuredResponse 就是模型按 schema 输出的结构化对象
      return response.structuredResponse;
    } catch (error) {
      // 根据是否超时，给出不同的错误原因
      const reason = isTimeoutError(error)
        ? ModelErrorReason.Timeout
        : ModelErrorReason.ProviderError;
      this.logger.warn(`model invocation failed: reason=${reason}`);
      throw new AppError(ErrorCode.ModelError, modelErrorMessage(error), {
        reason,
      });
    }
  }

  /**
   * 构造发给模型的消息：一段文字说明 + 这一页的图片。
   * LangChain v1 推荐使用 contentBlocks 这种标准内容块格式。
   */
  private buildHumanMessage(page: ExtractionPageImage): HumanMessage {
    return new HumanMessage({
      contentBlocks: [
        {
          type: 'text',
          text: `请从这页文档图片中抽取符合字段定义的信息（第 ${page.page} 页）。`,
        },
        {
          type: 'image',
          mimeType: page.mimeType,
          data: page.base64,
        },
      ],
    });
  }
}
