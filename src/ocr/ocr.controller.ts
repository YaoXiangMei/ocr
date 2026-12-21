import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { ApiSuccessResponse } from '../common/errors';
import { OcrService } from './ocr.service';
import type {
  ExtractRequestBody,
  ExtractRequest,
} from './dto/extract-request.dto';
import type { ExtractResponseData } from './types';

/**
 * 控制器：负责接收 HTTP 请求，然后把活儿交给 OcrService 处理。
 * 它自己不做复杂逻辑，只是“前台接待”。
 */
@Controller('ocr') // 控制器路由以 /ocr 开头，加上全局前缀 /api 后是 /api/ocr
export class OcrController {
  constructor(private readonly ocrService: OcrService) {}

  /**
   * 接口：POST /api/ocr/extract
   * - 接收 multipart 表单（文件 + 字段）
   * - 返回统一格式的成功响应；出错时由全局过滤器接管
   */
  @Post('extract') // 所以完整路径是 POST /api/ocr/extract
  @HttpCode(HttpStatus.OK) // 成功时 HTTP 状态码也固定为 200
  @UseInterceptors(FileInterceptor('file')) // 用 Multer 解析名为 "file" 的上传字段，存到内存
  async extract(
    @UploadedFile() file: Express.Multer.File | undefined, // 上传的文件，可能没传
    @Body() body: ExtractRequestBody, // 其他表单字段
  ): Promise<ApiSuccessResponse<ExtractResponseData>> {
    // 把文件整理成业务需要的精简结构，再连同表单一起交给服务层
    const request: ExtractRequest = { file: toUploadedFileLike(file), body };
    return this.ocrService.extract(request);
  }
}

/**
 * 把 Express.Multer.File 大对象裁成我们需要的 4 个字段。
 * 文件不存在时返回 undefined。
 */
function toUploadedFileLike(
  file: Express.Multer.File | undefined,
): ExtractRequest['file'] {
  if (!file) {
    return undefined;
  }
  return {
    originalname: file.originalname,
    mimetype: file.mimetype,
    size: file.size,
    buffer: file.buffer,
  };
}
