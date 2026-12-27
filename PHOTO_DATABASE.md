# 独立照片库与链接沿革

## 哪个系统负责什么

- 成员姓名、所属队伍、简介、经历、排名等仍从原业务库获取。这里的原始成员快照供核对身份、追溯原图和恢复使用。所有操作都不写回业务库。
- 照片使用独立的 MySQL 库 `snh48_photos`。在 Workbench 的本机连接刷新 Schemas，展开 Tables 和 Views。这个库有独立的 Flyway 历史，与 CP 库原有 V17 迁移分开管理。无需撤销那次迁移。
- 目前未修改 CP 的 Hono 服务，切换只影响本机照片库。后续接入时，后端用单独只读连接按成员 ID 批量查 `current_member_photos`，在应用中合并资料。不要跨库建外键，不要让浏览器连接 MySQL。主库身份发生变化时先核对映射，查不到或照片库不可用时沿用主库原图。
- 本地文件位于仓库隔离目录 `local/images/`。正式提供图片前先核实展示授权和发布范围，分发已选中的文件或上传至对象存储。不要把整个 local 目录作为网站目录。

## 四次迁移与两套数据

| Flyway 版本 | 表或视图 | 用途 |
|---|---|---|
| V1 | member_snapshot | 原库 31 个字段的静态副本，包括简介与原始分号链接 |
| V1 | original_photos | 按成员、类型、位置拆开每个原始地址，记录本次取图结果，失效也保留 |
| V1 | photo_files | 按内容 SHA-256 保存唯一文件标识与相对路径，允许多位成员或多个位置共用同一文件 |
| V2 | photo_batches | 每份清单一个可追溯批次，同一文件重复导入沿用原批次 |
| V2 | batch_members | 官网 SID、姓名、团体与原始成员 ID 的匹配结果。歧义保留待查 |
| V2 | captured_photos | 保存成功、缺图和异常位置。固定网址换图后两个批次各自保留内容 |
| V3 | photo_candidates | 只含身份匹配且文件可用的候选图片 |
| V3 | photo_releases | 每次选择记录批次、UTC 时间和原因。空批次表示回到原始版 |
| V3 | selected_photos、current_member_photos | 前者为选定批次的有效候选，后者合并缺位回退，供以后只取一套图片的客户端读取 |
| V4 | link_checks、photo_link_history | 追加复查记录，统一查看每个原始链接和官网链接的时间、结果、内容指纹 |
| V4 | photo_library | 按成员、类别、文件内容汇总各批的有效照片，供独立图库使用 |

数据库约束只在本库内生效。每个文件通过原始位置或官网位置与成员关联。照片文件不放进 MySQL。照片采集时间不等于拍摄日期。旧链接今天能取到的内容也不一定是链接当初入库时的内容。

## 独立图库只追加，不替换

双击「更新图片库.command」手动运行一次。脚本检查 Flyway、重新采集名册及当前图片、导入新批次、复查历史链接、生成本机索引。定时器需要单独安装。手动运行或配置每周任务，详见 README。采集仍需要读取图片来识别原址换图，硬盘按内容去重，项目内新批次目录与长期存储复用相同的文件。首次导入的原始备份另存。

每次观察由来源、批次、位置及观察时间确定。成功时映射到一个 SHA-256，失败时只记状态。相同文件可对应多个链接，同一网址也可以先后对应多个文件。因此不能将 URL 或文件哈希单独设成整个映射表的唯一键。新出现的成员没有可信映射时先保留在批次表，不能直接挂到同名成员。历史网址复查若发现了新的内容，先存入文件表和检查记录，不把陌生照片自动认给旧主人。

- 头像取已核对官网批次中最近的成功版本，没有才取原库。其他类别合并新旧，按文件指纹去重，官网记录在前。姓名和团体显示本地快照，CP 接入留待后续。
- 官网或原图地址最近仍对应这个文件时，浏览器直接访问来源站。相同内容还有可用地址时优先用有效地址。复查返回 404、410、原址换图或暂时失败且已无有效来源时，保留原图并分类标记。暂时失败不等于已经删除。首次就未能取回的图片没有可下载文件。
- V4 图库不依赖 V3 的选中批次。日常更新不执行 select，也不删任何版本。中途失败可用 `python3 -m member_audit.library local/runs/对应目录名` 对已生成 photos.json 的当次清单重试。单独运行 `python3 -m member_audit.library` 只在本机重建索引。
- `local/catalog.json` 为网站只读索引，运行时不连接 MySQL。双击「浏览图片库.command」打开本机 [图库](http://127.0.0.1:18808/)。更新后重新查询即可加载新索引。预览使用 Vue 和 Hono，需 Node.js 24.12+ 和 npm，关闭启动窗口即可停止。

## 失效存档和带宽

普通图片直接引用原图站 URL，目录、脚本和清单查询仍使用本站的流量。失效存档页只展示元数据，下载端只提供索引中没有可用外链的已归档文件。禁止把 local 目录设置为静态根目录，以免绕过口令检查。下载前应确认图片分发授权。

- 本机第一次启动自动产生随机口令，保存在 `~/.config/snh48-member-audit/download.key`，仅当前用户可以读取。口令只通过 POST 请求提交。需要更换时替换文件后重启。默认联系提示为「请联系站点管理员获取口令」，可通过 PHOTO_CONTACT 环境变量填写公开联系方式。
- 每 IP 滚动一小时 50 次下载授权或 5 次错误口令后暂停。状态保存到 local/quota.sqlite，来自客户端的转发头不用于判断 IP。当前只监听 127.0.0.1。上线前需配置 HTTPS、可信反向代理下的真实 IP 传递和站点总流量上限。当前配置直接放在反代后会把所有用户计入同一限额。IP 配额无法单独保证总带宽。
- 来源站可能限制外链，链接状态以最近一次采集为准。浏览器临时加载失败不会自动调用本地下载服务。

## V3 单图兼容视图如何选择版本

以原成员 ID、类别、原始序号三个值确定位置。官网头像对应 avatar，四张队服照对应 full_body 的 1 到 4。历史队服和历史公式照仍保留自己的独立类别。

1. 按 SID 和姓名核实身份，两边都要唯一。相同姓名有多个 SID、本地重名、同号异名、缺号时不自动匹配。采集时一张图对应多个 SID 也暂缓启用。
2. 将采集结果按批次完整保存。没有成功响应、文件未通过校验或匹配存在歧义时不选用。清单缺位置、哈希不符或网址不匹配，整批拒绝。
3. 手动选择批次后，有有效候选的位置优先读归档文件。其他位置保留原始快照中的图片或链接。没有原图时前端仍需显示缺图提示。原始列、原始地址和前一批照片均不覆盖。
4. 兼容视图每次启用都选择一份完整批次。缺位回退到原始快照，不自动继承上一批。小范围采集只用于核对，不要把单人清单当成全站版本。回退只需再选择旧批次或 original，不执行数据库降级。

## 数据库初始化和兼容视图操作

本机已初始化时先看状态。Python 3.10+，MySQL 8.0，Flyway CLI。以下命令在独立项目根目录执行。

```bash
python3 -m member_audit.photo_db validate
python3 -m member_audit.photo_db status
```

新机器初始化才需要下面的步骤。创建命令只用于支持本机 socket 管理员登录的开发机，遇到同名数据库、账号或配置目录会停止。导出仅访问本机 cp_local 的成员资料和总选表，使用只读配置。配置、备份和照片均不得提交。

```bash
python3 -m member_audit.photo_setup create
python3 -m member_audit.photo_setup export --source "$HOME/.config/cp-atlas/local.cnf"
python3 -m member_audit.originals
python3 -m member_audit.photo_db seed
```

原始快照只能写入一次。已创建的数据库以后使用 `python3 -m member_audit.photo_db migrate` 应用新增结构版本，随后 validate。导入数据和选择图片不触发 Flyway 迁移。

```bash
# 每次官网全量采集用新目录。可直接使用已有的照片清单目录。
photos="$HOME/Documents/成员资料核对/官网照片-$(date +%s)"
python3 -m member_audit.photos -o "$photos"
python3 -m member_audit.photo_db stage "$photos"
python3 -m member_audit.photo_db status
# 按实际批次号操作
python3 -m member_audit.photo_db select 1 --reason "已核对首批官网照片"
python3 -m member_audit.photo_report
# 如需恢复原图再执行
python3 -m member_audit.photo_db select original --reason "恢复原始快照"
```

每次切换后重新运行 `python3 -m member_audit.photo_report`，打开 `local/新旧照片对照.html`。对照页是生成时的静态快照。它不连接数据库，也不会改变选择。

## 在 Workbench 核对

```sql
USE snh48_photos;
SELECT version, description, success FROM flyway_schema_history ORDER BY installed_rank;
SELECT id, batch_id, selected_at, reason FROM photo_releases ORDER BY id DESC;
SELECT batch_id, match_status, COUNT(*) FROM batch_members GROUP BY batch_id, match_status;
SELECT origin, kind, COUNT(*), COUNT(file_sha) FROM current_member_photos GROUP BY origin, kind;
SELECT member_id, kind, position_no, origin, batch_id, storage_path, source_url
FROM current_member_photos WHERE member_id=1545 ORDER BY kind, position_no;
```

## 备份与权限

本机 `~/.config/snh48-member-audit/` 分开保存迁移、导入和只读连接配置。读取账号只允许访问最终视图。导入账号不具有 UPDATE 和 DELETE 权限。建库后备份 schema 与数据时，同时备份 `local/images/`、`local/manifests/` 和 `local/original/`。文件与清单放到仓库外的安全备份介质，不能仅备份数据库。恢复到新环境先按顺序建立账号和视图，再恢复业务数据，核实视图 DEFINER 和只读授权。禁止把真实数据交给 CI。

本机可用 `RUN_PHOTO_DB_TEST=1 python3 -m unittest discover -s tests -v` 在随机命名的临时库验证迁移、重复导入、同一网址换图、切换和回退。测试结束只清理自己创建的临时库。


## 首次导入与恢复验证

原始资料与 cp_local 对比 962 人的 31 列全部一致。local/original/members.sql 含原始成员表和 630 条排名。4,635 个地址保留 4,655 个原始位置，成功存档 4,465 个地址。105 个网络异常、63 个 404、2 个文件无效。首批官网 771 个 SID，原始 3,855 个位置含 176 个 404。匹配 717 位成员，54 个身份待核对。所有文件合计 6,832 个内容指纹已逐一核验，包含暂不展示的文件。

本机 local/photo-data.sql 是首批导入时的独立库业务数据备份，无建表指令。已在新建临时库顺序运行 V1 到 V4 并恢复此备份，检查 962 份资料、6,832 个文件标识和 8,510 条来源记录。恢复到全新空库时，需先核实 V3 的初始化记录是 photo_releases 唯一一行，避免与备份中的原始选择记录重复。不要向已有业务数据的库直接导入。该本机备份不替代异地备份。

在 Workbench 按下列方式检查同一地址的历史，示例取成员 1545 的全身照记录。用 source_url 可以追查包括复查在内的所有来源，用 file_sha 可以从 photo_files 找到同一文件的相对路径。

```sql
SELECT h.origin,h.batch_id,h.sid,h.position_no,h.observed_at,
       h.source_url,h.fetch_status,h.file_sha,f.storage_path
FROM photo_link_history h LEFT JOIN photo_files f ON f.sha256=h.file_sha
WHERE h.source_url IN (
    SELECT source_url FROM photo_link_history
    WHERE member_id=1545 AND kind='full_body'
)
ORDER BY h.source_url,h.observed_at;
```

### V5 · CP 只读相册

Flyway 迁移创建 cp_gallery。向 CP 的独立读账号授予该视图的 SELECT 即可，无需开放成员原表或文件路径。视图直接读取 V4 历史，按地址最近检测结果排除失效和换图旧版本，同一成员同类同内容只保留一个地址。仅含头像、全身照和队服，不包含历年公式照。与 V3 手动发布相互独立，每周采集提交后自动可见。停用时移除 CP 端 PHOTO_DB 配置并重启即可。

### V6、V7 · 分来源保存

V6 使用 fan_catalogs 保存索引摘要与地址，fan_members 和 fan_identities 记录站内身份，fan_versions、fan_editions 记录每个版本和所属队伍。fan_slots 记录图片位置，fan_downloads 逐次追加地址、采集时间、结果与文件摘要。相同字节可复用 photo_files，不能据此合并人物。源站仅给出版本时 published_on 为空。V7 清空首次试跑的候选关联，采集不再读取成员原表做匹配。V5 视图不包含粉丝站。

V7 的 source_exports、source_export_members、source_export_images 分别保存原库导出批次、成员原始 JSON、图片链接位置。已有 original_photos、captured_photos 与旧快照原样保留。新表需为本机图片库写入账号逐表授予 SELECT、INSERT，不授予 CP 账号访问新表的权限。

后续工作按顺序进行

1. 三个来源独立完成下载、失败清单、校验与备份恢复演练。
2. 再核对繁简体、旧名、同名与历史 SID。处理冲突时保留原始署名和各来源记录，无法可靠判断的交给维护者复核。
3. 确认映射和展示授权后再发布。CP 退役旧图片表、字段前需切断旧接口的回退依赖，使用单独的 CP Flyway 迁移，仅适用于自管副本，不修改合作方库。

## 三源成员核对（V8、V9）

在独立图库中运行，使用已入库的最新原库快照、官网批次、粉丝目录。未入库的下载目录不参与。给本地采集账户授予 identity_links 的 SELECT、INSERT 权限。只写映射，图库发布及 CP 不变。

```sh
python3 -m venv local/mapenv
local/mapenv/bin/pip install opencc-python-reimplemented==0.1.7
python3 -m member_audit.photo_db migrate
local/mapenv/bin/python -m member_audit.identity
```

打开 local/三源成员核对.html。按 export_id、batch_id、catalog_id 和 rule_version 一起查询 identity_links。每条外部记录最多关联一条原库记录。原库唯一ID是快照内的引用，口袋ID单列展示，不用于比较。官网使用 sid，粉丝站使用 fan_sid 及 fan_identities.historical_sid，队内相对编号不可单独用来识别人。

规则 1 做繁简、空格和宽度规范化。规则 2 增加呉、亜、単、霊、娯的字形转换。只有同号同名唯一命中且其他来源没有编号冲突才关联。旧报告 multiple_official 表示官网同名多号，逐个编号判断。review 为待核对，missing 无候选。evidence 保留姓名规范化结果、候选原库 ID 和同号来源。待核对记录不参与关联，后续可参考转团记录、期数、公开资料和原图文件一致性。重复运行同批次校验结果，变更规则时提升版本。照片下载进度与名册匹配数量无关。

## V10 人工确认与三源并集

先运行上面的 identity 命令，再运行 local/mapenv/bin/python -m member_audit.review。需要采集账户对 identity_decisions 有 SELECT 和 INSERT 权限。用浏览器打开 local/成员逐条确认.html。文件引用同目录下的 images，部分未下载的粉丝照片按需直连公开站点。请保留整个 local 目录，不要上传。列表包含未关联原库、未确定外部记录、同一来源的规范化重名及编号冲突。多类可重叠，按来源记录计数。无直接候选时提示同姓、等长且仅差一字的近似名。

每条选择指向一条主记录。R 为原库唯一ID，O 为官网 SID，F 为粉丝主号。独立保留指向自身，可被其他记录引用。优先让官网和粉丝记录指向原库。如果原库为主，对其选独立保留，对来自其他站的记录分别选与此人相同。不同来源均可独立存在。浏览器暂存仅限同一浏览器及文件位置，换批次前先导出并导入。

用 local/mapenv/bin/python -m member_audit.review "/路径/成员判断.json" 导入并重新生成。命令拒绝批次不符、旧判断覆盖和循环关联。identity_decisions 追加保存人工确认的 UTC 时间、入库时间、备注、原始批次和前次判断 ID。相同来源键和规范姓名（原库还校验口袋号）才沿用，目标缺失或特征变化标记复核。规则关联时间见 identity_links.created_at，与人工确认时间分开。local/identity-union.json 的 roots 含当前三份名册的每条来源键和最终归属，人工优先，未关联记录各自保留。用于后续展示，不回写来源或发布。新批次重新执行 identity、review 即可。
