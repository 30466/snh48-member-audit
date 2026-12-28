# 图库查询实验

仅在本机运行。保留 TypeScript 采集与身份映射。导出阶段复用现有索引，把中文排序和变体字典放到每周批处理，Go 常驻查询时只为当页照片生成完整字段。导出的私有索引留在 local，不能放入网站根目录或 Git。刷新数据后需要重新导出并重启实验服务。

在有 local/catalog.json 的仓库根目录运行，分别开终端启动两个服务再对照。

```sh
node bench/export.ts
go build -o local/gallery bench/gallery.go
GOMAXPROCS=2 GOMEMLIMIT=64MiB local/gallery
# 第二个终端
PORT=18827 node server.ts
# 第三个终端，需要 lsof 和 ps
node bench/check.mjs
```

macOS ARM64，Node 26.12.1 与 Go 1.27.5。64 个请求逐项深比较 JSON 通过，含成员、详情、广场、归档空结果、多选、来源、年份、搜索与越界页。随后分别串行和 8 并发各请求 128 次。RSS 为每轮结束时的驻留内存，非峰值。P95 包含本机 HTTP 和 JSON 解析。

|服务|预热 RSS MiB|串行 RSS MiB|串行 P95 ms|8 并发 RSS MiB|8 并发 P95 ms|
|---|---:|---:|---:|---:|---:|
|Node + Hono 现有实现|268.2|270.3|16.6|272.2|155.2|
|Go + 预处理索引|44.4|46.1|4.7|46.9|14.8|

本轮对比两套实现，无法单独归因于语言。没有测线上机器、图片流量、采集期峰值或浏览器纯静态筛选。Go 只提供 GET /api/gallery，有效分页和多维筛选仍在服务端执行。未实现存档预览、原图配额和文件服务、热更新及生产反代配置。现有图库没有失效存档，切换前还需用专门样本验证归档、每 IP 滚动限额与索引切换。不应直接替换线上服务。
