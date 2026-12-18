# NestJS + LangChain 文档识别 Agent 服务实施计划

**目标：** 在 `d:\project\ocr` 新建一个 NestJS 服务，提供 `POST /ocr/extract`，用 LangChain `createAgent` + 多模态 LLM 把上传的图片/PDF 按内置领料单模板或自定义 JSON Schema 抽取为结构化 JSON。

**架构：** NestJS 分层模块：`common` 放枚举、`AppError`、全局异常过滤器；`config` 放环境变量键枚举与校验；`ocr` 下分 controller / service / dto / schemas / pdf / agent。Controller 只做 multipart 接收与转发；Service 负责参数校验、字段定义解析、有限并发页面调度、结果合并；`PdfRenderer` 用 unpdf 逐页渲染；`OcrAgentFactory` 按 schema 缓存 `createAgent` 实例；`AllExceptionsFilter` 以 `APP_FILTER` 注册，保证所有响应 HTTP 200，响应体统一为 `{ status, msg, data }`，`status: 1/0` 表示业务成败（成功单页 `data` 直接为抽取结果对象，多页 PDF 为分页形态 `{ data: [...] }`，失败 `data` 为 `{ code, details? }`）。

**技术栈：** TypeScript 6、NestJS 12、LangChain 1.x（`createAgent` / `tool` / `toolStrategy`）、`@langchain/openai`、zod 4、unpdf 3 + pdfjs-dist 6 + `@napi-rs/canvas`、ajv 8、multer 2、oxlint + Prettier；包管理器 **npm**。**不编写自动化测试代码**（不引入 Jest / ts-jest / supertest / `@nestjs/testing`，不创建 `*.spec.ts`、`test/`、`__mocks__/`）。

**参考规格：** `docs/superpowers/specs/2026-12-18-nestjs-langchain-ocr-agent-design.md`

**说明：**
- 当前 `d:\project\ocr` 不是 git 仓库，且用户规则禁止未获授权执行 `git add` / `git commit` / `git push`，因此本计划**不包含提交步骤**；每个任务完成后保留工作区改动，由用户审查。
- 运行环境：Node v24、npm 11。模块策略为 Nest 12 默认的 `module: nodenext` + CommonJS 包（package.json 不设 `"type": "module"`），依赖 unpdf ESM 通过 Node 24 的 `require(esm)` 加载。
- 所有命令在 `d:\project\ocr` 下执行。
- 验证方式统一为 `npx tsc --noEmit`、`npm run lint`、`npm run build`，以及任务 9 的手动 HTTP 冒烟。

---

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `package.json`、`tsconfig.json`、`tsconfig.build.json`、`nest-cli.json`、`.oxlintrc.json`、`.prettierrc`、`.gitignore`、`.env.example` | 项目脚手架 |
| `src/common/enums.ts` | `ApiStatus`、`ErrorCode` |
| `src/common/errors.ts` | `AppError`、`ApiErrorData`、`ApiErrorResponse`、`ApiSuccessResponse`、`SUCCESS_MESSAGE` |
| `src/common/all-exceptions.filter.ts` | 全局过滤器：HTTP 恒 200 + 统一错误体 |
| `src/config/env.ts` | `EnvKey` 枚举、默认值常量、`validateEnv`、`readNumberConfig`、`readStringConfig` |
| `src/ocr/enums.ts` | OCR 领域枚举 |
| `src/ocr/types.ts` | `ExtractionSchema`、`RenderedPage`、`ExtractPagedResultData`、`ExtractResponseData` |
| `src/ocr/dto/extract-request.dto.ts` | `ExtractRequestBody`、`ExtractRequest`、MIME 校验辅助 |
| `src/ocr/schemas/material-requisition.ts` | 领料单 zod schema |
| `src/ocr/schemas/index.ts` | 模板注册表与模板名解析 |
| `src/ocr/schemas/json-schema.ts` | `jsonSchemaToZod`、`parseCustomSchema`、`stableStringify` |
| `src/ocr/pdf/pdf-renderer.ts` | `PdfRenderer.renderPdfToImages` |
| `src/ocr/agent/tools/inspect-image.tool.ts` | `OcrToolName` 枚举与 `inspectImageTool` |
| `src/ocr/agent/ocr-agent.factory.ts` | `OcrAgent` 接口、`OcrAgentFactory`（创建 + 缓存） |
| `src/ocr/ocr.service.ts` | 业务编排 |
| `src/ocr/ocr.controller.ts` | `POST /ocr/extract` |
| `src/ocr/ocr.module.ts` | OCR 模块与 Multer 配置 |
| `src/app.module.ts` | 根模块：ConfigModule、APP_FILTER、OcrModule |
| `src/main.ts` | 启动与监听端口 |

---

## 任务 1：项目脚手架

**文件：**
- 创建：`package.json`、`tsconfig.json`、`tsconfig.build.json`、`nest-cli.json`、`.oxlintrc.json`、`.prettierrc`、`.gitignore`、`.env.example`、`src/main.ts`、`src/app.module.ts`

- [ ] **步骤 1：创建根配置文件**

`package.json`：

```json
{
  "name": "ocr",
  "version": "0.1.0",
  "description": "NestJS + LangChain document extraction agent service",
  "private": true,
  "license": "UNLICENSED",
  "scripts": {
    "build": "nest build",
    "format": "prettier --write \"src/**/*.ts\"",
    "start": "nest start",
    "start:dev": "nest start --watch",
    "start:prod": "node dist/main",
    "lint": "oxlint --type-aware src"
  },
  "dependencies": {
    "@langchain/core": "^1.5.6",
    "@langchain/openai": "^1.9.0",
    "@napi-rs/canvas": "^1.2.1",
    "@nestjs/common": "^12.7.2",
    "@nestjs/config": "^12.1.1",
    "@nestjs/core": "^12.7.2",
    "@nestjs/platform-express": "^12.7.2",
    "ajv": "^8.20.0",
    "langchain": "^1.6.12",
    "pdfjs-dist": "^6.5.438",
    "reflect-metadata": "^0.2.2",
    "rxjs": "^7.8.2",
    "unpdf": "^3.1.0",
    "zod": "^4.6.7"
  },
  "devDependencies": {
    "@nestjs/cli": "^12.0.15",
    "@nestjs/schematics": "^12.0.17",
    "@types/express": "^5.0.6",
    "@types/multer": "^2.3.0",
    "@types/node": "^24.0.0",
    "oxlint": "^1.58.0",
    "oxlint-tsgolint": "^7.0.2001",
    "prettier": "^3.10.3",
    "source-map-support": "^0.5.21",
    "ts-loader": "^9.5.4",
    "ts-node": "^10.9.2",
    "tsconfig-paths": "^4.2.0",
    "typescript": "^6.0.2"
  }
}
```

> Lint 工具与 NestJS 12 脚手架保持一致使用 `oxlint` + `prettier`（Nest 12 默认模板已从 ESLint 切换为 oxlint；不使用 ESLint，也不引入 Jest 等测试依赖）。

`tsconfig.json`：

```json
{
  "compilerOptions": {
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "resolvePackageJsonExports": true,
    "esModuleInterop": true,
    "isolatedModules": true,
    "declaration": false,
    "removeComments": true,
    "emitDecoratorMetadata": true,
    "experimentalDecorators": true,
    "allowSyntheticDefaultImports": true,
    "target": "ES2023",
    "types": ["node", "multer"],
    "sourceMap": true,
    "rootDir": "./src",
    "outDir": "./dist",
    "incremental": true,
    "skipLibCheck": true,
    "strict": true,
    "strictPropertyInitialization": false
  },
  "include": ["src/**/*"]
}
```

`tsconfig.build.json`：

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "rootDir": "./src"
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist"]
}
```

`nest-cli.json`：

```json
{
  "$schema": "https://json.schemastore.org/nest-cli",
  "collection": "@nestjs/schematics",
  "sourceRoot": "src",
  "compilerOptions": {
    "deleteOutDir": true
  }
}
```

`.oxlintrc.json`：

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "rules": {
    "typescript/no-explicit-any": "off",
    "typescript/no-floating-promises": "error"
  },
  "env": {
    "node": true
  }
}
```

`.prettierrc`：

```json
{
  "singleQuote": true,
  "trailingComma": "all"
}
```

`.gitignore`：

```text
node_modules/
dist/
.env
*.tsbuildinfo
```

`.env.example`：

```dotenv
PORT=3000
LLM_BASE_URL=https://api.openai.com/v1
LLM_API_KEY=sk-xxxx
LLM_MODEL=gpt-4o-mini
LLM_TIMEOUT_MS=60000
MAX_FILE_SIZE_MB=10
MAX_PDF_PAGES=5
OCR_PDF_SCALE=2
OCR_PAGE_CONCURRENCY=1
```

- [ ] **步骤 2：创建最小启动文件**

`src/app.module.ts`（临时形态，任务 2 补充 ConfigModule 与过滤器、任务 8 接入 OcrModule）：

```ts
import { Module } from '@nestjs/common';

@Module({})
export class AppModule {}
```

`src/main.ts`：

```ts
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(process.env.PORT ?? 3000);
}

void bootstrap();
```

- [ ] **步骤 3：安装依赖**

运行：`npm install`
预期：安装成功，生成 `package-lock.json` 与 `node_modules`，无 peer dependency 报错。

- [ ] **步骤 4：验证构建**

运行：`npm run build`
预期：退出码 0，生成 `dist/main.js`。

---

## 任务 2：common 响应约定、错误类、全局过滤器与配置校验

**文件：**
- 创建：`src/common/enums.ts`、`src/common/errors.ts`、`src/common/all-exceptions.filter.ts`、`src/config/env.ts`
- 修改：`src/app.module.ts`、`src/main.ts`

- [ ] **步骤 1：实现**

`src/common/enums.ts`：

```ts
export enum ApiStatus {
  Failure = 0,
  Success = 1,
}

export enum ErrorCode {
  InvalidFile = 'INVALID_FILE',
  InvalidSchema = 'INVALID_SCHEMA',
  InvalidPage = 'INVALID_PAGE',
  ModelError = 'MODEL_ERROR',
  FileTooLarge = 'FILE_TOO_LARGE',
  RequestError = 'REQUEST_ERROR',
  InternalError = 'INTERNAL_ERROR',
}
```

`src/common/errors.ts`：

```ts
import { ApiStatus, ErrorCode } from './enums';

export interface ApiErrorData {
  code: ErrorCode;
  details?: Record<string, unknown>;
}

export interface ApiErrorResponse {
  status: ApiStatus.Failure;
  msg: string;
  data: ApiErrorData;
}

export interface ApiSuccessResponse<T> {
  status: ApiStatus.Success;
  msg: string;
  data: T;
}

export const SUCCESS_MESSAGE = 'success';

export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = AppError.name;
  }
}
```

`src/common/all-exceptions.filter.ts`：

```ts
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

// Multer 库的固定错误码字面量（第三方约定，不属于业务枚举）
const MULTER_LIMIT_FILE_SIZE = 'LIMIT_FILE_SIZE';
const INTERNAL_ERROR_MESSAGE = 'Internal server error';

function isLimitFileSizeError(exception: unknown): exception is Error {
  return (
    typeof exception === 'object' &&
    exception !== null &&
    'code' in exception &&
    (exception as { code?: unknown }).code === MULTER_LIMIT_FILE_SIZE
  );
}

function extractHttpMessage(exception: HttpException): string {
  const payload = exception.getResponse();
  if (typeof payload === 'string') {
    return payload;
  }
  if (typeof payload === 'object' && payload !== null && 'message' in payload) {
    const message = (payload as { message?: unknown }).message;
    if (Array.isArray(message)) {
      return message.map(String).join('; ');
    }
    if (typeof message === 'string') {
      return message;
    }
  }
  return exception.message;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const body = this.toErrorBody(exception);

    if (body.data.code === ErrorCode.InternalError) {
      const stack =
        exception instanceof Error ? exception.stack : String(exception);
      this.logger.error(`Unhandled error: ${stack}`);
    } else {
      this.logger.warn(`[${body.data.code}] ${body.msg}`);
    }

    // 契约：HTTP 状态码无论成功失败恒为 200，业务结果由 body.status 表达
    response.status(HttpStatus.OK).json(body);
  }

  private toErrorBody(exception: unknown): ApiErrorResponse {
    if (exception instanceof AppError) {
      return {
        status: ApiStatus.Failure,
        msg: exception.message,
        data: {
          code: exception.code,
          ...(exception.details ? { details: exception.details } : {}),
        },
      };
    }

    if (isLimitFileSizeError(exception)) {
      return {
        status: ApiStatus.Failure,
        msg: exception.message,
        data: { code: ErrorCode.FileTooLarge },
      };
    }

    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      if (statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
        return {
          status: ApiStatus.Failure,
          msg: INTERNAL_ERROR_MESSAGE,
          data: { code: ErrorCode.InternalError },
        };
      }
      return {
        status: ApiStatus.Failure,
        msg: extractHttpMessage(exception),
        data: {
          code: ErrorCode.RequestError,
          details: { statusCode },
        },
      };
    }

    return {
      status: ApiStatus.Failure,
      msg: INTERNAL_ERROR_MESSAGE,
      data: { code: ErrorCode.InternalError },
    };
  }
}
```

`src/config/env.ts`：

```ts
import type { ConfigService } from '@nestjs/config';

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

export const REQUIRED_ENV_KEYS = [
  EnvKey.LlmBaseUrl,
  EnvKey.LlmApiKey,
  EnvKey.LlmModel,
] as const;

export const DEFAULT_PORT = 3000;
export const DEFAULT_LLM_TIMEOUT_MS = 60000;
export const DEFAULT_MAX_FILE_SIZE_MB = 10;
export const DEFAULT_MAX_PDF_PAGES = 5;
export const DEFAULT_OCR_PDF_SCALE = 2;
export const DEFAULT_OCR_PAGE_CONCURRENCY = 1;

export function validateEnv(
  config: Record<string, unknown>,
): Record<string, unknown> {
  for (const key of REQUIRED_ENV_KEYS) {
    const value = config[key];
    if (typeof value !== 'string' || value.trim() === '') {
      throw new Error(`Missing required environment variable: ${key}`);
    }
  }
  return config;
}

export function readNumberConfig(
  config: ConfigService,
  key: EnvKey,
  fallback: number,
): number {
  const raw = config.get<string | number>(key);
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Invalid numeric environment variable: ${key}`);
  }
  return value;
}

export function readStringConfig(config: ConfigService, key: EnvKey): string {
  const value = config.get<string>(key);
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}
```

- [ ] **步骤 2：接入 AppModule 与 main**

`src/app.module.ts`：

```ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { validateEnv } from './config/env';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, validate: validateEnv })],
  providers: [{ provide: APP_FILTER, useClass: AllExceptionsFilter }],
})
export class AppModule {}
```

`src/main.ts`：

```ts
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { DEFAULT_PORT, EnvKey, readNumberConfig } from './config/env';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);
  const port = readNumberConfig(config, EnvKey.Port, DEFAULT_PORT);
  await app.listen(port);
}

void bootstrap();
```

- [ ] **步骤 3：验证**

依次运行：`npx tsc --noEmit`、`npm run lint`、`npm run build`，均退出码 0。

---

## 任务 3：OCR 枚举、共享类型、请求 DTO 与领料单模板

**文件：**
- 创建：`src/ocr/enums.ts`、`src/ocr/types.ts`、`src/ocr/dto/extract-request.dto.ts`、`src/ocr/schemas/material-requisition.ts`、`src/ocr/schemas/index.ts`

- [ ] **步骤 1：实现**

`src/ocr/enums.ts`：

```ts
export enum TemplateName {
  MaterialRequisition = 'materialRequisition',
}

export enum AllowedMimeType {
  Png = 'image/png',
  Jpeg = 'image/jpeg',
  Webp = 'image/webp',
  Pdf = 'application/pdf',
}

export enum SourceKind {
  Image = 'image',
  Pdf = 'pdf',
}

export enum ModelErrorReason {
  Timeout = 'timeout',
  ProviderError = 'provider_error',
  EmptyStructuredResponse = 'empty_structured_response',
}

export enum InspectAspect {
  Header = 'header',
  Items = 'items',
  Footer = 'footer',
}

export enum PdfImageFormat {
  Png = 'png',
}
```

`src/ocr/types.ts`：

```ts
import type * as z from 'zod';
import type { AllowedMimeType } from './enums';

export type ExtractionSchema = z.ZodObject<any>;

export interface RenderedPage {
  page: number;
  mimeType: AllowedMimeType.Png;
  base64: string;
}

export interface ExtractionPageImage {
  page: number;
  mimeType: AllowedMimeType;
  base64: string;
}

export interface ExtractPagedResultData {
  data: Record<string, unknown>[];
}

export type ExtractResponseData =
  | Record<string, unknown>
  | ExtractPagedResultData;
```

`src/ocr/dto/extract-request.dto.ts`：

```ts
import { AllowedMimeType } from '../enums';

export interface ExtractRequestBody {
  template?: string;
  schema?: string;
  page?: string;
}

export interface UploadedFileLike {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface ExtractRequest {
  file: UploadedFileLike | undefined;
  body: ExtractRequestBody;
}

export const ALLOWED_MIME_TYPES: readonly AllowedMimeType[] =
  Object.values(AllowedMimeType);

export function isAllowedMimeType(value: string): value is AllowedMimeType {
  return (ALLOWED_MIME_TYPES as readonly string[]).includes(value);
}
```

`src/ocr/schemas/material-requisition.ts`：

```ts
import * as z from 'zod';

export const materialRequisitionItemSchema = z.object({
  seq: z.string().nullable().describe('序号，保留原文前导零，如 "01"'),
  code: z.string().nullable().describe('物料代码'),
  materialName: z.string().nullable().describe('物料名称'),
  spec: z
    .string()
    .nullable()
    .describe('规格，空项为 null，符号如 "-" 按原文保留'),
  unit: z.string().nullable().describe('单位，如 kg'),
  requestedQuantity: z
    .number()
    .nullable()
    .describe('请领数量，按数字输出并保留手写小数点'),
  actualQuantity: z
    .number()
    .nullable()
    .describe('实发数量，按数字输出并保留手写小数点'),
  batchOrIncomingNo: z.string().nullable().describe('批号或进厂编号'),
  reportNo: z.string().nullable().describe('报告编号'),
});

export const materialRequisitionSchema = z.object({
  department: z.string().nullable().describe('领料部门'),
  code: z.string().nullable().describe('顶部代码'),
  productNameSpec: z.string().nullable().describe('产品品名规格'),
  productBatchNo: z.string().nullable().describe('产品批号'),
  items: z
    .array(materialRequisitionItemSchema)
    .nullable()
    .describe('明细行列表，无明细时为 null'),
  remarks: z.string().nullable().describe('备注'),
  preparedBy: z
    .string()
    .nullable()
    .describe('制单签名，按原文识别，无法辨认填 null'),
  approvedBy: z.string().nullable().describe('审批签名'),
  warehouseKeeper: z.string().nullable().describe('仓管员签名'),
  reviewer: z.string().nullable().describe('复核人签名'),
  receiver: z.string().nullable().describe('领料人签名'),
});
```

`src/ocr/schemas/index.ts`：

```ts
import { TemplateName } from '../enums';
import type { ExtractionSchema } from '../types';
import { materialRequisitionSchema } from './material-requisition';

const TEMPLATE_SCHEMAS: Record<TemplateName, ExtractionSchema> = {
  [TemplateName.MaterialRequisition]: materialRequisitionSchema,
};

export function getTemplateSchema(name: TemplateName): ExtractionSchema {
  return TEMPLATE_SCHEMAS[name];
}

export function parseTemplateName(raw: string): TemplateName | undefined {
  const values = Object.values(TemplateName) as string[];
  return values.includes(raw) ? (raw as TemplateName) : undefined;
}
```

- [ ] **步骤 2：验证**

依次运行：`npx tsc --noEmit`、`npm run lint`、`npm run build`，均退出码 0。

---

## 任务 4：自定义 JSON Schema → zod 转换

**文件：**
- 创建：`src/ocr/schemas/json-schema.ts`

实现要点（已落地代码为准）：
- 仅支持 JSON Schema 子集关键字：`type`、`properties`、`required`、`items`、`enum`、`description`、`additionalProperties`、`anyOf`；出现其他关键字（如 `pattern`、`$ref`、`patternProperties`、`$schema` 等）抛出 `AppError(ErrorCode.InvalidSchema)` 并附 `details.path`（`$`、`$.properties.a`、`$.required` 等）。
- 顶层必须是 `type: "object"`，且转换结果必须是 `z.ZodObject`（顶层 `anyOf`/`enum` 不能绕过 object 约束）。
- `ajv.validateSchema(input)` 调用包在 try/catch 中：Ajv 对未知 `$schema` 等输入会直接抛 `Error`，统一收敛为 `INVALID_SCHEMA`（`details.path: "$"`）；校验失败同样为 `INVALID_SCHEMA`。若返回 Promise 也拒绝。
- `required` 存在性检查使用 `Object.prototype.hasOwnProperty.call`，避免 `toString`/`constructor`/`__proto__` 原型链欺骗。
- object 的 `shape` 用 `Object.create(null)` 创建，避免 `__proto__` 字段被静默丢弃。
- `anyOf` 不允许与同级非 `anyOf`/`description` 关键字混用；`enum` 允许与 `type`/`description` 同现，但 `enum` 成员必须匹配 `type`（`matchesType`），否则抛错。
- 非字符串 `enum` 用 `z.literal`/`z.null` 组成的 `z.union`（`literals as unknown as [z.ZodTypeAny, z.ZodTypeAny, ...z.ZodTypeAny[]]` 以通过 TS 严格检查）。
- `additionalProperties: false` 映射 `.strict()`；`true` 或省略使用默认 strip；其他值抛错。
- `parseCustomSchema(raw)` 解析失败抛 `INVALID_SCHEMA`（`Schema is not valid JSON`）。
- `stableStringify` 用 WeakSet 检测循环引用并抛出 `Error('Cannot stableStringify circular structure')`；排序后的对象用 `Object.create(null)`，保留自有 `__proto__` 键；序列化结果为 `undefined` 时返回 `'undefined'`。

完整实现见 `src/ocr/schemas/json-schema.ts`（304 行）。

- [ ] **步骤 1：验证**

依次运行：`npx tsc --noEmit`、`npm run lint`、`npm run build`，均退出码 0。

---

## 任务 5：PDF 逐页渲染器

**文件：**
- 创建：`src/ocr/pdf/pdf-renderer.ts`

`src/ocr/pdf/pdf-renderer.ts`：

```ts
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

export const MAX_PDF_RENDER_SCALE = 4;

export interface PdfRenderOptions {
  maxPages: number;
  scale: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

@Injectable()
export class PdfRenderer {
  async renderPdfToImages(
    buffer: Buffer,
    options: PdfRenderOptions,
  ): Promise<RenderedPage[]> {
    let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
    try {
      pdf = await getDocumentProxy(new Uint8Array(buffer));
    } catch (error) {
      throw new AppError(
        ErrorCode.InvalidFile,
        `Failed to parse PDF: ${errorMessage(error)}`,
      );
    }

    try {
      const totalPages = pdf.numPages;
      if (totalPages > options.maxPages) {
        throw new AppError(
          ErrorCode.InvalidFile,
          `PDF has ${totalPages} pages, exceeding the limit of ${options.maxPages}`,
        );
      }

      const pages: RenderedPage[] = [];
      for (let page = 1; page <= totalPages; page += 1) {
        let bytes: Uint8Array;
        try {
          bytes = (await renderPageAsImage(pdf, page, {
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
        pages.push({
          page,
          mimeType: AllowedMimeType.Png,
          base64: Buffer.from(bytes).toString('base64'),
        });
      }
      return pages;
    } finally {
      await pdf.loadingTask.destroy();
    }
  }
}
```

- [ ] **步骤 1：验证**

依次运行：`npx tsc --noEmit`、`npm run lint`、`npm run build`，均退出码 0。

---

## 任务 6：inspect_image 工具与 OcrAgentFactory

**文件：**
- 创建：`src/ocr/agent/tools/inspect-image.tool.ts`、`src/ocr/agent/ocr-agent.factory.ts`

`src/ocr/agent/tools/inspect-image.tool.ts`：

```ts
import { tool } from 'langchain';
import * as z from 'zod';
import { InspectAspect } from '../../enums';

export enum OcrToolName {
  InspectImage = 'inspect_image',
}

const ASPECT_HINT: Record<InspectAspect, string> = {
  [InspectAspect.Header]:
    '页面顶部区域（标题、领料部门、代码、产品品名规格、产品批号）',
  [InspectAspect.Items]:
    '中部明细表格（序号、代码、物料名称、规格、单位、数量、批号/进厂编号、报告编号）',
  [InspectAspect.Footer]:
    '底部区域（备注、制单、审批、仓管员、复核人、领料人签名）',
};

export const inspectImageTool = tool(
  ({ aspect }) =>
    `请重新仔细观察页面图片的${ASPECT_HINT[aspect]}（aspect=${aspect}），核对已抽取字段，必要时修正后输出最终结果。`,
  {
    name: OcrToolName.InspectImage,
    description:
      '当某个区域（顶部/明细表/底部签名区）的字迹、数字或符号不确定时调用，获取重新审视该区域的提示。',
    schema: z.object({
      aspect: z.enum(InspectAspect).describe('需要重新审视的区域'),
    }),
  },
);
```

`src/ocr/agent/ocr-agent.factory.ts`：

```ts
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChatOpenAI } from '@langchain/openai';
import type { HumanMessage } from '@langchain/core/messages';
import { createAgent, toolStrategy } from 'langchain';
import * as z from 'zod';
import {
  readNumberConfig,
  readStringConfig,
  EnvKey,
  DEFAULT_LLM_TIMEOUT_MS,
} from '../../config/env';
import { stableStringify } from '../schemas/json-schema';
import type { ExtractionSchema } from '../types';
import { inspectImageTool } from './tools/inspect-image.tool';

export const MAX_AGENT_CACHE_SIZE = 20;

export const OCR_SYSTEM_PROMPT = [
  '你是文档识别助手。根据用户消息中的页面图片，抽取符合字段定义的结构化信息。',
  '只填写图片中可见或可合理推断的信息，缺失或被遮挡、被打码的内容填 null，不要编造。',
  '数量列按数字输出；需要核对某区域时调用工具 inspect_image。',
].join('\n');

export interface OcrAgentResponse {
  structuredResponse?: unknown;
}

export interface OcrAgent {
  invoke(input: { messages: HumanMessage[] }): Promise<OcrAgentResponse>;
}

@Injectable()
export class OcrAgentFactory {
  private readonly cache = new Map<string, OcrAgent>();
  private readonly model: ChatOpenAI;

  constructor(config: ConfigService) {
    this.model = new ChatOpenAI({
      model: readStringConfig(config, EnvKey.LlmModel),
      apiKey: readStringConfig(config, EnvKey.LlmApiKey),
      configuration: { baseURL: readStringConfig(config, EnvKey.LlmBaseUrl) },
      timeout: readNumberConfig(
        config,
        EnvKey.LlmTimeoutMs,
        DEFAULT_LLM_TIMEOUT_MS,
      ),
    });
  }

  getAgent(schema: ExtractionSchema): OcrAgent {
    const key = this.cacheKeyFor(schema);
    const cached = this.cache.get(key);
    if (cached) {
      return cached;
    }
    if (this.cache.size >= MAX_AGENT_CACHE_SIZE) {
      this.cache.clear();
    }
    const agent = createAgent({
      model: this.model,
      tools: [inspectImageTool],
      systemPrompt: OCR_SYSTEM_PROMPT,
      responseFormat: toolStrategy(schema),
    }) as unknown as OcrAgent;
    this.cache.set(key, agent);
    return agent;
  }

  private cacheKeyFor(schema: ExtractionSchema): string {
    return stableStringify(normalizeRequired(z.toJSONSchema(schema)));
  }
}

function normalizeRequired(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(normalizeRequired);
  }
  if (typeof value === 'object' && value !== null) {
    const normalized: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      if (key === 'required' && Array.isArray(child)) {
        normalized[key] = [...child].sort((a, b) =>
          String(a).localeCompare(String(b)),
        );
      } else {
        normalized[key] = normalizeRequired(child);
      }
    }
    return normalized;
  }
  return value;
}
```

> `z.toJSONSchema` 在 zod 4 中稳定可用于 object/array/nullable/enum/union/optional，避免对 zod schema 直接 `JSON.stringify` 可能遇到的内部循环引用；`normalizeRequired` 对 JSON Schema 中的 `required` 数组排序，使仅 `required` 顺序不同的等价 schema 也命中同一缓存。

- [ ] **步骤 1：验证**

依次运行：`npx tsc --noEmit`、`npm run lint`、`npm run build`，均退出码 0。

---

## 任务 7：OcrService 编排

**文件：**
- 创建：`src/ocr/ocr.service.ts`

`src/ocr/ocr.service.ts`：

```ts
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

export const MAX_PAGE_CONCURRENCY = 5;
const MAX_ERROR_MESSAGE_LENGTH = 300;
const EMPTY_RESULT_RETRIES = 1;

interface PageSource {
  kind: SourceKind;
  totalPages: number;
  pages: ExtractionPageImage[];
}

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

function modelErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return `Model invocation failed: ${raw.slice(0, MAX_ERROR_MESSAGE_LENGTH)}`;
}

@Injectable()
export class OcrService {
  private readonly logger = new Logger(OcrService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly pdfRenderer: PdfRenderer,
    private readonly agentFactory: OcrAgentFactory,
  ) {}

  async extract(
    request: ExtractRequest,
  ): Promise<ApiSuccessResponse<ExtractResponseData>> {
    const startedAt = Date.now();
    const file = this.validateFile(request.file);
    const resolved = this.resolveSchema(request.body);
    const source = await this.loadPages(file, request.body);

    this.logger.log(
      `extract start: mime=${file.mimetype} size=${file.size} pages=${source.totalPages} kind=${source.kind}`,
    );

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

  private validateFile(file: UploadedFileLike | undefined): UploadedFileLike {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new AppError(ErrorCode.InvalidFile, 'Missing or empty file');
    }
    if (!isAllowedMimeType(file.mimetype)) {
      throw new AppError(
        ErrorCode.InvalidFile,
        `Unsupported file type: ${file.mimetype}`,
        { allowed: [...ALLOWED_MIME_TYPES] },
      );
    }
    return file;
  }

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

  private async loadPages(
    file: UploadedFileLike,
    body: ExtractRequestBody,
  ): Promise<PageSource> {
    const mimeType = file.mimetype as AllowedMimeType;

    if (mimeType !== AllowedMimeType.Pdf) {
      return {
        kind: SourceKind.Image,
        totalPages: 1,
        pages: [{ page: 1, mimeType, base64: file.buffer.toString('base64') }],
      };
    }

    const maxPages = readNumberConfig(
      this.config,
      EnvKey.MaxPdfPages,
      DEFAULT_MAX_PDF_PAGES,
    );
    const scale = Math.min(
      readNumberConfig(this.config, EnvKey.OcrPdfScale, DEFAULT_OCR_PDF_SCALE),
      MAX_PDF_RENDER_SCALE,
    );
    const rendered: RenderedPage[] = await this.pdfRenderer.renderPdfToImages(
      file.buffer,
      { maxPages, scale },
    );
    const totalPages = rendered.length;

    if (body.page === undefined || body.page === '') {
      return { kind: SourceKind.Pdf, totalPages, pages: rendered };
    }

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

  private async extractPages(
    agent: OcrAgent,
    pages: ExtractionPageImage[],
  ): Promise<Record<string, unknown>[]> {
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
    const results: Record<string, unknown>[] = pages.map(() => ({}));
    let nextIndex = 0;

    const worker = async (): Promise<void> => {
      while (nextIndex < pages.length) {
        const index = nextIndex;
        nextIndex += 1;
        const page = pages[index];
        results[index] = await this.extractSinglePage(agent, page);
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    return results;
  }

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

  private async invokeAgent(
    agent: OcrAgent,
    message: HumanMessage,
  ): Promise<unknown> {
    try {
      const response = await agent.invoke({ messages: [message] });
      return response.structuredResponse;
    } catch (error) {
      const reason = isTimeoutError(error)
        ? ModelErrorReason.Timeout
        : ModelErrorReason.ProviderError;
      this.logger.warn(`model invocation failed: reason=${reason}`);
      throw new AppError(ErrorCode.ModelError, modelErrorMessage(error), {
        reason,
      });
    }
  }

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
```

- [ ] **步骤 1：验证**

依次运行：`npx tsc --noEmit`、`npm run lint`、`npm run build`，均退出码 0。

---

## 任务 8：Controller、Module 与启动装配

**文件：**
- 创建：`src/ocr/ocr.controller.ts`、`src/ocr/ocr.module.ts`
- 修改：`src/app.module.ts`

`MAX_FILE_SIZE_MB` 需要从配置读取，但 `FileInterceptor` 的选项是装饰器期静态参数；因此由 `OcrModule` 通过 `MulterModule.registerAsync` 配置 `memoryStorage` 与 `limits.fileSize`，Controller 只写 `@UseInterceptors(FileInterceptor('file'))`。

`src/ocr/ocr.controller.ts`：

```ts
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

@Controller('ocr')
export class OcrController {
  constructor(private readonly ocrService: OcrService) {}

  @Post('extract')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file'))
  async extract(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: ExtractRequestBody,
  ): Promise<ApiSuccessResponse<ExtractResponseData>> {
    const request: ExtractRequest = { file: toUploadedFileLike(file), body };
    return this.ocrService.extract(request);
  }
}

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
```

`src/ocr/ocr.module.ts`：

```ts
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import {
  DEFAULT_MAX_FILE_SIZE_MB,
  EnvKey,
  readNumberConfig,
} from '../config/env';
import { OcrAgentFactory } from './agent/ocr-agent.factory';
import { OcrController } from './ocr.controller';
import { OcrService } from './ocr.service';
import { PdfRenderer } from './pdf/pdf-renderer';

@Module({
  imports: [
    MulterModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        storage: memoryStorage(),
        limits: {
          fileSize:
            readNumberConfig(
              config,
              EnvKey.MaxFileSizeMb,
              DEFAULT_MAX_FILE_SIZE_MB,
            ) *
            1024 *
            1024,
          files: 1,
        },
      }),
    }),
  ],
  controllers: [OcrController],
  providers: [OcrService, PdfRenderer, OcrAgentFactory],
})
export class OcrModule {}
```

`src/app.module.ts`：

```ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { validateEnv } from './config/env';
import { OcrModule } from './ocr/ocr.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    OcrModule,
  ],
  providers: [{ provide: APP_FILTER, useClass: AllExceptionsFilter }],
})
export class AppModule {}
```

> 说明：`MulterModule` 由 `@nestjs/platform-express` 导出（Nest 12.7.2 的 `multer.module.d.ts` 提供 `register` / `registerAsync`），`@nestjs/platform-express` 传递依赖 `multer@2.5.0`，类型由已安装的 `@types/multer` 提供。

- [ ] **步骤 1：构建与启动验证**

运行：`npm run build`
预期：退出码 0，生成 `dist/main.js`。

---

## 任务 9：完整验证

- [ ] **步骤 1：类型检查**

运行：`npx tsc --noEmit`
预期：退出码 0。

- [ ] **步骤 2：Lint**

运行：`npm run lint`
预期：退出码 0（0 警告 0 错误）。

- [ ] **步骤 3：构建**

运行：`npm run build`
预期：退出码 0，生成 `dist/main.js`。

- [ ] **步骤 4：手动 HTTP 冒烟（无需可用 LLM 即可验证错误分支）**

在项目根目录启动服务：

```bash
PORT=3998 LLM_BASE_URL=http://127.0.0.1:9/v1 LLM_API_KEY=sk-test LLM_MODEL=test-model node dist/main.js
```

在另一终端用 curl 验证（HTTP 状态均为 200，业务 `status`/`msg`/`data` 如下）：

```bash
# 缺少文件 -> status 0, msg "Missing or empty file", data.code INVALID_FILE
curl -s -X POST http://127.0.0.1:3998/ocr/extract -F "template=materialRequisition"

# 不支持的 MIME -> status 0, data.code INVALID_FILE, data.details.allowed 为允许的 MIME 列表
curl -s -X POST http://127.0.0.1:3998/ocr/extract -F "template=materialRequisition" -F "file=@note.txt;type=text/plain"

# 非法 schema -> status 0, data.code INVALID_SCHEMA
curl -s -X POST http://127.0.0.1:3998/ocr/extract -F "schema={invalid" -F "file=@x.png;type=image/png"

# 未知模板 -> status 0, data.code INVALID_SCHEMA, data.details.allowed=["materialRequisition"]
curl -s -X POST http://127.0.0.1:3998/ocr/extract -F "template=invoice" -F "file=@x.png;type=image/png"

# 自定义 schema 且 LLM 不可达 -> status 0, data.code MODEL_ERROR, data.details.reason=provider_error
curl -s -X POST http://127.0.0.1:3998/ocr/extract -F 'schema={"type":"object","properties":{"title":{"type":"string"}},"required":["title"]}' -F "file=@x.png;type=image/png"
```

- [ ] **步骤 5：真实模型冒烟（需要真实 LLM 配置，可选执行）**

在 `.env` 填入真实的 `LLM_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL`（模型需支持图片输入），运行 `npm run start:dev`，然后：

```bash
curl -X POST http://localhost:3000/ocr/extract \
  -F "template=materialRequisition" \
  -F "file=@requisition.png"
```

预期：HTTP 200，单页（图片或单页 PDF）响应 `{ "status": 1, "msg": "success", "data": { ... } }`，`data` 直接为抽取结果且含领料单模板全部字段；多页 PDF 响应 `{ "status": 1, "msg": "success", "data": { "data": [ { ... }, { ... } ] } }`，数组元素为各页抽取结果、不含 `page` 字段。

上传不支持类型（如 `.txt`）、非法 `schema` 或超过大小上限的文件时，HTTP 仍为 200，响应 `{ "status": 0, "msg": "...", "data": { "code": "..." } }` 且 `data.code` 为对应 `ErrorCode`。
