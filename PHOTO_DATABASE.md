# 独立数据库与备份

## MySQL 与 Flyway

现有库运行 node src/jobs.ts validate。新迁移使用 node src/jobs.ts migrate。使用 Unix socket，默认 /tmp/mysql.sock，可设置 PHOTO_MYSQL_SOCKET。Flyway 目标固定为本机 3306 的 snh48_photos。配置目录 ~/.config/snh48-member-audit，秘密文件权限 600。勿提交配置、SQL 备份、名册、图片或人工判断。

仅全新机器可用 node src/setup.ts 创建数据库、迁移及分权账号，需要本机 socket 管理员。若存在同名库、账号或配置目录则退出。既有安装沿用 writer.cnf、reader.cnf 和 ddl.secret。writer 只需业务表 SELECT、INSERT 及相关视图 SELECT。静态导出器读取 local/catalog.json，访客只读取公开 JSON，核对进程使用 writer。

1. 原始基线只允许首次导入。先使用 source --images 采集，再执行 node src/jobs.ts seed local/source-exports/对应目录。程序核对文件指纹后写 member_snapshot、original_photos、photo_files。已有基线禁止覆盖。
2. 官网独立记录 photo_batches、batch_members、captured_photos。每次重新取得名册，条件请求前校验存档，遇到 304 复用，内容变化保留旧版。新文件按 SHA-256 集中存入 local/images，批次清单不再各复制一份。旧官网或原库图片路径仍参与缓存读取。
3. node src/jobs.ts catalog 重建网站索引。update 还会复查历史链接并追加 link_checks。photo_link_history 保留历史，cp_gallery 是已有只读视图。切换 selected_photos 可执行 node src/jobs.ts select 批次号 原因，恢复最初版本将批次号换成 original。此操作不同于重建站点索引。
4. 粉丝站使用 fan_catalogs、fan_members、fan_identities、fan_versions、fan_editions、fan_slots、fan_downloads。只解析公开数据，不执行远端 JS。node src/jobs.ts fans --verify local/fans/索引哈希 可逐项对照本机已保存目录。
5. source_exports、source_export_members、source_export_images 保留每次原库资料及图片地址。失败的下载也保留观察结果。
6. 三源入库后运行 node src/jobs.ts mapping，或重启核对服务。identity_links 的规则 3 为 TS 实现，按原库批次、官网批次、粉丝目录、规则版本查询。历史规则 1 和 2 保留。姓名转换、编号和历史号共同判断，冲突、单独同名不自动关联。R 是原库唯一ID，O 是官网 SID，F 是粉丝主号。口袋 ID 仅作复核依据。
7. identity_decisions 保存确认时间、入库时间、来源及目标签名、备注和上一条记录。来源及目标编号、规范名与原库口袋号仍一致才复用。local/identity-union.json 保存当前批次所有来源的最终归属，尚未确认的独立保留。核对页为启动时的批次，刷新采集后请重启服务。相册重建时合并三源照片，尚未下载的图片可直接使用来源链接。

## 版本边界

合作者当前远程库的 14 张表名与 CP 原版基线相符，按 **CP V0（待核验）** 标识。表清单未见 `flyway_schema_history`。V0 表示迁移起点，不能据此认定远程已执行 baseline 或 31 个成员字段都已核实。CP V1 新增总选排名表，V1.1 导入排名数据，当前 CP 迁移脚本到 V17。

**半年前的 SQL 备份已停用**，仅供历史追溯。禁止将其文件名用作当前库名，或用其数据替代最新远程备份。两项目共用同一个合作者来源，具体库名见本机私有说明 `local/合作者远程库说明.md`。独立图库的 V12 是图库自己的版本，与 CP 版本分别计数。


## 合作者备份

当前源库已通过 SHOW TABLES 确认有 14 张业务表，包含 member_details_zh、user_cps、cp_comments 和 users。旧 SQL 备份仅作历史参考。配置时先用 SELECT DATABASE() 核对当前库名，再用 SHOW COLUMNS FROM member_details_zh 检查采集字段。表名一致不能证明列和行数相同。实际库名保存在私有配置中，本机可查 local/合作者远程库说明.md。

采集合作者原库.command 读取配置目录的 source.database（库名）和 source.cnf（MySQL client 配置）。默认在终端手动输入密码。仅已单独配置无人值守只读账号后才在配置目录放置 unattended 标记。通过 TLS 运行 mysqldump，保留完整 SQL 和校验信息在 ~/.local/share/snh48-member-audit/partner。不会向远端执行迁移或写入。

同一个远程连接只做完整备份。脚本从标准单库 mysqldump 中提取指定表的建表和插入语句，在本机临时库中读取，不运行 CP 的 baseline、migrate 或私有 V1.1。图片库自身的 Flyway 校验保留。需要本机管理员权限，可配置 restore-admin.cnf。正常完成或捕获错误后清理本次临时库及临时账号，完整 SQL 仍保留。已有 auditraw 和 auditwork 副本不变。

| 副本结构 | 提取规则 |
| --- | --- |
| V0 或只有旧图片字段 | 从 member_details_zh 选择固定 31 列，把头像、全身照、历史队服照和历史公式照按分号拆开 |
| V17 两张照片表齐全 | 额外按 member_photo_links.photo_id 关联 photo_assets.id，按 member_id 归属，将 source_path 与原四列取并集 |
| 新增无关表或字段 | 忽略，不影响采集 |
| 成员表为空、必需字段缺失、照片表仅有一张或关联异常 | 停止本轮导入，周任务保留上次网站索引 |

同一成员、同一类型、同一链接只保留一次，旧列优先，新增链接依次追加。原始位置及源库特有属性可从完整备份追溯。图片内容去重仍由图库索引负责。原始备份包含用户数据，不能放入网站公开目录。

仅对可信的标准 MySQL 单库备份执行离线演练。命令会复制备份，验证临时恢复及提取结果，跳过图库业务写入与图片下载。

```bash
node src/jobs.ts partner --from-dump /绝对路径/备份.sql --rehearse
```

去掉 --rehearse 才写入图库，另加 --images 才下载。手工 source 命令可直接读已有本机库，不属于周任务。

规则 4 在规则 3 基础上增加唯一姓名多号关联。原库规范姓名只有一条、官网与粉丝站合计至少两个不同主 SID 且无异名编号冲突时，外站记录统一指向原库，不再列为同名待核对。历史号只作冲突检查和原有匹配依据。已有人工确认优先。粉丝站增量任务先补每位缺少本地公式照的成员，再继续其余下载。刷新核对页重新读取已入库图片。

## V11 官网完整资料和阶段复核

每次采集完整官网名册时，先按 SID 写入 official_profile_runs 与 official_profiles，保存当次官网公开名册返回的全部字段和 UTC 时间。部分 SID 采样不写全量批次。单独刷新资料使用 node src/jobs.ts profiles。既有安装迁移后需要给图库 writer 赋予三张新表 SELECT、INSERT 权限。核对台选择「所有来源」，搜索 O 加官网编号，在官网卡片展开资料。

2026-12-28（北京时间）首次完成三源核对。规则 4，来源批次 2/1/1，共 2650 条来源键、960 个独立归属。identity_decisions 的 confirmed_at 存 UTC，保留全部更正；mapping-baseline.json 只导出各来源编号、最终归属及最新人工确认时间。完整数据库、资料原文和照片留在本机。

每周采集，可每隔 2 至 6 个月重启核对台集中处理变化，查看「新增与变化」。identity_checkpoints 对比编号、规范姓名、口袋号、规则归属及最终归属，照片更新不会触发复核。消失的记录保留历史。人工确认沿用原有校验。整轮复核结束后再执行 node src/jobs.ts checkpoint --confirmed 追加基线，并检查导出的映射差异。该命令不在每周任务内。

## V12 历史观察

在已安装的图库执行 node src/jobs.ts migrate 后，用本机管理账号补充权限。新建库由 setup 自动授权。

```sql
GRANT SELECT, INSERT ON snh48_photos.archive_observations TO 'snh48_photos_writer'@'localhost';
```

archive_observations 按 export_id 关联合作者的来源批次，空编号表示独立复查历史地址。官网仍用 captured_photos，粉丝站仍用 fan_downloads。旧的 original_photos 和 link_checks 继续参与索引。采集时间为 UTC。老版本从未成功保存过的文件无法凭地址恢复。生成网站索引前需要同时具备历史库、最新确认映射和图片文件。具体流程见[每周采集](COLLECTION.md)。
