# 手机端静态查询与 Go + SQLite 对照

建议优先用 Go + SQLite 查询和存档服务。两种方案都保留 Vue 和离线 TypeScript 采集、MySQL 历史库。当前只是本机实验，未改线上站点。

## 对照结果

本机 macOS ARM64，33,888 条照片记录。83 组查询通过 Hono、静态 Worker、Go + SQLite 完整 JSON 对照。覆盖搜索、18 类筛选、多选、同图多来源、相册、照片广场、空结果和分页。真实快照无失效存档，另有合成测试。先选同图上合适的来源，再要求年份、队伍等非来源条件落在同一个版本上。

|项目|静态 Worker + 独立 Go 下载|Go 查询和下载合并|
|---|---:|---:|
|首页出现卡片|613 ms|531 ms|
|从首页切到广场|132 ms|228 ms|
|第一次选择年份|550 ms|216 ms|
|其余 9 次切换年份|133 ms|217 ms|
|冷开 /member/1028，94 张|664 ms|502 ms|
|首页至 10 次筛选，压缩流量|179.2 KiB|78.8 KiB|
|同一流程请求数|8|15|
|浏览器 GC 后 JS 堆，含 Worker|4.59 MiB|2.35 MiB|
|下载实验后 Go 进程 RSS|13.6 MiB|32.4 MiB|

浏览器每版交错 3 轮取中位数。Chrome 390×850 触控模拟，CDP 页面 CPU 4 倍降速，独立 Worker 不保证同比降速。测试服务统一 gzip，每个请求加 80 ms 延迟，同一端口按 4 Mbit/s 排队发送，近似模拟网络。禁用图片请求、缓存和外部站点影响。测到卡片 DOM 出现，包含原有 120 ms 防抖，首次相册等待标题可见。JS 堆不含图片解码、DOM 和系统内存。不能外推为安卓真机耗时或线上容量。网络波动、地区及 CDN 会影响取舍。

最初按需读索引后才能看相册，冷开约 1.16 秒。改为预生成 960 份相册数据、默认首页及广场首屏。压缩后首页数据约 3 KiB，首次年份筛选再读取约 85 KiB 索引和 2 个照片分片。每片最多 4096 条，Worker 最多缓存 12 片。本轮后续相同范围的筛选可复用已经取回的数据。跨成员、其他年份可能需要更多分片。整版导出约 25 MiB，按需读取。版本号固定在单次访问的首页响应内，先生成版本目录再替换 home.json。部署前要处理旧版本保留与过期、发布失败回退和数据公开范围审核。

Go 进程数据来自 bench/go-sqlite 同一份程序，先在合并版完成 8 并发查询，再分别两路传输 16 份 15 MiB 合成文件。RSS 为结束时采样，非峰值，未计 OS、Nginx、MySQL 和每周任务。没有让两个后端叠加常驻。该分支的 Hono ARCHIVE_ONLY=1 仅用于复用原有逻辑核对，不参与 Go 内存数字。压测用本地 HTTP 服务只模拟静态托管与代理，未测试生产下载链路。

## 本地重现

1. 需本机私有 local/catalog.json，在本分支执行 npm ci、npm run build、node bench/exportStatic.ts、npm start。试验版网站只用 /data 和 lookup.js 查询。私有 allow.json 和原图永远不放在静态目录。预览和存档仍走受控接口。
2. 双版本对比时从主线 65c1726 构建 web.js 和 web.css，复制到本分支 local/baseui/。在 bench/go-sqlite 工作区用相同快照启动 18828 的 Go，另用 PORT=18827 node server.ts 启动 Hono 基准。
3. 本分支运行 node bench/lab.mjs，另一个终端运行 node bench/browser.mjs。需本机 Chrome 及 playwright-core，可通过 PLAYWRIGHT_PATH 指定模块路径。
4. 计时要重启 lab，用 TIMING=1 node bench/lab.mjs，分别运行 TIMING=1 node bench/browser.mjs 和 node bench/album.mjs。lab 日志中按端口求和的 gzip 字节不含 HTTP 头。18831 为静态版，18832 为 Go 版。重新生成数据后重启 lab 清除其缓存。
