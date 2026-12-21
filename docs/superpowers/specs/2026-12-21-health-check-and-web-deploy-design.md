# 健康检查接口与 HTML 页面部署设计

- 日期：2026-12-21
- 状态：待实施
- 范围：为 OCR 后端新增健康检查接口 `GET /api/health`；为 `web/upload.html` 提供独立 Nginx 静态站点配置（域名 `ocr.meixiaoxiang.top`）。不改动现有 OCR 业务逻辑与已有接口响应格式。

## 1. 背景与目标

当前项目为 NestJS 12 + TypeScript 6 的 OCR 提取服务，统一 `/api` 前缀，唯一业务接口为 `POST /api/ocr/extract`。Docker 部署已使用 `node:24-alpine` 单阶段镜像，宿主机端口 `3100` 映射容器 `3000`；Nginx 已在 `nginx/api.ocr.meixiaoxiang.top.conf` 中将 `api.ocr.meixiaoxiang.top` 的 `/api/` 反向代理到容器。前端页面 `web/upload.html` 目前需要浏览器直接打开，默认接口地址在工作区已改为 `http://api.ocr.meixiaoxiang.top`（尚未提交）。

本次目标：

- 新增健康检查接口 `GET /api/health`，返回统一响应格式，用于运维探活与人工排查（不调用大模型）。
- 新增独立 Nginx 站点配置，托管 `web/upload.html`，域名 `ocr.meixiaoxiang.top`，根路径 `/` 直接打开页面。
- 同步更新 README 说明；不引入 Docker HEALTHCHECK、restart、资源限制等增强项（YAGNI）。

非目标：

- 不做依赖深度检查（不检查模型服务连通性、数据库等）。
- 不修改现有 `POST /api/ocr/extract` 行为与响应格式。
- 不将页面打包进后端 Docker 镜像（`.dockerignore` 继续排除 `web`）。
- 不新增前端构建工具或拆分页面文件。

## 2. 已确认的决策

| 主题 | 决策 |
| --- | --- |
| 健康检查用途 | 运维/Nginx 探活 + 人工排查，只反映进程存活与配置就绪 |
| 接口路径 | `GET /api/health`（位于全局 `/api` 前缀下） |
| 响应格式 | 统一响应：`{ status: 1, msg: "success", data: { status: "ok", uptime: number } }`，HTTP 恒 200 |
| 页面部署方式 | 不随后端镜像，独立由服务器 Nginx 直接托管静态文件 |
| 页面域名 | `ocr.meixiaoxiang.top` |
| 页面访问路径 | 根路径 `/` 直接打开页面（Nginx `index upload.html;`） |
| 服务器静态目录 | `/mnt/website/front-end/test/ocr/web` |
| 方案 | 方案一最小可用：仅健康检查接口 + 页面 Nginx 配置 + 文档 |

## 3. 文件与职责

| 文件 | 动作 | 职责 |
| --- | --- | --- |
| `src/health/health.controller.ts` | 新增 | 提供 `GET /api/health` 健康检查接口 |
| `src/health/types.ts` | 新增 | 定义 `HealthResponseData` 响应数据类型 |
| `src/health/enums.ts` | 新增 | 健康状态取值枚举 `HealthStatus` |
| `src/health/health.module.ts` | 新增 | 组装健康检查控制器 |
| `src/app.module.ts` | 修改 | 引入 `HealthModule` |
| `nginx/ocr.meixiaoxiang.top.conf` | 新增 | 托管 `web/upload.html` 的独立静态站点配置 |
| `README.md` | 修改 | 补充健康检查接口与 HTML 页面部署说明 |

### 3.1 健康检查接口

- 路由：`@Controller('health')` + `@Get()`，加上全局前缀 `/api` 后为 `GET /api/health`。
- 返回类型：`ApiSuccessResponse<HealthResponseData>`，沿用 `src/common/errors.ts` 的 `ApiSuccessResponse` 与 `SUCCESS_MESSAGE`。
- 响应体：
  ```json
  { "status": 1, "msg": "success", "data": { "status": "ok", "uptime": 12.34 } }
  ```
  其中 `uptime` 为 Node 进程已运行秒数（`process.uptime()`）。
- 健康状态字符串使用 TS enum（遵循项目业务取值用 enum 的约定）：在 `src/health/enums.ts` 中定义 `HealthStatus { Ok = 'ok' }`。
- 不调用 `ConfigService`、不访问模型服务、不读文件，纯内存计算，响应快速。
- 不依赖异常过滤器：该接口不抛业务错误；若出现未预期错误由现有全局过滤器兜底。

### 3.2 页面 Nginx 配置 `nginx/ocr.meixiaoxiang.top.conf`

```nginx
server {
    listen       80;
    server_name  ocr.meixiaoxiang.top;

    root   /mnt/website/front-end/test/ocr/web;
    index  upload.html;

    location / {
        try_files $uri $uri/ =404;
    }
}
```

- `root` 为服务器上部署 `web/` 内容的目录（用户确认 `/mnt/website/front-end/test/ocr/web`，与现有 PHP 项目的 `/mnt/website/server-end/test/...` 目录风格一致）。
- `index upload.html;` 使访问 `/` 直接返回 `upload.html`。
- 页面内 CDN 资源（Vue、Element Plus、Tailwind）由浏览器直连外网，Nginx 不代理。
- 页面默认接口地址为 `http://api.ocr.meixiaoxiang.top`（已在工作区 `web/upload.html` 修改，需随本次一起处理），请求路径为 `/api/ocr/extract`，跨域由后端 `app.enableCors()` 放行。

### 3.3 部署步骤（写入 README）

1. 服务器上创建目录 `/mnt/website/front-end/test/ocr/web`，将 `web/upload.html` 上传到该目录。
2. 将 `nginx/ocr.meixiaoxiang.top.conf` 放入 OpenResty/Nginx 配置 include 目录（如 `conf.d/`）。
3. 执行校验与热加载：`openresty -t && openresty -s reload`（或 `nginx -t && nginx -s reload`）。
4. 浏览器访问 `http://ocr.meixiaoxiang.top/` 应直接打开上传页面。
5. 域名 `ocr.meixiaoxiang.top` 的 DNS A 记录需指向服务器公网 IP。

## 4. 数据流

1. 运维/探活工具请求 `GET http://api.ocr.meixiaoxiang.top/api/health`（或直连容器 `http://localhost:3100/api/health`）；
2. Nginx 将 `/api/health` 反向代理到 `127.0.0.1:3100/api/health`；
3. NestJS `HealthController` 返回 `{ status: 1, msg: "success", data: { status: "ok", uptime } }`（HTTP 200）。

页面访问链路：

1. 浏览器请求 `http://ocr.meixiaoxiang.top/`；
2. 服务器 Nginx 直接返回 `/mnt/website/front-end/test/ocr/web/upload.html`；
3. 页面加载 CDN 的 Vue/Element Plus/Tailwind，接口地址默认 `http://api.ocr.meixiaoxiang.top`；
4. 用户选择文件提交，页面请求 `POST http://api.ocr.meixiaoxiang.top/api/ocr/extract`，经 `api.ocr.meixiaoxiang.top` 的 Nginx 反代进入容器 OCR 服务。

## 5. 错误处理

- 健康检查：正常恒返回 HTTP 200 与统一成功结构；进程未启动或端口不可达时由 Nginx 返回 502，或由探活工具判定失败。
- 健康检查不受 `validateEnv` 影响：`ConfigModule` 校验失败时应用本身不会启动，因此不存在“应用启动但配置缺失”的状态。
- 页面部署：若静态目录不存在或文件未上传，Nginx 返回 404/403，按部署步骤检查目录与文件权限；页面接口请求失败由页面自身展示错误提示，跨域由后端 CORS 处理。

## 6. 验证方式

1. 本地直接运行：`npx tsc --noEmit && npm run lint && npm run build`。
2. 启动服务（`PORT=3105 node dist/main`），`curl -i http://localhost:3105/api/health` 返回 HTTP 200 与 `{ status: 1, msg: "success", data: { status: "ok", uptime: <number> } }`。
3. Docker 重建并以 compose 启动后，`curl http://localhost:3100/api/health` 返回相同结构。
4. Nginx：将 `nginx/ocr.meixiaoxiang.top.conf` 与页面部署到服务器后，`openresty -t` 通过，`http://ocr.meixiaoxiang.top/` 直接打开页面，提交文件能收到接口响应。
5. 清理本地测试进程/容器。
