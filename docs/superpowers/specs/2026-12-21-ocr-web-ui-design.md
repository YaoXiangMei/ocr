# OCR 上传解析前端页面设计

- 日期：2026-12-21
- 状态：待实施
- 范围：在 `web/upload.html` 新增一个纯 HTML 单文件前端页面，用于选择文件并调用现有 `POST /ocr/extract` 接口，将返回的领料单解析结果以结构化方式展示。后端仅做必要的 CORS 配置改动。

## 1. 背景与目标

现有后端为 NestJS 服务 `d:\project\ocr`，唯一接口为 `POST /ocr/extract`（multipart），HTTP 恒返回 200，响应体为 `{ status, msg, data }`：

- 成功（`status: 1`）：`data` 在单页时直接是领料单结果对象，多页 PDF 时为 `{ data: [结果对象, ...] }`。
- 失败（`status: 0`）：`data` 为 `{ code, details? }`。

目前页面没有任何前端界面。本次目标：

- 提供一个单独打开即可使用的 HTML 页面，选择图片或 PDF 调用解析接口。
- 使用内置模板 `materialRequisition`（领料单）。
- 解析成功后用结构化方式展示领料单字段。
- 页面完全在一个 HTML 文件内，通过 CDN 引入依赖，不引入构建工具与 npm 依赖。

非目标（YAGNI）：

- 不做自定义 JSON Schema 输入、不做 `page` 页码输入。
- 不做原始 JSON 视图/复制/下载。
- 不做前端文件类型/大小校验（仅依赖 `accept` 提示与后端校验）。
- 不做历史记录、批量上传、移动端专门适配。
- 不拆分多文件、不引入打包构建。

## 2. 已确认的决策

| 主题 | 决策 |
| --- | --- |
| 访问方式 | 独立 HTML 文件（`web/upload.html`），浏览器直接打开；后端开启 CORS |
| 依赖加载 | CDN 引入固定版本：Vue 3 ESM 浏览器构建、Element Plus ESM 完整构建及 CSS、Tailwind Play CDN |
| 输入项 | 仅内置模板 `materialRequisition`，固定随请求提交 |
| 文件限制 | `accept=".png,.jpg,.jpeg,.webp,.pdf"` 仅做选择过滤，不做前端校验 |
| 结果展示 | 仅结构化展示（顶部信息、明细表、底部信息），不提供 JSON 视图 |
| 错误展示 | 展示 `msg` 与 `data.code`，不展示 `details` |
| 接口地址 | 页面内可编辑，默认 `http://localhost:3000` |
| 多页 PDF | 按页 Tab 展示，每页沿用同一结构化布局 |

## 3. 技术方案

### 3.1 文件与依赖

- 新增 `web/upload.html`（单文件）。
- CDN 依赖（URL 中固定具体版本号，不使用 `@latest`，避免 CDN 升级导致页面失效；实施时确认所用版本可正常访问）：
  - Vue 3：`vue.esm-browser.prod.js`
  - Element Plus：`index.full.mjs` 与对应 CSS
  - Tailwind CSS：`https://cdn.tailwindcss.com`
- 页面代码写在 `<script type="module">` 中，使用 Vue 3 Composition API（`createApp` + `setup()` 或内联模板）。

### 3.2 后端改动

- `src/main.ts` 中调用 `app.enableCors()`，允许跨源访问 `POST /ocr/extract`。
- 其他后端代码不变。

## 4. 页面结构

页面自上而下四块：

1. **标题与接口地址**：标题文字 + `el-input` 输入接口基础地址（默认 `http://localhost:3000`），请求时拼成 `${apiBase}/ocr/extract`。
2. **上传区**：隐藏的原生 `<input type="file">` 由“选择文件”按钮触发；自定义展示已选文件名与清空操作；`accept=".png,.jpg,.jpeg,.webp,.pdf"`。
3. **操作区**：“开始解析”按钮；请求中显示 loading 并禁用。
4. **结果区**：
   - 成功：顶部信息、明细表、底部信息；多页时用 `el-tabs` 按页展示。
   - 失败：`el-alert` 显示 `msg` 与 `data.code`。

## 5. 请求流程与数据映射

1. 点击“开始解析”：
   - 未选择文件 → 提示“请先选择文件”，不发请求。
   - 用 `FormData` 提交：`file` 为选中文件，`template` 固定为 `materialRequisition`。
   - 使用 `fetch` 向 `${apiBase}/ocr/extract` 发起 `POST`，请求体为 `formData`。
2. 解析响应：
   - 先读取 JSON，再按 `status` 判断。
   - `status === 1` → 保存 `data` 为结果，清除错误。
   - `status === 0` → 保存 `msg` 与 `data.code` 为错误，清除结果。
   - 网络异常或 JSON 解析失败 → 显示通用错误“请求失败，无法连接服务”。
3. 请求结束用 `finally` 关闭 loading。
4. 数据形态判断：`data` 中若 `Array.isArray(data.data)` 视为多页，否则视为单页。

## 6. 结构化展示规则

- **顶部信息**（`el-descriptions`）：`department`、`code`、`productNameSpec`、`productBatchNo`。
- **明细表**（`el-table`）：`items`，列依次为 `seq`、`code`、`materialName`、`spec`、`unit`、`requestedQuantity`、`actualQuantity`、`batchOrIncomingNo`、`reportNo`；`items` 为空时显示“暂无明细”。
- **底部信息**（`el-descriptions`）：`remarks`、`preparedBy`、`approvedBy`、`warehouseKeeper`、`reviewer`、`receiver`。
- 字段值为 `null`/`undefined` 时统一显示 `—`。
- 多页 PDF：`el-tabs` 标签为“第 1 页”“第 2 页”……按数组顺序对应页序，每页内部结构相同。

## 7. 状态处理

- 重新选择文件或再次提交时，清空上一次的结果与错误。
- 提交期间按钮 loading 且禁用，防止重复提交。
- 页面错误提示不展示 `details`，只展示 `msg` 与 `data.code`。

## 8. 验证方式

- 后端：`npx tsc --noEmit`、`npm run lint`、`npm run build` 通过。
- 页面：启动后端后直接用浏览器打开 `web/upload.html`：
  - 未选文件点击解析 → 出现提示，不发请求。
  - 上传合法图片/PDF 且模型可用 → 结构化结果正确展示；多页 PDF 出现分页 Tab。
  - 上传非法类型或模型不可达 → 展示 `msg` 与 `data.code`。
- 不编写自动化测试。
