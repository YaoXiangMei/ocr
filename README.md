# OCR 文档信息提取服务

NestJS + LangChain 文档抽取服务，提供 `POST /api/ocr/extract` 接口，支持图片（PNG/JPEG/WebP）与 PDF 上传，基于内置模板或自定义 JSON Schema 返回结构化结果。附带单文件前端页面 `web/upload.html` 用于本地上传联调。所有接口统一带 `/api` 前缀。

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
nginx/                Nginx 反向代理配置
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
# --rm适合测试，退出会删除容器
docker run --rm -p 3100:3000 --env-file .env ocr
```

### 方式二：docker compose

```bash
docker compose up --build
```

停止并删除容器：

```bash
docker compose down
```

默认将宿主机 `3100` 端口映射到容器 `3000` 端口。若 `.env` 中修改了 `PORT`，需同步调整端口映射（容器端口与 `PORT` 一致；使用 compose 时需同步修改 `docker-compose.yml` 中的端口映射）；若宿主机 `3100` 端口被占用，可改用其他宿主机端口：

```bash
docker run --rm -p 3101:3000 --env-file .env ocr
```

## Nginx 反向代理

生产环境通过 Nginx 对外提供服务，域名 `api.ocr.meixiaoxiang.top`，配置文件在 `nginx/api.ocr.meixiaoxiang.top.conf`。

配置思路：

- `location /api/` 用 `proxy_pass` 转发到本机容器端口 `http://127.0.0.1:3100`（与 `docker-compose.yml` 的宿主机端口一致），`proxy_pass` 末尾不带斜杠，`/api/ocr/extract` 原样转发；
- 设置 `proxy_set_header Host`、`X-Real-IP`、`X-Forwarded-For`、`X-Forwarded-Proto`；
- 读取超时设为 `360s`（模型识别较慢），`client_max_body_size` 设为 `20m`（应用单文件上限 10MB，留 multipart 余量）；
- CORS 已由后端 `app.enableCors()` 处理，Nginx 不重复添加跨域响应头。

部署到服务器时，把该文件放到 Nginx 配置目录（如 `/etc/nginx/conf.d/api.ocr.meixiaoxiang.top.conf`），确认 `docker compose up --build -d` 已启动容器后执行：

```bash
nginx -t && nginx -s reload
```

若 Nginx 与容器不在同一台机器，把配置中的 `127.0.0.1` 换成容器所在主机地址，并确保该主机防火墙放行 3100 端口。域名解析（A 记录）需指向服务器公网 IP。

## HTML 页面部署

`web/upload.html` 不随后端镜像部署，由服务器 Nginx 直接托管静态文件，配置文件为 `nginx/ocr.meixiaoxiang.top.conf`，域名 `ocr.meixiaoxiang.top`。

1. 在服务器上创建目录 `/mnt/website/front-end/test/ocr/web`，将 `web/upload.html` 上传到该目录。
2. 将 `nginx/ocr.meixiaoxiang.top.conf` 放入 OpenResty/Nginx 配置 include 目录（如 `conf.d/`）。
3. 校验并热加载配置：

```bash
openresty -t && openresty -s reload
```

（Nginx 则用 `nginx -t && nginx -s reload`。）

4. 浏览器访问 `http://ocr.meixiaoxiang.top/` 直接打开上传页面；页面默认接口地址为 `http://api.ocr.meixiaoxiang.top`。
5. 域名 `ocr.meixiaoxiang.top` 与 `api.ocr.meixiaoxiang.top` 的 DNS A 记录均需指向服务器公网 IP。

## 验证

1. 启动日志出现 `Nest application successfully started`。
2. 健康检查：

```bash
curl -i http://localhost:3100/api/health
```

返回 HTTP 200 与 `{ "status": 1, "msg": "success", "data": { "status": "ok", "uptime": <秒数> } }`。

3. 调用接口（`template` 与 `schema` 二选一；省略 `template` 时需传 `schema`，否则返回 `INVALID_SCHEMA`；下面的 `test.png` 换成实际 PNG/JPEG/WebP/PDF 文件路径）：

```bash
curl -X POST http://localhost:3100/api/ocr/extract \
  -F "file=@test.png" \
  -F "template=materialRequisition"
```

返回 HTTP 200 且响应体为 `{ status, msg, data }` 结构即接口连通（文件类型不支持等业务错误同样返回该结构）。

4. 浏览器直接打开 `web/upload.html`，接口地址填 `http://localhost:3100`，选择测试文件提交，页面能收到响应（页面请求路径为 `/api/ocr/extract`）。

## 常见问题

- 启动报 `Missing required environment variable: LLM_*`：检查 `.env` 是否填写了 `LLM_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL`，以及启动命令是否带了 `--env-file .env`（compose 是否配置了 `env_file`）。
- 启动报端口占用或 `port is already allocated` / `EADDRINUSE`：宿主机 3100 端口已有进程占用，换端口映射（如 `-p 3101:3000`）或释放端口。
- 容器无法访问模型服务：容器需要能访问外网及 `.env` 中 `LLM_BASE_URL` 指向的地址。
- 前端请求失败：`web/upload.html` 的接口地址需填 `http://localhost:3100`（或实际映射的宿主机端口）。
- 模型识别任务返回业务错误：属于接口业务结果，按响应中的 `msg` 与 `data.code` 排查，不是 Docker 部署问题。
