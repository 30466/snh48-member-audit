# Go + SQLite 查询实验

仅用于本机对照。需要 Node 26、Go 1.27、C 工具链和含 JSON 函数的 SQLite 3.38+。数据库和私有快照放 local/，不可发布。导出前停掉旧实验进程，生成新库后再启动。不可原地修改已打开的 immutable 文件。

在仓库根目录分别运行

```sh
node bench/sqlite.ts
(cd bench/gosql && go build -tags libsqlite3 -o ../../local/sqlgallery .)
GOMAXPROCS=2 GOMEMLIMIT=64MiB local/sqlgallery
# 第二个终端
PORT=18827 node server.ts
# 第三个终端，需要 lsof 和 ps
node bench/testsql.mjs
```

SQLite 按成员编号、规范化搜索文本和成员筛选查出照片编码。Go 每次请求按组合编码只计算一次多来源联动，按年稳定分组，SQLite 按顺序分页取卡片。保留主来源封面，其他版本补充年份。首轮仅实现 /api/gallery，下载实验见下文。未上线，正式接入前应配合不可变版本发布和进程切换，验证有存档的样本。两条连接需要保持同一快照。

2026-12-29 本地 macOS ARM64，33,888 条成员照片，SQLite 约 9.7 MiB。83 组与 Hono 完整 JSON 对比一致。循环样例各 128 请求，8 并发末 RSS 32.6 MiB，P95 7.9 ms。Hono 276.0 MiB、163.3 ms。仅为一次本机回环 HTTP 测试，后半段以较窄的年份查询为主。RSS 是阶段结束采样，不含系统页缓存、图片或每周任务。没有线上吞吐量保证。

## 补充实验：共用 Go 下载处理

同一程序用 BENCH_ARCHIVE 指向仅供本地测试的私有目录。目录包含 allow.json（键和相对路径的二元数组列表）和 images 分层目录，配额单独创建为 bench-quota.sqlite。ARCHIVE_ONLY=1 只启动 18830 下载服务，否则在 18828 同时提供查询。每次修改数据后重启进程。运行 go test -tags libsqlite3 ./... 验证准入、文件校验和配额。

下载时先校验文件，再从同一个文件描述符流式传输，最多两个并行传输。实验假设文件不可变。使用直连对端 IP，禁止直接挂到生产代理后面，否则访客会共用代理的配额。切换前必须接入可信反代 IP、原配额记录和存档缩略图，测试限流与版本发布，处理大文件验证时 SQLite 写锁持续时间。当前没有正式部署。

查询与下载合并运行后，83 组完整 JSON 再次通过。8 并发查询阶段末 RSS 32.3 MiB、P95 8.2 ms。随后两路并发、每路 8 次下载 15 MiB 合成文件，合并服务末 RSS 32.4 MiB，独立下载服务末 RSS 13.6 MiB。两边各 16 次均完整返回。未测 RSS 瞬时峰值。静态端对照见 bench/browser-index 的 bench/README.md。
