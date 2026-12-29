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

SQLite 按成员编号、规范化搜索文本和成员筛选查出照片编码。Go 每次请求按组合编码只计算一次多来源联动，按年稳定分组，SQLite 按顺序分页取卡片。保留主来源封面，其他版本补充年份。当前仅实现 /api/gallery，不承接存档预览、配额或文件传输。未上线，正式接入前应配合不可变版本发布和进程切换，验证有存档的样本。两条连接需要保持同一快照。

2026-12-29 本地 macOS ARM64，33,888 条成员照片，SQLite 约 9.7 MiB。83 组与 Hono 完整 JSON 对比一致。循环样例各 128 请求，8 并发末 RSS 32.6 MiB，P95 7.9 ms。Hono 276.0 MiB、163.3 ms。仅为一次本机回环 HTTP 测试，后半段以较窄的年份查询为主。RSS 是阶段结束采样，不含系统页缓存、图片或每周任务。没有线上吞吐量保证。
