# 极简存档服务 · Go + SQLite

[总览](README.md) · [前端与 Nginx](WEBSITE.md) · [发布快照](COLLECTION.md)

只监听 127.0.0.1:18810。没有图库查询、远程下载代理或 MySQL 连接。每次请求读取当前版本的私有许可清单，换版无需重启。

| 接口 | 行为 |
| --- | --- |
| GET /api/preview/{key} | 仅许可内的 WebP 预览，不扣额度 |
| POST /api/archive/{key} | 同源 JSON 请求，按清单定位本地文件。SHA-256 校验成功后扣一次，流式返回单张原图 |

每个 IP 滚动 60 分钟最多 500 次。重复下载也计数，已开始发送后中断不退。第 501 次返回 429 和 Retry-After。最多同时传输两张，繁忙时返回 503。缺失或损坏文件不计数。文件按内容哈希存储，禁止原地改写。原图不放入公开目录。

## 构建与运行

在目标系统上用 go.mod 对应 Go 工具链、CGO 和 C 编译器构建。数据库驱动为 go-sqlite3。

```sh
cd archive
go test ./...
go build -o ../local/photo-archive .
```

先建立 local 目录。仅将编译好的程序部署到 /opt/photo-archive/photo-archive。建议交给 systemd 管理，不再用宝塔 Node 项目运行公开 API。用以下内容建立 photo-archive.service，确认本机账号和目录后再启用。

```ini
[Unit]
Description=Photo archive download
After=network.target
[Service]
User=photo_api
ExecStart=/opt/photo-archive/photo-archive
Environment=PHOTO_DATA_DIR=/www/storage/photo.abm48.com
Environment=PHOTO_MANIFEST_DIR=/www/storage/photo.abm48.com/current
Environment=PHOTO_STATE_DIR=/var/lib/photo_api
Environment=PHOTO_TRUST_PROXY=1
UMask=0077
NoNewPrivileges=true
Restart=on-failure
[Install]
WantedBy=multi-user.target
```

PHOTO_DATA_DIR 包含 images 和 previews，PHOTO_MANIFEST_DIR 包含 allow.json，两者只读。PHOTO_STATE_DIR 必须可写，沿用原 quota.sqlite 的 access 表。先备份配额库，切换时不要让旧服务同时处理下载。没有数据库账号或密码需要填写。首次启动前完成一次本地快照发布。

只在本机 Nginx 覆盖 X-Real-IP 时启用代理信任。直连测试关闭 PHOTO_TRUST_PROXY。若另接 CDN，先在 Nginx 配置可信来源并核实真实访客地址。上线测试应确认两个外部 IP 配额隔离、伪造请求头无效、预览正常、换版后已撤销的文件不可下载。不要在生产库批量消耗用户额度，边界测试使用临时目录。
