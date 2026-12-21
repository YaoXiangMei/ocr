# 健康检查接口与 HTML 页面部署实施计划

> **对于代理工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实施此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 为 OCR 后端新增 `GET /api/health` 健康检查接口，并新增 `nginx/ocr.meixiaoxiang.top.conf` 静态站点配置托管 `web/upload.html`，同时更新 README 说明。

**架构：** 后端新增 `src/health/` 模块（控制器 + 枚举 + 类型 + 模块），通过 `AppModule` 引入，沿用全局 `/api` 前缀与统一响应 `{ status, msg, data }`；页面由服务器 Nginx 直接托管静态文件（不随后端镜像），文件继续使用单文件 `web/upload.html`，默认接口地址为 `http://api.ocr.meixiaoxiang.top`。

**技术栈：** NestJS 12、TypeScript 6、OpenResty/Nginx、Docker（`node:24-alpine`）。

**参考规范：** `docs/superpowers/specs/2026-12-21-health-check-and-web-deploy-design.md`

**说明：**
- 用户规则禁止未获授权执行 `git add` / `git commit` / `git push`，本计划**不包含提交步骤**；每个任务完成后保留工作区改动，由用户审查。
- 所有命令在 `d:\project\ocr` 下执行（Git Bash 环境）。
- 当前工作区有一处未提交改动：`web/upload.html` 中 `DEFAULT_API_BASE` 已改为 `http://api.ocr.meixiaoxiang.top`（保留，任务 6 一起验证）。
- 不写自动化测试；验证用 `npx tsc --noEmit`、`npm run lint`、`npm run build` 与实际 HTTP 请求。
- 本机 3000 端口可能被用户进程占用，本地验证用临时端口（如 `PORT=3105 node dist/main`）；Docker 验证用 compose 的 `3100` 端口。

---

## 文件结构

| 文件 | 动作 | 职责 |
| --- | --- | --- |
| `src/health/enums.ts` | 新增 | 健康状态取值枚举 `HealthStatus` |
| `src/health/types.ts` | 新增 | `HealthResponseData` 响应数据类型 |
| `src/health/health.controller.ts` | 新增 | `GET /api/health` 控制器逻辑 |
| `src/health/health.module.ts` | 新增 | 组装健康检查控制器 |
| `src/app.module.ts` | 修改 | 引入 `HealthModule` |
| `nginx/ocr.meixiaoxiang.top.conf` | 新增 | 托管 `web/upload.html` 的静态站点配置 |
| `README.md` | 修改 | 补充健康检查接口与 HTML 页面部署说明 |

---

### 任务 1：健康检查枚举与类型

**文件：**
- 创建：`src/health/enums.ts`
- 创建：`src/health/types.ts`

- [ ] **步骤 1：创建 `src/health/enums.ts`**

```ts
/**
 * 健康检查用到的枚举（固定取值）。
 */

/**
 * 健康检查接口返回的状态值。
 */
export enum HealthStatus {
  Ok = 'ok',
}
```

- [ ] **步骤 2：创建 `src/health/types.ts`**

```ts
import type { HealthStatus } from './enums';

/**
 * 健康检查接口成功响应里 data 字段的结构。
 * - status：健康状态（目前只有 ok）
 * - uptime：Node 进程已运行的秒数
 */
export interface HealthResponseData {
  status: HealthStatus;
  uptime: number;
}
```

- [ ] **步骤 3：检查文件已写入**

运行：

```bash
cat src/health/enums.ts src/health/types.ts
```

预期：输出与上面两段代码一致，无多余内容。

---

### 任务 2：健康检查控制器与模块

**文件：**
- 创建：`src/health/health.controller.ts`
- 创建：`src/health/health.module.ts`

- [ ] **步骤 1：创建 `src/health/health.controller.ts`**

```ts
import { Controller, Get } from '@nestjs/common';
import { type ApiSuccessResponse, SUCCESS_MESSAGE } from '../common/errors';
import { ApiStatus } from '../common/enums';
import { HealthStatus } from './enums';
import type { HealthResponseData } from './types';

/**
 * 健康检查控制器：用来确认服务进程是否在正常运行。
 * 加上全局前缀 /api 后，路由是 GET /api/health。
 */
@Controller('health')
export class HealthController {
  @Get()
  check(): ApiSuccessResponse<HealthResponseData> {
    return {
      status: ApiStatus.Success,
      msg: SUCCESS_MESSAGE,
      data: {
        status: HealthStatus.Ok,
        uptime: process.uptime(),
      },
    };
  }
}
```

- [ ] **步骤 2：创建 `src/health/health.module.ts`**

```ts
import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';

/**
 * 健康检查模块：组装健康检查控制器。
 */
@Module({
  controllers: [HealthController],
})
export class HealthModule {}
```

- [ ] **步骤 3：检查文件已写入**

运行：

```bash
cat src/health/health.controller.ts src/health/health.module.ts
```

预期：输出与上面两段代码一致。

---

### 任务 3：在根模块引入 `HealthModule`

**文件：**
- 修改：`src/app.module.ts`

当前 `src/app.module.ts` 内容为：

```ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { validateEnv } from './config/env';
import { OcrModule } from './ocr/ocr.module';

/**
 * 根模块：NestJS 应用的“总装配车间”。
 * 它负责把配置模块、业务模块（OCR）和全局异常过滤器组装起来。
 */
@Module({
  imports: [
    // 加载 .env 环境变量；isGlobal: true 表示其他模块不用再单独 import 就能注入 ConfigService
    // validate: validateEnv 会在启动时检查必需的环境变量有没有填，缺失就直接报错、不启动
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    // 业务模块：包含 /api/ocr/extract 接口
    OcrModule,
  ],
  // 注册全局异常过滤器。这样任何地方抛出的错误都会被它统一转换成 { status: 0, msg, data } 格式
  providers: [{ provide: APP_FILTER, useClass: AllExceptionsFilter }],
})
export class AppModule {}
```

- [ ] **步骤 1：引入 `HealthModule`**

在 `src/app.module.ts` 中：

1. 在 `import { OcrModule } from './ocr/ocr.module';` 之后新增一行：

```ts
import { HealthModule } from './health/health.module';
```

2. 在 `imports` 数组的 `OcrModule,` 之前新增：

```ts
    // 健康检查模块：包含 GET /api/health 接口
    HealthModule,
```

修改后 `imports` 部分应为：

```ts
  imports: [
    // 加载 .env 环境变量；isGlobal: true 表示其他模块不用再单独 import 就能注入 ConfigService
    // validate: validateEnv 会在启动时检查必需的环境变量有没有填，缺失就直接报错、不启动
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    // 健康检查模块：包含 GET /api/health 接口
    HealthModule,
    // 业务模块：包含 /api/ocr/extract 接口
    OcrModule,
  ],
```

- [ ] **步骤 2：类型检查与 lint**

运行：

```bash
npx tsc --noEmit && npm run lint
```

预期：退出码 0，lint 输出 `Found 0 warnings and 0 errors`。

---

### 任务 4：新增页面静态站点 Nginx 配置

**文件：**
- 创建：`nginx/ocr.meixiaoxiang.top.conf`

- [ ] **步骤 1：创建 `nginx/ocr.meixiaoxiang.top.conf`**

```nginx
# OCR 上传页面独立静态站点配置
# 域名 ocr.meixiaoxiang.top，直接托管服务器 /mnt/website/front-end/test/ocr/web 下的 upload.html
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

- [ ] **步骤 2：确认根目录 `nginx/` 下有两个配置文件**

运行：

```bash
ls -A nginx
```

预期：输出包含 `api.ocr.meixiaoxiang.top.conf` 与 `ocr.meixiaoxiang.top.conf` 两个文件。

---

### 任务 5：更新 README

**文件：**
- 修改：`README.md`

- [ ] **步骤 1：补充健康检查接口说明**

在 `README.md` 的 `## 验证` 一节中，把原第 2、3 条编号顺延为 3、4，并在 `1. 启动日志出现 ...` 之后插入新的第 2 条。

将 `README.md` 中这段：

```markdown
1. 启动日志出现 `Nest application successfully started`。
2. 调用接口（`template` 与 `schema` 二选一；省略 `template` 时需传 `schema`，否则返回 `INVALID_SCHEMA`；下面的 `test.png` 换成实际 PNG/JPEG/WebP/PDF 文件路径）：
```

替换为：

````markdown
1. 启动日志出现 `Nest application successfully started`。
2. 健康检查：

```bash
curl -i http://localhost:3100/api/health
```

返回 HTTP 200 与 `{ "status": 1, "msg": "success", "data": { "status": "ok", "uptime": <秒数> } }`。

3. 调用接口（`template` 与 `schema` 二选一；省略 `template` 时需传 `schema`，否则返回 `INVALID_SCHEMA`；下面的 `test.png` 换成实际 PNG/JPEG/WebP/PDF 文件路径）：
````

再把原第 3 条：

```markdown
3. 浏览器直接打开 `web/upload.html`，接口地址填 `http://localhost:3100`，选择测试文件提交，页面能收到响应（页面请求路径为 `/api/ocr/extract`）。
```

替换为：

```markdown
4. 浏览器直接打开 `web/upload.html`，接口地址填 `http://localhost:3100`，选择测试文件提交，页面能收到响应（页面请求路径为 `/api/ocr/extract`）。
```

- [ ] **步骤 2：新增 HTML 页面部署一节**

在 `README.md` 的 `## Nginx 反向代理` 一节结束后、`## 验证` 之前插入以下内容（外层用四个反引号仅用于展示，实际写入时不要包含最外层四个反引号）：

````markdown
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
````

- [ ] **步骤 3：确认 README 结构**

运行：

```bash
grep -nE '^## ' README.md
```

预期：输出包含 `目录结构`、`前置条件`、`环境变量`、`本地直接运行`、`Docker 运行`、`Nginx 反向代理`、`HTML 页面部署`、`验证`、`常见问题`，顺序与上面一致。

---

### 任务 6：验证健康检查接口与页面配置

**文件：**
- 无源码修改；使用任务 1~5 的产出。

- [ ] **步骤 1：构建后端**

运行：

```bash
npx tsc --noEmit && npm run lint && npm run build
```

预期：退出码 0，lint `Found 0 warnings and 0 errors`，`nest build` 完成。

- [ ] **步骤 2：本地临时端口验证健康检查**

运行：

```bash
PORT=3105 node dist/main > /tmp/ocr-health.log 2>&1 &
sleep 3
cat /tmp/ocr-health.log
curl -i http://localhost:3105/api/health
```

预期：日志出现 `Mapped {/api/health, GET} route` 与 `Nest application successfully started`；`curl` 返回 HTTP 200 与 `{"status":1,"msg":"success","data":{"status":"ok","uptime":<数字>}}`。

- [ ] **步骤 3：停止临时进程**

查找并结束 3105 端口上的临时 Node 进程（只结束本次启动的测试进程，不要动其他进程）：

```bash
PID=$(netstat -ano | grep -E ':3105\s' | grep LISTENING | awk '{print $5}' | head -n1)
echo "PID=$PID"
if [ -n "$PID" ]; then powershell -NoProfile -Command "Stop-Process -Id $PID -Force"; fi
```

预期：输出 PID 且进程被结束；`netstat -ano | grep -E ':3105\s' | grep LISTENING` 无输出。

- [ ] **步骤 4：Docker 重建并验证**

运行：

```bash
docker compose up --build -d
sleep 5
docker compose logs --tail=3 ocr
curl -i http://localhost:3100/api/health
```

预期：日志出现 `Mapped {/api/health, GET} route` 与 `Nest application successfully started`；`curl` 返回 HTTP 200 与 `{"status":1,"msg":"success","data":{"status":"ok","uptime":<数字>}}`。

- [ ] **步骤 5：清理容器并检查工作区**

运行：

```bash
docker compose down
git status --short
```

预期：容器与网络删除；`git status --short` 显示本次新增/修改的文件（`src/health/`、`src/app.module.ts`、`nginx/ocr.meixiaoxiang.top.conf`、`README.md`、`web/upload.html`、设计文档、计划文档），无其他无关改动。
