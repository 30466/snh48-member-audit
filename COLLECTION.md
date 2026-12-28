# 每周采集和恢复

[项目总览](README.md) · [数据库与凭据](PHOTO_DATABASE.md) · [审核](REVIEW.md) · [网站](WEBSITE.md)

## 只设置一项定时任务

在宝塔计划任务中选择 Shell，每周一北京时间 02:00，以固定用户执行。先准备 Node、MySQL 客户端、mysqldump、Flyway、flock、授权的源库只读连接和本机临时库管理权限，确认任务用户的 HOME、PATH、数据库和磁盘空间。Flyway 只校验图库本身。合作者备份不再执行 CP 迁移，详见[数据库文档](PHOTO_DATABASE.md#合作者备份)。

```bash
cd /opt/snh48-member-audit || exit 1
exec /bin/bash 每周独立采集.command
```

也可将 weekly.service、weekly.timer 分别安装为 snh48-photos.service、snh48-photos.timer，按实际路径及用户调整，只启用 timer。两种调度二选一。仓库本身不会自动注册任务。网站常驻，采集进程在本轮结束后退出。首次全量下载建议先在本地完成。

## 执行次序

1. 校验 Flyway，依次采官网、合作者、粉丝站。各源独立追加，失败仍尝试其余来源，任一脚本失败会停止发布，上一版网站继续运行。
2. 官网及合作者采集时检查现有地址。retired 复查超过 6 天未检查的旧地址。粉丝站 --weekly 检查新增和全历史目录中超过 6 天未检查的地址，包括上次失效的图片。能使用缓存验证时发送条件请求，首次没有验证信息时会重新取文件。周期复查需要时间和流量。
3. mapping 对比身份。catalog --weekly 读取三源历史，按成员和 SHA-256 合并相同文件，保留不同内容及筛选标签。相同文件有任一可用链接就优先直连。404、410、官网占位图或同址换图时，旧文件经校验生成预览。已收录但尚未下载的照片直接使用来源链接，暂按 URL 去重。下载完成后重建索引时按文件内容去重。已知网络异常或响应无效的图片暂不展示。新文件因压缩不同而字节不同时各自保留。
4. 索引写临时文件后替换。空结果或周任务照片减少超过 20% 时中止发布。日志记录检查数、待复核、照片数、新增文件和存档数量。人工确认另见审核文档。

## 故障处理

Linux 使用 flock 防止周任务重叠，分项任务另有 PID 锁。请求超时、网络故障及部分 5xx 自动重试一次，403、429、503 停止该来源并检查访问限制。下载前不足 5 GiB 会停止。磁盘还需容纳每周完整备份及本轮临时表，需定期核查并自行安排保留期。不要删除唯一备份。

检查宝塔任务日志和退出码。中断后粉丝站可运行 node src/jobs.ts fans --resume --weekly，普通 --resume 仅补首次采集缺项。其余来源重新执行对应入口。全部成功后依次执行 node src/jobs.ts retired、node src/jobs.ts mapping、node src/jobs.ts catalog --weekly。建议在宝塔启用失败通知。手动重建前核实采集完整性，普通 catalog 不含 20% 发布保护。

## 旧链接复查

首次检查失败不会删除来源记录。对原本使用 HTTP 的 SHY48 旧成员 JPG，若 HTTPS 连接被拒或网络不可达，下载器会再核对原始 HTTP 地址并保留原查询参数。证书校验错误、访问限制及原生 HTTPS 链接不降级。502 等临时响应重试一次。404 与网络故障分开记录，后续仍按周期复查。JPEG 结尾标记后带填充的文件需通过解码检查才保存。查看结果时取每条地址最新一次观察，不要累加全部历史错误，也不要只看首次采集表。

## 宝塔线上部署（与上面的通用任务二选一）

线上仅由宝塔「成员影像库 · 三源每周更新」每周一 02:00（Asia/Shanghai）执行 `systemctl start photo-weekly.service`。不再启用另一个 timer。服务运行 /opt/snh48-member-audit/weekly-server.sh。Node API 与采集程序分开，网站无需持有源库密码。不要将服务脚本放到网站可写目录。

1. 在服务器 /root/.config/snh48-member-audit/source.cnf 的 [client] 下填写 host、port、user、password，使用授权的备份账号。source.database 只写源库名。两个文件权限 600。禁止将真实配置提交版本库。预检会临时将客户端配置交给专用的 photo_collect 账号使用，退出后清理临时配置。
2. 采集用户家目录 /var/lib/photo_collect 下的 .config/snh48-member-audit/ 存放本机 writer.cnf、restore-sandbox.cnf 和 unattended 标志。前者用于查询、追加图库记录，后者限于 gallerytmp 前缀的随机临时库，不能授予全局建用户权限。合作者原始备份保存在采集用户的 .local/share/snh48-member-audit/partner/，需定期检查空间。
3. 服务器不执行迁移。发布包 weekly-schema.tsv 来自经校验的本地库，按 installed_rank 依次导出 flyway_schema_history 的 version、script、checksum、success 四列（无表头、制表符分隔）。线上逐行比对历史，不能替代 Flyway validate。升级后需重新验证迁移并更新基线。
4. 采集程序 local/images 和 local/previews 指向 /www/storage/photo.abm48.com/ 对应目录。依次采集合作者、官网、粉丝站，复查旧地址、计算映射、构建候选索引。API 账号检查图片可读性后原子替换 catalog.json。任何一步失败保留原索引，已追加的采集历史仍保留。
5. 在 /opt/snh48-member-audit 下执行 `bash weekly-server.sh --check` 只核对本地配置和源库连接。`bash weekly-server.sh --offline-check` 使用本地历史重建候选索引并检查权限，不连接合作者、不发布。查看日志用 `journalctl -u photo-weekly.service -n 50`。缺少凭据、可用空间不足 5 GiB 或服务器关机错过定时点时，需要处理后在宝塔手动执行一次。
