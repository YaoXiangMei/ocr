# NestJS + LangChain 文档识别 Agent 服务设计

- 日期：2026-12-18
- 状态：已实施（2026-12-18，不包含自动化测试代码）
- 范围：在空目录 `d:\project\ocr` 中新建一个最小可用的 NestJS HTTP 服务，接收图片或 PDF 上传，由 LangChain `createAgent` 工具调用循环结合多模态 LLM 按字段定义抽取结构化 JSON，同步返回结果。

## 1. 目标与非目标

### 目标

- 提供 `POST /ocr/extract` 同步接口：上传单张图片或 PDF，并指定内置模板（`materialRequisition`，领料单）或自定义 JSON Schema，返回结构化 JSON（单页为单条结果，多页 PDF 为按页数组）。
- 使用 `langchain` 的 `createAgent`（工具调用型 Agent 循环）+ `ChatOpenAI`（OpenAI 兼容接口）+ `responseFormat` 结构化输出。
- PDF 按页渲染为 PNG 后逐页交给模型，最终合并输出。
- 无数据库、无任务队列、无文件持久化；上传文件仅存在于内存中，请求结束即释放。
- HTTP 状态码无论成功或失败恒为 `200`，响应体用 `status: 1/0` 区分业务成功与失败；成功与失败均有统一响应体，提供 `.env.example` 与手动 curl 验证方式。

### 非目标（YAGNI）

- 不做登录鉴权、限流、审计日志与历史查询。
- 不做异步任务/轮询/SSE/WebSocket 流式输出。
- 不内置本地 OCR 引擎兜底，依赖所配置模型自带的视觉能力。
- 不做多轮对话记忆（不接 checkpointer）。
- 不提供无需文件上传的纯文本抽取模式。
- 不做多文件批量上传（每次请求一个文件）。

## 2. 已确认的决策

| 主题 | 决策 |
| --- | --- |
| Agent 用途 | OCR/文档解析，输出结构化 JSON |
| 输入输出 | 图片（png/jpg/jpeg/webp）或 PDF → 结构化 JSON |
| OCR 路线 | 多模态 LLM 直读图片，前提：所选模型支持视觉输入 |
| 调用方式 | 同步 REST：`POST /ocr/extract` |
| 持久化 | 无 |
| Agent 形态 | 工具调用型 Agent 循环 |
| 字段定义 | 内置模板 + 调用方自定义 JSON Schema |
| PDF 处理 | 逐页渲染为图片，逐页抽取后合并 |
| 技术选型 | TypeScript + NestJS 12 + LangChain 1.x `createAgent` + zod 4 + `unpdf` + `@napi-rs/canvas` + `ajv`；包管理器用 **npm** |
| 内置模板 | `materialRequisition`（领料单） |
| 响应约定 | HTTP 恒为 200；响应体统一为 `{ status, msg, data }`，`status` 为 `1` 成功、`0` 失败；成功时单页（图片或单页 PDF）`data` 直接为抽取结果对象，多页 PDF 为分页形态 `{ data: Record<string, unknown>[] }`；失败时 `data` 为 `{ code, details? }` |
| 代码风格 | 业务状态、错误码、模板名、MIME、文件类型、工具参数、错误原因等**能用枚举的地方统一使用 TypeScript `enum` 定义**，禁止散落字符串字面量 |
| 测试与配置 | 不编写自动化测试代码（不引入 Jest/supertest），通过 `.env.example`、构建/类型检查/lint 与手动 curl 冒烟验证 |

## 3. 技术栈与依赖

运行时（最新稳定版以安装时 npm 解析为准）：

- `@nestjs/core`、`@nestjs/common`、`@nestjs/platform-express`、`@nestjs/config`（NestJS 12.x）
- `reflect-metadata`、`rxjs`
- `langchain`（1.x，`createAgent`、`tool`、`toolStrategy`）
- `@langchain/openai`（`ChatOpenAI`，通过 `configuration.baseURL` 兼容任意 OpenAI 兼容端点）
- `@langchain/core`（`HumanMessage` 等消息类型）
- `zod`（4.x，结构化输出 schema）
- `unpdf` + `@napi-rs/canvas` + `pdfjs-dist`（Node 服务端 PDF 渲染为 PNG；Node 版本 24 已验证可用；`pdfjs-dist` 提供 Node 用 legacy build）
- `ajv`（以 draft-07 语法校验调用方传入的 JSON Schema 是否合法，再交由转换器检查支持子集）
- `multer`（随 `@nestjs/platform-express`，内存存储）

开发：`typescript`、`@nestjs/cli`、`@nestjs/schematics`、`@types/express`、`@types/multer`、`@types/node`、`oxlint` + `oxlint-tsgolint` + Prettier（与 NestJS 12 脚手架保持一致，不使用 ESLint，也不引入 Jest/ts-jest/supertest/@nestjs/testing）。

### 自定义 JSON Schema → zod 转换

`createAgent.responseFormat` 使用工具调用策略，调用方传入的 JSON Schema 无法直接用于 `toolStrategy` 的工具参数定义（工具参数必须是 zod schema 才能与 `tool()` 校验和 `structuredResponse` 一致），因此模型需要 zod 4 schema。

- 支持调用方传入 JSON Schema 的常用子集：`type`（object/array/string/number/integer/boolean/null）、`properties`、`required`、`items`、`enum`、`description`、`additionalProperties: false`（映射为 `strict` 语义）、`anyOf`（仅限简单联合）。
- 转换规则：
  - `object` → `z.object({...})`（属性均 optional，除非在 `required` 中）；有 `additionalProperties: false` 时 `.strict()`，否则使用 zod 默认行为（未知键被剥离，不写入结果）。
  - `array` → `z.array(itemSchema)`；`enum` → `z.enum([...])`（仅字符串枚举，其余用 `z.union` 字面量）。
  - `integer` → `z.number().int()`；`string`/`number`/`boolean` → 对应基础类型；`null` → `z.null()`。
  - `description` 透传到 `.describe()`。
- 边界与安全约束：
  - 仅允许上述 8 个关键字；其他关键字（如 `pattern`、`$ref`、`patternProperties`、`$schema` 等）抛出 `AppError`（`ErrorCode.InvalidSchema`，业务失败，HTTP 200、`status: ApiStatus.Failure`），并通过 `details.path` 给出路径（如 `$`、`$.properties.a`、`$.required`）。
  - 先用 Ajv 的 `validateSchema` 校验 JSON Schema 合法性；Ajv 校验抛出的异常（如未知 `$schema`）统一收敛为 `INVALID_SCHEMA`，不泄漏为 `INTERNAL_ERROR`。
  - `anyOf` 只能与 `description` 同现，不能与 `type`、`properties` 等同级关键字混用；`enum` 可与 `type`/`description` 同现，但枚举值必须匹配 `type`。
  - `required` 中的属性必须在 `properties` 中**自有**存在（用 `hasOwnProperty`，避免 `toString`/`constructor`/`__proto__` 等原型链属性欺骗）。
  - 属性名允许 `__proto__`（shape 用 `Object.create(null)` 创建，不静默丢失字段）。
  - 顶层 schema 必须是 `type: "object"`，且转换结果必须是 `z.ZodObject`（顶层 `anyOf`/`enum` 不能绕过 object 约束），否则抛出 `ErrorCode.InvalidSchema`。

## 4. 项目结构

```text
ocr/
├── src/
│   ├── main.ts                      # 启动、读取端口并监听
│   ├── app.module.ts                # 根模块，加载 ConfigModule、OcrModule，注册 APP_FILTER
│   ├── common/
│   │   ├── enums.ts                 # 通用枚举：ApiStatus、ErrorCode
│   │   ├── errors.ts                # AppError 类（携带 ErrorCode）
│   │   └── all-exceptions.filter.ts # 统一响应体过滤器
│   ├── config/
│   │   └── env.ts                   # EnvKey 枚举、默认值、validateEnv、readNumberConfig、readStringConfig
│   └── ocr/
│       ├── ocr.module.ts
│       ├── ocr.controller.ts        # POST /ocr/extract
│       ├── ocr.service.ts           # 编排：取图 → 抽取 → 合并
│       ├── enums.ts                 # OCR 领域枚举：TemplateName、AllowedMimeType、SourceKind、ModelErrorReason、InspectAspect、PdfImageFormat
│       ├── dto/
│       │   └── extract-request.dto.ts  # multipart 请求字段的 TS 类型与手工校验函数（不引入 class-validator）
│       ├── schemas/
│       │   ├── index.ts             # 模板注册表 getTemplateSchema(name: TemplateName)
│       │   ├── material-requisition.ts # 领料单 zod schema 与字段说明
│       │   └── json-schema.ts       # jsonSchemaToZod、parseCustomSchema、stableStringify
│       ├── pdf/
│       │   └── pdf-renderer.ts      # renderPdfToImages(buffer, { maxPages, scale }): Promise<RenderedPage[]>
│       ├── agent/
│       │   ├── ocr-agent.factory.ts # 根据 zod schema 创建 createAgent 实例
│       │   └── tools/
│       │       └── inspect-image.tool.ts # Agent 可调用的辅助工具
│       └── types.ts                 # ExtractResponseData、RenderedPage 等共享类型
├── .env.example
├── package.json
└── tsconfig.json
```

### 4.1 枚举定义

所有参与协议、分支判断的固定取值均以 TypeScript `enum` 定义，代码内引用枚举成员而非字符串/数字字面量；响应 JSON 中的值就是枚举成员的值。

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

- 成功响应 `ApiSuccessResponse<ExtractResponseData>` 与错误响应 `ApiErrorResponse` 的 `status` 字段类型为 `ApiStatus`，错误 `data.code` 字段类型为 `ErrorCode`。`ExtractResponseData` 为单页结果 `Record<string, unknown>` 与多页分页结果 `ExtractPagedResultData`（`{ data: Record<string, unknown>[] }`）的联合类型。
- 允许的 MIME 校验使用 `Object.values(AllowedMimeType)`，不另写字符串数组。
- 错误响应的 `data.details.reason` 取 `ModelErrorReason` 枚举值。
- `inspect_image` 工具的参数 `aspect` 使用 `z.enum(InspectAspect)`（zod 4 直接支持 TS enum），`PdfRenderer` 的 `format` 固定用 `PdfImageFormat.Png`。
- `template` 表单字段解析后转换为 `TemplateName`（不匹配任何成员时抛 `ErrorCode.InvalidSchema`）。
- `src/ocr/agent/tools/inspect-image.tool.ts` 中工具名定义为 `export enum OcrToolName { InspectImage = 'inspect_image' }`，工具注册统一引用 `OcrToolName.InspectImage`。

> 说明：第三方库回调约定使用的字面量不强行枚举，例如 LangChain 内容块的 `type: 'text' | 'image'`、`ChatOpenAI` 的 `role: 'user'` 等；它们直接来自库的联合类型，不属于业务枚举。

## 5. 接口契约

### 5.1 `POST /ocr/extract`

- Content-Type：`multipart/form-data`
- 表单字段：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `file` | 是 | 单个文件：MIME 必须属于 `AllowedMimeType` 枚举（`image/png`、`image/jpeg`、`image/webp`、`application/pdf`） |
| `template` | 否 | `TemplateName` 枚举值，当前仅 `materialRequisition`（领料单）；传入 `schema` 时忽略 |
| `schema` | 否 | JSON Schema 字符串（multipart 文本字段，服务端 `JSON.parse` 解析）；顶层必须为 `object` |
| `page` | 否 | 仅对 PDF 生效：只处理第 N 页（从 1 开始），默认处理全部页；图片请求忽略此字段 |

`template` 与 `schema` 必须至少提供一个；同时提供时 `schema` 优先。

### 5.2 成功响应

HTTP 状态码固定为 `200`，业务成功由响应体 `status: 1`（`ApiStatus.Success`）表示，外层统一为 `{ status, msg, data }`，成功时 `msg` 固定为 `"success"`（`SUCCESS_MESSAGE`）。`data` 的形态取决于结果数量：单页（图片或单页 PDF，含指定 `page` 的 PDF）时 `data` 直接为抽取结果对象；多页 PDF 时 `data` 为 `{ data: Record<string, unknown>[] }`（分页形态）。不返回 `source`、`template`、`page` 等元信息。

单页结果（图片、单页 PDF 或指定 `page`）：

```json
{
  "status": 1,
  "msg": "success",
  "data": { "department": "固体制剂车间", "code": "...", "items": [] }
}
```

多页 PDF 结果（分页形态）：

```json
{
  "status": 1,
  "msg": "success",
  "data": {
    "data": [
      { "department": "固体制剂车间", "code": "...", "items": [] },
      { "department": "固体制剂车间", "code": "...", "items": [] }
    ]
  }
}
```

- 顶层 `msg` 固定为 `"success"`；单页时 `data` 直接为抽取结果对象，多页时 `data` 为 `{ data: [...] }`，数组元素即各页抽取结果，按页序排列，不含 `page` 字段。
- 自定义 schema 时抽取结果（单页 `data` 或多页 `data[].data[]` 的元素）的键结构由 schema 决定。
- 多页 PDF 每页独立抽取，不做跨页字段合并或去重；汇总字段需要调用方根据页面结果自行判断。

### 5.3 内置模板字段

模板名 `materialRequisition`（领料单），字段结构：

- 顶部信息：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `department` | `string \| null` | 领料部门 |
| `code` | `string \| null` | 代码 |
| `productNameSpec` | `string \| null` | 产品品名规格 |
| `productBatchNo` | `string \| null` | 产品批号 |

- 明细行 `items`（数组，每行字段如下）：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `seq` | `string \| null` | 序号（保留原文前导零，如 `"01"`） |
| `code` | `string \| null` | 代码 |
| `materialName` | `string \| null` | 物料名称 |
| `spec` | `string \| null` | 规格（空项填 `null`，符号如 `-` 按原文保留） |
| `unit` | `string \| null` | 单位 |
| `requestedQuantity` | `number \| null` | 请领数量 |
| `actualQuantity` | `number \| null` | 实发数量 |
| `batchOrIncomingNo` | `string \| null` | 批号或进厂编号 |
| `reportNo` | `string \| null` | 报告编号 |

- 底部信息：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `remarks` | `string \| null` | 备注 |
| `preparedBy` | `string \| null` | 制单（签名，按原文识别，无法辨认填 `null`） |
| `approvedBy` | `string \| null` | 审批（签名） |
| `warehouseKeeper` | `string \| null` | 仓管员（签名） |
| `reviewer` | `string \| null` | 复核人（签名） |
| `receiver` | `string \| null` | 领料人（签名） |

每个字段带中文 `.describe()` 说明；字段类型统一写成可空（`: string | null` 对应 zod `.nullable()`），即字段必须输出、缺失时为 `null`；`items` 允许为 `null` 或数组。数量列按数字输出（手写数字中的小数点保留），被打码或无法辨认的内容填 `null`，禁止编造；底部印刷的联次说明（“第一联 车间-白 第二联 仓库-红 第三联 财务-绿”）不属于字段，忽略。自定义 `schema` 则严格按 JSON Schema 的 `required` 决定是否必填。

### 5.4 错误响应

HTTP 状态码同样固定为 `200`，业务失败由响应体 `status: 0`（`ApiStatus.Failure`）表示，外层统一为 `{ status, msg, data }`：`msg` 为可读错误说明，`data` 为 `{ code, details? }`（`ApiErrorData`）：

```json
{
  "status": 0,
  "msg": "Unsupported file type: text/plain",
  "data": {
    "code": "INVALID_FILE",
    "details": { "allowed": ["image/png", "image/jpeg", "image/webp", "application/pdf"] }
  }
}
```

| `data.code`（`ErrorCode` 枚举） | 场景 |
| --- | --- |
| `INVALID_FILE` | 缺少 file、类型不支持、文件为空、PDF 页数超过 `MAX_PDF_PAGES`、PDF 解析/渲染失败 |
| `INVALID_SCHEMA` | 未提供 `template` 和 `schema`、模板名不存在、JSON Schema 非法或不支持、顶层非 object |
| `INVALID_PAGE` | `page` 非正整数或超出 PDF 页数 |
| `MODEL_ERROR` | LLM 供应商报错、超时、Agent 未返回 `structuredResponse` |
| `FILE_TOO_LARGE` | 超过上传大小上限（Multer 抛 `LIMIT_FILE_SIZE`） |
| `REQUEST_ERROR` | 其他未归类的请求异常（如 Multer 解析失败、未知路由外的框架 4xx） |
| `INTERNAL_ERROR` | 未预期异常 |

错误映射由全局 `AllExceptionsFilter` 完成：业务 `AppError` 携带 `ErrorCode`，输出 `msg` 为异常消息、`data.code` 为错误码、`data.details` 为详情（无详情时省略）；Multer 的 `LIMIT_FILE_SIZE` 映射为 `ErrorCode.FileTooLarge`（无 `details`）；其余 `HttpException` 按 4xx/5xx 归类为 `ErrorCode.RequestError`（`data.details: { statusCode }`）或 `ErrorCode.InternalError`；未知异常记录日志并返回 `ErrorCode.InternalError`。所有错误响应 HTTP 状态均为 `200`，HTTP 状态不再承载业务语义。

## 6. 数据流与核心流程

1. 客户端 `POST /ocr/extract`（multipart）。
2. `OcrController` 接收 multer 内存文件与字段，调用 `OcrService.extract(request)`。
3. `OcrService.extract`：
   - 解析字段定义：`schema` 存在时用 `jsonSchemaToZod(schema)` 转成 zod schema；否则将 `template` 解析为 `TemplateName` 枚举并从模板注册表取 zod schema。都不合法则抛 `ErrorCode.InvalidSchema`。
   - 取图：
     - 图片 MIME → `[{ page: 1, mimeType, base64 }]`，`SourceKind.Image`。
     - PDF → `PdfRenderer.renderPdfToImages(buffer, { maxPages, scale })` → `RenderedPage[]`（每页 PNG base64）；渲染前先读取页数，超过 `maxPages`（`MAX_PDF_PAGES`，默认 5）立即抛 `ErrorCode.InvalidFile`，不渲染任何页；`scale` 取 `OCR_PDF_SCALE`（默认 2）并钳制到 `MAX_PDF_RENDER_SCALE = 4`。按 `page` 参数过滤，越界抛 `ErrorCode.InvalidPage`。
   - 对每一页调用 `OcrAgentFactory.getAgent(zodSchema)` 获取或构建 Agent（按 schema 结构做进程内缓存，避免每次请求重建），并 `agent.invoke({ messages: [humanMessage] })`。
   - `humanMessage` 使用 `new HumanMessage({ contentBlocks: [{ type: 'text', text: ... }, { type: 'image', mimeType, data: base64 }] })`（LangChain v1 标准内容块，由 `ChatOpenAI` 映射到 OpenAI 兼容的 `image_url` data URI）。
   - 从 `result.structuredResponse` 取结果；为 `undefined` 时重试一次，仍失败抛 `ErrorCode.ModelError`（`reason` 为 `ModelErrorReason.EmptyStructuredResponse`）。
   - 多页按页序收集为结果数组 `Record<string, unknown>[]`；结果长度为 1 时取该结果对象作为 `data`，否则返回 `{ data: results }`。
4. 返回 HTTP 200 + `{ status: ApiStatus.Success, msg: SUCCESS_MESSAGE, data: ExtractResponseData }`：单页 `data` 直接为抽取结果对象，多页 `data` 为 `{ data: Record<string, unknown>[] }`。

### 并发策略

- 单文档多页默认**串行**处理（`MAX_PDF_PAGES` 默认 5，串行便于控制供应商限流，行为可预测）；通过环境变量 `OCR_PAGE_CONCURRENCY`（默认 1）控制并发数 1–5。实现上对页面做有限并发：按并发数分批执行，保持结果按页序排列。

### Agent 设计细节

- `OcrAgentFactory`：
  - 模型：`new ChatOpenAI({ model: env.LLM_MODEL, apiKey: env.LLM_API_KEY, configuration: { baseURL: env.LLM_BASE_URL }, timeout: env.LLM_TIMEOUT_MS })`。
  - `createAgent({ model, tools: [inspectImageTool], systemPrompt, responseFormat: toolStrategy(zodSchema) })`。
  - `systemPrompt` 说明：你是文档识别助手，根据用户消息中的页面图片抽取符合字段定义的 JSON；只填写图片中可见或可合理推断的信息，缺失填 `null`，不要编造；必要时调用工具辅助检查。
  - `responseFormat` 显式使用 `toolStrategy(zodSchema)`，因为 OpenAI 兼容端点的原生结构化输出支持不确定；工具调用策略对兼容端点更通用。工具校验失败时 LangChain 默认把错误反馈给模型并重试，`handleError` 默认 `true`。
  - 缓存键：对 `z.toJSONSchema(schema)` 的结果做键名递归排序（并把 `required` 数组排序）后的规范化 JSON 序列化（等价 schema 即使键或 `required` 顺序不同也命中同一缓存）；简单 `Map`，上限 20 条，超限时清空（简化实现）。
- 工具 `OcrToolName.InspectImage`（`inspect_image`）：
  - 使用 `langchain` 的 `tool()` 定义，名称取 `OcrToolName.InspectImage`，参数 `{ aspect: InspectAspect }`（zod schema 为 `z.object({ aspect: z.enum(InspectAspect) })`，取值 `header`/`items`/`footer`，用于提示模型关注页面顶部/明细表/底部）。
  - 行为：不返回图像本身（避免重复计费），仅返回提示模型重新审视页面图片中 `aspect` 指定区域的说明文本，便于模型调用工具后修正抽取结果；作用是建立 Agent 工具调用循环，并保留后续替换为真实工具（如区域裁剪、视觉放大）的位置。
  - 工具不依赖每页上下文，因此可安全地随 Agent 实例缓存复用；实现时记录调用日志（工具名与 `aspect`）。

## 7. 校验与约束

- 文件大小上限：`MAX_FILE_SIZE_MB` 默认 10MB（multer `limits.fileSize`），超出返回 `status: ApiStatus.Failure`、`data.code: ErrorCode.FileTooLarge`。
- PDF 页数上限：`MAX_PDF_PAGES` 默认 5，超出返回 `status: ApiStatus.Failure`、`data.code: ErrorCode.InvalidFile`。
- 允许的 MIME：来源为 `AllowedMimeType` 枚举（`image/png`、`image/jpeg`、`image/webp`、`application/pdf`）。仅以 multer 解析出的 `file.mimetype` 对照 `Object.values(AllowedMimeType)` 判定文件类型，不依据文件扩展名。
- 一次请求仅允许一个文件（`FileInterceptor('file')`）。
- PDF 渲染：`unpdf` 的 `getDocumentProxy` + `renderPageAsImage`，传入 `canvasImport: () => import('@napi-rs/canvas')`，`scale` 默认 2（可按 `OCR_PDF_SCALE` 配置），`format: PdfImageFormat.Png`；渲染后拿到字节转 base64；渲染结束调用 `pdf.loadingTask.destroy()`。按 `unpdf` 文档在 Node 中先 `definePDFJSModule(() => import('pdfjs-dist/legacy/build/pdf.mjs'))`（作为 `pdf-renderer.ts` 模块初始化）。
- 内存：渲染后的页图在请求处理完成后不再持有引用；页数上限同时限制了峰值内存。

## 8. 错误处理与边界

- 上传不是文件、空文件、类型不在允许列表 → HTTP 200，`status: ApiStatus.Failure`、`data.code: ErrorCode.InvalidFile`。
- `template` 不在 `TemplateName` 枚举且未提供合法 `schema` → HTTP 200，`status: ApiStatus.Failure`、`data.code: ErrorCode.InvalidSchema`。
- 自定义 schema 不是合法 JSON、顶层不是 `object`、含不支持关键字、`required` 引用了不存在属性 → HTTP 200，`status: ApiStatus.Failure`、`data.code: ErrorCode.InvalidSchema`，`data.details` 给出原因路径。
- PDF 损坏无法解析或页面渲染失败 → HTTP 200，`status: ApiStatus.Failure`、`data.code: ErrorCode.InvalidFile`（PDF 解析/渲染错误）。
- LLM 调用超时/网络错误/供应商 4xx/5xx → HTTP 200，`status: ApiStatus.Failure`、`data.code: ErrorCode.ModelError`，不暴露供应商密钥与原始堆栈；`msg` 为经过截断的错误摘要，`data.details` 仅含安全摘要，如 `{ reason: ModelErrorReason.Timeout }` 或 `{ reason: ModelErrorReason.ProviderError }`。
- Agent 正常结束但 `structuredResponse` 为空：重试一次，第二次仍为空 → HTTP 200，`status: ApiStatus.Failure`、`data.code: ErrorCode.ModelError`（`data.details: { reason: ModelErrorReason.EmptyStructuredResponse }`）。
- 客户端断开或超时（请求超时由 Nest 默认行为处理；不额外实现取消）。
- 日志：使用 Nest `Logger`，记录请求入口、文件类型/大小、页数、耗时与错误码（取 `data.code`）；不记录文件内容、base64 与 API Key。

## 9. 配置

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

- 使用 `@nestjs/config` 的 `ConfigModule.forRoot({ isGlobal: true, validate: validateEnv })`。
- 启动时校验必需项：`LLM_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL`；缺失或为空白则启动失败并给出清晰错误 `Missing required environment variable: <KEY>`。
- 模型必须支持图片输入（vision）；服务不探测模型能力。若配置的模型不接受图片，模型调用会失败并返回 HTTP 200、`status: ApiStatus.Failure`、`data.code: ErrorCode.ModelError`，其 `msg` 说明供应商返回的错误摘要。

## 10. 测试与验证方式

本项目**不编写自动化测试代码**：不引入 Jest / ts-jest / supertest / `@nestjs/testing`，不创建 `*.spec.ts`、`test/`、`__mocks__/` 目录，也不配置 Jest 配置文件与测试脚本。

改为静态检查与手动冒烟验证：

- 静态检查：
  - `npx tsc --noEmit`：类型检查通过。
  - `npm run lint`（`oxlint --type-aware src`）：0 警告 0 错误。
  - `npm run build`（`nest build`）：退出码 0。
- 手动 HTTP 冒烟（启动 `dist/main.js`，无需可用 LLM 即可验证错误分支）：
  - 缺少 `file` → HTTP 200，`status: 0`，`data.code: INVALID_FILE`，`msg: "Missing or empty file"`；
  - 不支持的 MIME（如 `text/plain`）→ HTTP 200，`status: 0`，`data.code: INVALID_FILE`，`data.details.allowed` 为允许的 MIME 列表；
  - 非法 `schema`（如 `{invalid`）→ HTTP 200，`status: 0`，`data.code: INVALID_SCHEMA`；
  - 未知 `template`（如 `invoice`）→ HTTP 200，`status: 0`，`data.code: INVALID_SCHEMA`，`data.details.allowed` 为 `["materialRequisition"]`；
  - LLM 不可达或报错 → HTTP 200，`status: 0`，`data.code: MODEL_ERROR`，`data.details.reason` 为 `provider_error` 或 `timeout`。
- 真实模型冒烟（需配置支持 vision 的模型，可选执行）：见第 11 节。

### 不包含

- 不编写自动化测试代码（单元测试、e2e 测试均不创建）。
- 不做性能/压测。
- 不写真实调用外部多模态模型的集成脚本（由手动 curl `/ocr/extract` 验证）。

## 11. 验收方式

1. `npx tsc --noEmit` 与 `npm run build` 通过。
2. `npm run lint` 0 警告 0 错误。
3. 无 LLM 配置时启动应用验证错误分支（HTTP 均为 200，响应体为 `{ status: 0, msg, data: { code, details? } }`，对应 `ErrorCode`）。
4. 配置真实 `LLM_BASE_URL`/`LLM_API_KEY`/`LLM_MODEL`（支持 vision）后，启动 `npm run start:dev`，用 curl 上传一张领料单图片和一份多页 PDF：图片返回 `{ status: 1, msg: "success", data: {...} }`，多页 PDF 返回 `{ status: 1, msg: "success", data: { data: [...] } }`，抽取结果符合领料单模板结构。
5. 上传非法类型/超大文件/非法 schema，HTTP 均为 200 且响应体为 `{ status: 0, msg, data: { code, details? } }`。
