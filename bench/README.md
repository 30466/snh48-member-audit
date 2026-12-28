# 图库读路径对比实验

这里是实验代码。默认的 npm start 仍执行原网站，实验入口为 bench/worker.ts。以 bench/compare 为复现依据，其余 bench 分支保留分步实现。用同一个打包文件按 ENGINE 切换，mysql2 仅在 MySQL 模式导入。各分支不包含实际图库、业务库、压测响应或访问凭据。

## 运行

只用隔离 Linux 测试机。预装 Node 24、Nginx、MySQL 8、getconf 及 bash，使用非 root 账号。在项目目录执行 npm ci，在仓库之外建一个权限 700 的空目录作为 LAB，私下复制一份 catalog.json。测试不需要原图。复现本次用例需要相同的成员 ID 和年份，换数据时调整 measure.ts 中请求集。

MySQL 模式只使用 LAB 下的专用 lab.sock，mysql.pid 指向该隔离进程的 PID 文件。准备全新的、关闭 TCP 和 X 协议的测试实例，勿映射任何已有实例。脚本只在此实例创建 gallery_lab，不会删除或复用已有库。实际测试采用 64 MiB InnoDB 缓冲池，关闭 binlog 与 performance_schema。若不测 MySQL，可跳过 seed 并从 run.sh 的循环移除 mysql。

```bash
set -eu
umask 077
: "${LAB:?请指定私有 Linux 测试目录的绝对路径}"
for name in export build seed worker; do
  node_modules/.bin/esbuild bench/"$name".ts --platform=node --bundle --format=esm \
    --define:import.meta.main=false --external:mysql2 --outfile="$LAB/$name.mjs"
done
cp bench/{measure.ts,static.ts,run.sh} "$LAB/"
ln -s "$PWD/node_modules" "$LAB/node_modules"
cd "$LAB"
node export.mjs
node build.mjs
node seed.mjs
BENCH_NGINX="$(command -v nginx)" bash run.sh
```

- export 生成默认分页和每位成员的 JSON。build 从同一输入离线构建 SQLite 并校验，seed 将相同的投影插入测试 MySQL。两种数据库都测预生成页与真实组合筛选。采集表不直接用于网站。
- 每次只跑一个负载，压测结束后等待 180 秒，再取空闲样本。不同方案的空闲计时可重叠。每个服务使用独立运行时副本，避免共用同一二进制文件而摊薄 PSS。Nginx 只监听回环，端口为 19500 至 19513。实验会复制可执行文件到 LAB，请预留至少 2 GiB 空间。结束后关闭临时数据库并清理实验目录。
- 各模式输出同名 JSON。rss、pss、heapUsed、heapTotal、external、arrayBuffers 为 Node 的 MiB，nginx 和 db 是 PSS，totalRSS 和 totalPSS 是该方案所有服务进程的合计。cpu 是这一阶段总 CPU 秒数除以墙钟秒数的百分比。内存采样在每段末尾。可比的吞吐使用 fixed、mixed 或 varied8。normal 主动停顿，不能当作最大吞吐。
- static 不支持动态筛选或下载配额。hybrid-raw 只分流静态请求，hybrid 再加有界缓存，hybrid-lean 单独尝试 V8 体积优化。三者按 staticPath 判断默认请求。基准用 HTTP 客户端模拟浏览器分流，未在公开站点启用。
- 实验只测读取。SQLite 在进程启动时打开，测试期间不换库。真实发布还要实现热切换、失败回退、空快照保护、异常筛选条件、归档下载和边界数据的回归验证。
