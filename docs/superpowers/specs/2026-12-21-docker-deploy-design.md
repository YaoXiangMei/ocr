# OCR 服务 Docker 本机部署设计

- 日期：2026-12-21
- 状态：待实施
- 范围：为 `d:\project\ocr` 的 NestJS 后端提供 Docker 镜像构建与本机运行能力（Dockerfile + docker-compose + 文档），不改变后端业务代码。

## 1. 背景与目标

当前项目为 NestJS 12 + TypeScript 6 + LangChain 1.x 的 OCR 提取服务，唯一接口为 `POST /ocr/extract`。生产启动命令为 `npm run start:prod`（`node dist/main`），监听 `PORT`（默认 3000）。前端页面 `web/upload.html` 是纯静态文件，由浏览器直接打开并调用接口地址。

本次目标：

- 在本机通过 Docker 构建并运行后端 API 服务，验证构建与接口连通。
- 提供 `Dockerfile`、`docker-compose.yml`、`.dockerignore` 与根目录 `README.md`。
- 不引入新接口、不修改现有业务逻辑、不改变接口响应格式。

非目标（YAGNI）：

- 不做生产环境部署编排（集群、镜像仓库、日志采集、监控、TLS 等）。
- 不容器化 `web/upload.html`（前端仍由本机浏览器直接打开）。
- 不新增 `/health` 健康检查接口，不做 healthcheck、自动重启、资源限制等增强项。
- 不将 `.env` 打入镜像，不在镜像中存放密钥。

## 2. 已确认的决策

| 主题 | 决策 |
| --- | --- |
| 运行环境 | 先在本机验证（Docker Desktop 已安装） |
| 容器范围 | 只运行后端 API；前端页面仍直接打开 `web/upload.html` 并把接口地址指向 `http://localhost:3000` |
| 构建方式 | 单阶段 Dockerfile（先 `npm ci` 安装依赖并利用层缓存，再复制项目文件 → `npm run build` → `node dist/main`） |
| 启动方式 | 同时提供 `docker build` + `docker run` 与 `docker compose up --build` 两种方式 |
| 配置注入 | 运行时注入：`docker run --env-file .env` 或 compose 的 `env_file: .env`；`.env` 留在宿主机，不进镜像 |
| 基础镜像 | `node:24-alpine` |
| 验证目标 | 容器能构建、能启动、接口能通；模型真实识别成功不作为硬指标 |
| 说明文档 | 新建根目录 `README.md`，包含 Docker 部署说明及其他基础说明 |

## 3. 文件与职责

| 文件 | 动作 | 职责 |
| --- | --- | --- |
| `Dockerfile` | 新增 | 构建并启动后端容器 |
| `.dockerignore` | 新增 | 控制构建上下文，排除依赖、构建产物、密钥与无关文件 |
| `docker-compose.yml` | 新增 | 一条命令完成构建、端口映射与 `.env` 注入 |
| `README.md` | 新增 | 项目说明与 Docker 构建/运行/验证步骤 |

### 3.1 `Dockerfile`

单阶段、基于 `node:24-alpine`：

1. `FROM node:24-alpine`
2. `WORKDIR /app`
3. 复制 `package.json`、`package-lock.json`，执行 `npm ci`（利用 Docker 层缓存，依赖未变时无需重装）
4. 复制项目其余文件（受 `.dockerignore` 过滤）
5. 执行 `npm run build`（产物在 `/app/dist`）
6. `EXPOSE 3000`
7. `CMD ["node", "dist/main"]`

说明：容器内 `npm ci` 会安装 devDependencies 以便执行 `nest build`；运行阶段直接执行编译后的 `dist/main`，不依赖 `npm run` 脚本。

### 3.2 `.dockerignore`

至少排除：

- `node_modules`
- `dist`
- `.env`、`.env.*`（包括 `.env.example`，均不进入镜像）
- `.git`
- `web`
- `docs`
- `*.tsbuildinfo`

目的：缩小构建上下文、避免把本机 `node_modules`（平台相关二进制）复制进镜像，避免把 `.env` 中的密钥带入构建上下文。

### 3.3 `docker-compose.yml`

- 服务名：`ocr`
- `build: .`
- `ports: "3000:3000"`
- `env_file: .env`

说明：端口映射按 `PORT=3000` 编写；若 `.env` 中修改了 `PORT`，需同步调整端口映射（如 `"3000:3001"` 时容器端口写 3001，或宿主机端口冲突时用 `-p 3001:3000` 改宿主机端口）。

不设置 `restart`、healthcheck、volumes 等额外项。

### 3.4 `README.md`

包含：

- 项目简介与目录结构（简要）
- 前置条件：Docker 与 Docker Compose（本机已安装）
- `.env` 准备：从 `.env.example` 复制并填写 `LLM_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL` 等
- 方式一：`docker build -t ocr .` 后 `docker run --rm -p 3000:3000 --env-file .env ocr`
- 方式二：`docker compose up --build`
- 验证步骤：启动日志、`curl` 调用 `POST http://localhost:3000/ocr/extract`、浏览器打开 `web/upload.html` 联调
- 常见问题：`LLM_*` 必填、容器需能访问外网模型地址、`web/upload.html` 接口地址填写 `http://localhost:3000`

## 4. 容器行为与数据流

1. 宿主机执行 `docker build`，Docker 按 `.dockerignore` 收集构建上下文并执行镜像构建；
2. 启动容器时通过 `--env-file .env` 或 compose 的 `env_file` 注入环境变量（`PORT`、`LLM_*`、`MAX_FILE_SIZE_MB`、`MAX_PDF_PAGES`、`OCR_PDF_SCALE`、`OCR_PAGE_CONCURRENCY`）；
3. 容器内 `node dist/main` 启动 NestJS，读取 `PORT`（默认 3000），开启 CORS，监听 0.0.0.0；
4. 宿主机 3000 端口映射到容器 3000 端口；
5. 浏览器打开 `web/upload.html`，请求 `http://localhost:3000/ocr/extract`；容器内服务访问 `.env` 配置的模型服务。

## 5. 错误处理

- `.env` 缺失 `LLM_BASE_URL`/`LLM_API_KEY`/`LLM_MODEL`：容器启动时由既有 `validateEnv` 直接报错退出，错误信息沿用现有实现，不新增处理。
- `.env` 文件不存在：Docker/Compose 自身会报错（`env file ... not found`），按 Docker 提示处理，不在项目中额外包装。
- 端口 3000 被占用：容器启动失败并给出端口冲突错误；文档提示先确认 3000 端口空闲或改用其他端口映射（如 `-p 3001:3000`）。
- 模型识别失败：属于接口业务错误，按现有响应格式返回，不属于 Docker 部署问题。

## 6. 验证方式

1. 构建镜像：`docker build -t ocr .` 成功。
2. 启动容器：`docker compose up --build`（或 `docker run --rm -p 3000:3000 --env-file .env ocr`），日志出现 `Nest application successfully started`。
3. 接口连通：用 `curl` 向 `POST http://localhost:3000/ocr/extract` 发送一个测试文件，返回 HTTP 200 且响应体为 `{ status, msg, data }` 结构（返回业务错误如 `INVALID_FILE` 也算接口连通）。
4. 前端联调：浏览器打开 `web/upload.html`，接口地址填 `http://localhost:3000`，选择测试文件提交，页面能收到响应（识别成功与否不作硬性要求）。
5. 清理：验证结束后停止并删除容器（`docker compose down` 或容器自动删除）。

不编写自动化测试。
