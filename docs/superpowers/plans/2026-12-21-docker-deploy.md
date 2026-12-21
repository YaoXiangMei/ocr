# OCR 服务 Docker 本机部署实施计划

> **对于代理工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实施此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 为 `d:\project\ocr` 的 NestJS 后端新增 `Dockerfile`、`.dockerignore`、`docker-compose.yml` 和根目录 `README.md`，实现本机 `docker build` / `docker run` 与 `docker compose up --build` 两种启动方式，并通过接口连通验证。

**架构：** 单阶段 `node:24-alpine` 镜像：先复制 `package.json` + `package-lock.json` 执行 `npm ci` 以复用层缓存，再复制其余项目文件（`.dockerignore` 过滤掉依赖、构建产物、`.env*`、`web`、`docs` 等），执行 `npm run build` 生成 `dist`，最后 `CMD ["node", "dist/main"]`。配置在运行时通过 `--env-file .env` 或 compose 的 `env_file: .env` 注入，`.env` 不打进镜像。不修改任何 `src/` 业务代码。

**技术栈：** Docker 28.4.0、Docker Compose v2.39.4-desktop.1、Node 24（`node:24-alpine`）、NestJS 12、npm（`package-lock.json` 已存在）。

**参考规范：** `docs/superpowers/specs/2026-12-21-docker-deploy-design.md`

**说明：**
- 用户规则禁止未获授权执行 `git add` / `git commit` / `git push`，本计划**不包含提交步骤**；每个任务完成后保留工作区改动，由用户审查。
- 所有命令在 `d:\project\ocr` 下执行（Git Bash 环境；PowerShell 中同理）。
- 当前根目录没有 `Dockerfile`、`.dockerignore`、`docker-compose.yml`、`README.md`，4 个文件均为新增。
- 任务 1~4 写文件并做静态/语法检查；任务 5 做 Docker 构建与启动验证；任务 6 做接口与前端连通验证及清理。
- 本机 `.env` 已存在（已 gitignore），含 9 个键：`PORT`、`LLM_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL`、`LLM_TIMEOUT_MS`、`MAX_FILE_SIZE_MB`、`MAX_PDF_PAGES`、`OCR_PDF_SCALE`、`OCR_PAGE_CONCURRENCY`。
- **端口注意：** 此前本机 3000 端口被用户既有进程占用（`node --enable-source-maps D:\project\ocr\dist\main`）。验证前先执行 `netstat -ano | grep ':3000 '`（或 PowerShell `Get-NetTCPConnection -LocalPort 3000`）确认 3000 空闲；若被占用，不要杀用户进程，改用 `-p 3001:3000`（对应 README 的端口冲突说明），并记录实际使用的端口。

---

## 文件结构

| 文件 | 动作 | 职责 |
| --- | --- | --- |
| `Dockerfile` | 新增 | 构建并启动后端容器（`node:24-alpine`、`npm ci`、`npm run build`、`node dist/main`） |
| `.dockerignore` | 新增 | 排除 `node_modules`、`dist`、`.env*`、`.git`、`web`、`docs`、`*.tsbuildinfo` |
| `docker-compose.yml` | 新增 | 服务 `ocr`、`build: .`、`ports: "3000:3000"`、`env_file: .env` |
| `README.md` | 新增 | 项目简介、目录结构、`.env` 准备、两种启动方式、验证步骤、常见问题 |

---

### 任务 1：创建 `Dockerfile`

**文件：**
- 创建：`Dockerfile`

- [ ] **步骤 1：写入 `Dockerfile`**

创建根目录 `Dockerfile`，内容如下：

```dockerfile
FROM node:24-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

EXPOSE 3000

CMD ["node", "dist/main"]
```

- [ ] **步骤 2：检查文件内容**

运行：

```bash
cat Dockerfile
```

预期：输出与上面 13 行一致，无多余内容。

---

### 任务 2：创建 `.dockerignore`

**文件：**
- 创建：`.dockerignore`

- [ ] **步骤 1：写入 `.dockerignore`**

创建根目录 `.dockerignore`，内容如下：

```dockerignore
node_modules
dist
.env
.env.*
.git
web
docs
*.tsbuildinfo
```

- [ ] **步骤 2：确认 `.env` 不会进入构建上下文**

运行：

```bash
grep -nE '^(\.env|\.env\.\*|node_modules|dist|\.git|web|docs|\*\.tsbuildinfo)$' .dockerignore
```

预期：输出 8 行，分别匹配上面 8 条规则；其中 `.env` 与 `.env.*` 同时排除 `.env.example`。

---

### 任务 3：创建 `docker-compose.yml`

**文件：**
- 创建：`docker-compose.yml`

- [ ] **步骤 1：写入 `docker-compose.yml`**

创建根目录 `docker-compose.yml`，内容如下：

```yaml
services:
  ocr:
    build: .
    ports:
      - "3000:3000"
    env_file:
      - .env
```

- [ ] **步骤 2：校验 Compose 配置**

运行：

```bash
docker compose config
```

预期：命令退出码 0，输出中能看到服务 `ocr`、`build` 上下文为当前目录、端口映射 `3000:3000`，以及从 `.env` 读入的环境变量（注意不要把它贴到公开位置，输出含 `LLM_API_KEY` 等值）。

---

### 任务 4：创建根目录 `README.md`

**文件：**
- 创建：`README.md`

- [ ] **步骤 1：写入 `README.md`**

创建根目录 `README.md`，内容如下：

````markdown
# OCR 文档信息提取服务

NestJS + LangChain 文档抽取服务，提供 `POST /ocr/extract` 接口，支持图片（PNG/JPEG/WebP）与 PDF 上传，基于内置模板或自定义 JSON Schema 返回结构化结果。附带单文件前端页面 `web/upload.html` 用于本地上传联调。

## 目录结构

```
src/                  后端源码（NestJS）
  common/             统一响应格式、异常过滤器、枚举
  config/             环境变量读取与校验
  ocr/                OCR 控制器、服务、模板、PDF 渲染、模型调用
web/upload.html       单文件前端上传页面（浏览器直接打开）
docs/                 设计文档与实施计划
Dockerfile            后端镜像构建文件
docker-compose.yml    Compose 编排文件
.env.example          环境变量示例
```

## 前置条件

- Node.js 24（仅在本地直接运行后端时需要）
- Docker 与 Docker Compose（使用容器运行时需要）

## 环境变量

复制 `.env.example` 为 `.env`，并填写必填项：

```bash
cp .env.example .env
```

| 变量 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `PORT` | 否 | `3000` | 服务监听端口 |
| `LLM_BASE_URL` | 是 | - | 模型服务地址（OpenAI 兼容接口） |
| `LLM_API_KEY` | 是 | - | 模型服务密钥 |
| `LLM_MODEL` | 是 | - | 模型名称 |
| `LLM_TIMEOUT_MS` | 否 | `60000` | 模型调用超时（毫秒） |
| `MAX_FILE_SIZE_MB` | 否 | `10` | 上传文件大小上限（MB） |
| `MAX_PDF_PAGES` | 否 | `5` | PDF 最多处理页数 |
| `OCR_PDF_SCALE` | 否 | `3` | PDF 渲染为图片的放大倍数 |
| `OCR_PAGE_CONCURRENCY` | 否 | `1` | 多页 PDF 并发处理页数 |

`.env` 已加入 `.gitignore`，不会被提交；容器启动时在运行时注入，不会打进镜像。

## 本地直接运行

```bash
npm install
npm run build
npm run start:prod
```

开发模式：`npm run start:dev`。

## Docker 运行

### 方式一：docker build + docker run

```bash
docker build -t ocr .
docker run --rm -p 3000:3000 --env-file .env ocr
```

### 方式二：docker compose

```bash
docker compose up --build
```

停止并删除容器：

```bash
docker compose down
```

若 `.env` 中修改了 `PORT`，需同步调整端口映射（容器端口与 `PORT` 一致；使用 compose 时需同步修改 `docker-compose.yml` 中的端口映射）；若宿主机 3000 端口被占用，可改用其他宿主机端口：

```bash
docker run --rm -p 3001:3000 --env-file .env ocr
```

## 验证

1. 启动日志出现 `Nest application successfully started`。
2. 调用接口（`template` 与 `schema` 二选一；省略 `template` 时需传 `schema`，否则返回 `INVALID_SCHEMA`；下面的 `test.png` 换成实际 PNG/JPEG/WebP/PDF 文件路径）：

```bash
curl -X POST http://localhost:3000/ocr/extract \
  -F "file=@test.png" \
  -F "template=materialRequisition"
```

返回 HTTP 200 且响应体为 `{ status, msg, data }` 结构即接口连通（文件类型不支持等业务错误同样返回该结构）。

3. 浏览器直接打开 `web/upload.html`，接口地址填 `http://localhost:3000`，选择测试文件提交，页面能收到响应。

## 常见问题

- 启动报 `Missing required environment variable: LLM_*`：检查 `.env` 是否填写了 `LLM_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL`，以及启动命令是否带了 `--env-file .env`（compose 是否配置了 `env_file`）。
- 启动报端口占用或 `port is already allocated` / `EADDRINUSE`：宿主机 3000 端口已有进程占用，换端口映射（如 `-p 3001:3000`）或释放端口。
- 容器无法访问模型服务：容器需要能访问外网及 `.env` 中 `LLM_BASE_URL` 指向的地址。
- 前端请求失败：`web/upload.html` 的接口地址需填 `http://localhost:3000`（或实际映射的宿主机端口）。
- 模型识别任务返回业务错误：属于接口业务结果，按响应中的 `msg` 与 `data.code` 排查，不是 Docker 部署问题。
````

- [ ] **步骤 2：检查段落齐全**

运行：

```bash
grep -nE '^## ' README.md
```

预期：输出包含 `目录结构`、`前置条件`、`环境变量`、`本地直接运行`、`Docker 运行`、`验证`、`常见问题` 这些二级标题（顺序与上面一致）。

---

### 任务 5：Docker 构建与启动验证

**文件：**
- 无源码修改；使用任务 1~4 新增的文件。

- [ ] **步骤 1：确认 Docker 可用且 3000 端口状态**

运行：

```bash
docker version
docker compose version
netstat -ano | grep -E ':3000\s' || true
```

预期：`docker version` 同时有 Client 与 Server 信息；`docker compose version` 有版本号。`netstat` 无输出表示 3000 空闲；若有输出，记录 PID，不要结束该进程，后续改用 `-p 3001:3000` 并记住实际端口。

- [ ] **步骤 2：构建镜像**

运行：

```bash
docker build -t ocr .
```

预期：命令成功退出，末尾出现 `naming to docker.io/library/ocr:latest`（或 `writing image sha256:...`）。若 `npm ci` 或 `npm run build` 失败，读取日志定位，不要跳过。

- [ ] **步骤 3：确认镜像内不含 `.env` 与 `web`**

运行：

```bash
docker run --rm ocr sh -c 'ls -A /app && test ! -f /app/.env && test ! -d /app/web && echo OK'
```

预期：输出 `/app` 文件列表后打印 `OK`。

- [ ] **步骤 4：启动容器**

若 3000 空闲（`HOST_PORT=3000`），运行：

```bash
docker run --rm -p 3000:3000 --env-file .env ocr
```

若 3000 被占用，运行（前台运行，观察日志后 Ctrl+C 或用 `-d` 后台启动）：

```bash
docker run --rm -d --name ocr-verify -p 3001:3000 --env-file .env ocr
```

预期：日志出现 `Nest application successfully started`，且无 `Missing required environment variable` 报错。若使用 `-d`，用 `docker logs ocr-verify` 查看日志。

---

### 任务 6：接口连通、Compose 验证与清理

**文件：**
- 无源码修改。

- [ ] **步骤 1：接口连通测试**

将下面端口替换为实际使用端口（3000 或 3001），准备一个最小测试文件后调用：

```bash
curl -s -o /tmp/ocr-resp.json -w '%{http_code}\n' \
  -X POST http://localhost:3000/ocr/extract \
  -F "template=materialRequisition"
cat /tmp/ocr-resp.json
```

预期：HTTP 状态码为 `200`，响应体为 `{ status, msg, data }` 结构（未带文件时业务返回 `INVALID_FILE` 也算接口连通，`status` 为失败状态、`data.code` 为 `INVALID_FILE`）。

也可用机器上任意一张 PNG/JPEG/WebP 图片或 PDF 测试（把命令中的 `test.png` 换成实际文件路径）：

```bash
curl -s -o /tmp/ocr-resp.json -w '%{http_code}\n' \
  -X POST http://localhost:3000/ocr/extract \
  -F "file=@test.png" \
  -F "template=materialRequisition"
cat /tmp/ocr-resp.json
```

预期：HTTP 200，响应体符合 `{ status, msg, data }`；模型识别是否成功不作硬性要求。

- [ ] **步骤 2：停止 `docker run` 验证容器（若已用 `--rm` 前台运行则跳过）**

```bash
docker stop ocr-verify
docker rm -f ocr-verify 2>/dev/null || true
```

预期：容器停止并删除，`docker ps -a` 中无 `ocr-verify`。

- [ ] **步骤 3：Compose 启动验证**

若 3000 被占用，先临时修改 `docker-compose.yml` 的宿主机端口为 `"3001:3000"` 验证，验证后再改回 `"3000:3000"`（最终提交内容保持 `"3000:3000"`）：

```bash
docker compose up --build -d
docker compose logs --tail=30 ocr
```

预期：镜像构建成功，日志出现 `Nest application successfully started`。随后重复步骤 1 的 `curl` 验证（端口与映射一致）返回 HTTP 200 且结构正确。

- [ ] **步骤 4：清理 Compose 容器**

```bash
docker compose down
```

预期：容器与网络被删除，工作区无遗留临时文件。

- [ ] **步骤 5：最终工作区检查**

运行：

```bash
ls -A | grep -E '^(Dockerfile|\.dockerignore|docker-compose\.yml|README\.md)$'
git status --short
```

预期：4 个新增文件都在根目录；`git status --short` 只显示这 4 个文件及设计文档、计划文档，无其他无关改动。
