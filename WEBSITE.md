# 图片网站

[项目总览](README.md) · [采集运行手册](COLLECTION.md) · [身份审核](REVIEW.md) · [读服务实测与优化计划](PERFORMANCE.md)

## 启动和部署

推荐 Node.js 24.12+。在项目根目录运行 npm ci、npm run build。公开站采用 Vue 3 单文件组件，入口为 web/main.ts。Vite 编译生成 dist/web.js 和 dist/web.css。内部审核页沿用原有独立构建。运行 npm start 启动 server.ts 中的 Hono 服务，默认访问 http://127.0.0.1:18808/ 。网站直接读取 local/catalog.json，文件替换后下一次查询会刷新。图库不需要合作者数据库密码。

在宝塔用 Node 项目托管 npm start，反代到本机 18808。网站只暴露这个端口对应的 HTTP 服务。不要将仓库、local、审核端口、备份或图片目录挂到公开静态目录。迁移时通过私有渠道同步 local/catalog.json、local/images 和 local/previews。保留可写 local/quota.sqlite，避免重启清空配额。

宝塔 Nginx 直接接收访客请求时，在反代 location 中覆盖请求头，并为 Node 进程设置 PHOTO_TRUST_PROXY=1 后重启。

```nginx
proxy_set_header X-Real-IP $remote_addr;
```

应用默认按连接地址计数。启用后只接受本机代理提供的单个合法 IP。代理必须覆盖客户端传入的同名头。若前面还有 CDN，先在代理层按可信 CDN 配置真实地址。上线后用两个网络验证额度独立。共用出口 IP 的访客共用额度。

## 访问规则

| 页面 | 展示 |
| --- | --- |
| 成员相册 | 一人一封面，点入可看来源站直链照片（包括尚未备份的照片）和存档预览 |
| 照片广场 | 平铺同一份并集，存档带下载标识 |
| 失效存档 | 只列出有本地备份、原址已删除或换图的照片，按成员进入 |

- GET /api/gallery 提供筛选和分页。能直连的图片由浏览器直接请求来源站，本站不代理原图，不扣额度。来源站自己的访问限制仍然有效。
- GET /api/preview/:key 仅返回预先生成的 WebP 缩略图（最大 240 × 320），可缓存一天，浏览不扣额度。
- POST /api/archive/:key 仅允许索引中的存档原图。每个 IP 滚动 60 分钟最多 100 次，重复下载也计数。校验文件后签发响应时计一次，断开连接不会退回。超限返回 429 和 Retry-After。无下载口令。临时失败和无备份的失效链接不会发布。
- 链接可用性以最近一次采集为准。两轮之间来源站刚刚失效的图片，需等下次检查。

## 照片广场

运行 `node src/jobs.ts catalog` 更新三源索引后，在图库顶部切换成员相册和照片广场。成员筛选使用档案资料，照片筛选使用版本记录，两者可以叠加。照片来源、类型、版本年份、历史团体、历史队伍、版本和队服款式均可多选。同类选项取并集，不同条件同时满足。例：照片年份 2023、历史团体 GNZ48、历史队伍 Team G、照片类型公式照。点击在线照片直接查看来源站原图。

年份是版本年份，不以下载时间代替。官网队服 1–4 对应 A–D。版本或历史队伍缺失时不猜测。同一成员的相同文件保留多份来源和版本信息，结果中只展示一次。按来源筛选优先使用所选站点链接，其他站点的同指纹版本信息也可用于筛选。

## 宝塔分开托管

- PHP 项目选择纯静态。只发布 gallery.html（改名 index.html）、dist/web.js、dist/web.css 和 contact-qq.jpg。用 Nginx 将 /api/ 保留原路径转发至 127.0.0.1:18808，并覆盖 X-Real-IP。
- Node 项目使用独立非公开目录。可在本机构建服务端单文件，上传 dist/server.mjs，生产启动脚本为 `PHOTO_TRUST_PROXY=1 node dist/server.mjs`。运行目录需包含 local/catalog.json、图片目录和可写的配额库。采集依赖须另行安装。
- 运行采集命令的用户在 ~/.config/snh48-member-audit/ 下配置连接。gallery.database 仅填写一行图库库名，默认 snh48_photos。writer.cnf 的 [client] 下填写 user 和 password。合作者库另用 source.database 和 source.cnf。配置权限 600。修改名称不会自动迁移数据或更改授权，部署前需核对 Flyway 目标库。
- 网站进程只读索引，不需要数据库密码。不要将配置文件、SQL 或备份复制到公开目录。

```bash
npm ci
npm run build
node_modules/.bin/esbuild server.ts --bundle --platform=node --format=esm --outfile=dist/server.mjs
```

### 相册直达链接

发布新版前在宝塔的静态站点配置中补充以下两条规则，保留原来的 /api/ 反向代理。若已有等效的单页回退规则则无需重复设置。刷新 /member/1028 和 /about 应返回首页入口，未知 API 仍应返回 404。

```nginx
location ^~ /member/ { try_files $uri /index.html; }
location = /about { try_files $uri /index.html; }
```

### 独立存储与账号

生产 API 运行目录为 /www/projects/photo_api，使用专属用户 photo_api。宝塔按 Node 项目启动，单文件包已内置服务端依赖，仍需保留 node_modules 目录供面板检查。前端只放在 /www/wwwroot/photo.abm48.com。启动环境如下。

```sh
PHOTO_TRUST_PROXY=1 PHOTO_DATA_DIR=/www/storage/photo.abm48.com PHOTO_STATE_DIR=/var/lib/photo_api node dist/server.mjs
```

- PHOTO_DATA_DIR 下的 catalog.json、images/ 和 previews/ 只需给 API 读取权限。不要设置公开静态映射。未设置时默认为工作目录下的 local。
- PHOTO_STATE_DIR 保存可写的 quota.sqlite，未设置时跟随 PHOTO_DATA_DIR。
- 上传包放 /www/photo-upload/，包含 images 顶层目录的 ZIP 解压到 /www/storage/photo.abm48.com/。检查层级、文件数、索引哈希及运行账号可读性后再移除临时包。
- 采集程序仍在独立工作目录使用 local。启用周期任务前须设置独立发布步骤，将校验通过的原图、预览先同步到存储目录，最后原子替换 catalog.json，保留 API 组读权限。勿在宝塔自动递归改属主的运行目录存放采集密码。

## 成员相册链接与下载

- web/router.ts 使用 Vue Router 的 createWebHistory() 定义页面，web/App.vue 负责导航并用 KeepAlive 缓存列表，Gallery.vue 保留列表的页码和条件，Album.vue 用成员 ID 打开独立相册。示例为 `/member/1000`，关于页为 `/about`。复制链接会保留照片筛选和存档范围，不附带用户的搜索词。刷新直达详情时只请求对应成员。浏览器返回恢复原列表位置。
- Download.vue 和 download.ts 负责用户确认、取消、打包和失败清单。下载范围是当前相册的所有照片，分类标签只影响浏览。带筛选时可点「查看完整相册」。单张直接保存，多张由访客浏览器依次请求并打成 ZIP，内存随本次打包体积增加。
- 原站允许显示图片也可能禁止跨站读取文件。此时可保存每行一条的原图链接交给下载工具，部分成功的 ZIP 内附未打包的外链。本站不代理或绕过原站限制。若 Nginx 另设 CSP，需在 connect-src 放行对应 HTTPS 来源。
- 失效存档仍逐张走本站配额。收到 429 后本批跳过其余存档，继续来源站下载。链接文件不含存档原图路径。

### 原站禁止跨站打包时

在下载结果点「保存未下载链接」。只有公开外链会写入清单。可以交给支持 TXT 的下载管理器，也可以在安装过依赖的项目根目录运行以下命令，替换最后的清单路径。

```bash
node src/saveAlbum.ts "$HOME/Downloads/成员名-未下载.txt"
```

工具会在清单旁新建独立目录，单线程直接访问来源站，检查文件格式，同一地址只请求一次。收到来源站拒绝或限流会暂停并保留剩余清单。此工具不使用账号、数据库或站内存档接口。
