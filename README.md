# SNH48 三源成员照片库

**默认开发分支 `static-gallery`** · 成员相册、照片广场和失效存档共用一份按成员合并的历史图库。网站在浏览器里搜索和翻页。有效照片直连来源站，只有失效或换图且已备份的原图从本站下载。

| 模块 | 技术和责任 | 运维说明 |
| --- | --- | --- |
| 公开前端 | Vue 3、TypeScript、Web Worker。Nginx 提供页面和公开 JSON | [前端构建与路由](WEBSITE.md) |
| 存档后端 | Go、SQLite。校验许可和文件，按 IP 限制原图下载 | [后端配置与测试](ARCHIVE.md) |
| 周更任务 | TypeScript、MySQL、Sharp。采集三源、增量备份、生成并发布快照 | [定时任务与回退](COLLECTION.md) |
| 内部维护 | 本机 Vue + Hono 核对身份，Flyway 管理采集表 | [身份审核](REVIEW.md) · [数据库](PHOTO_DATABASE.md) |

```mermaid
flowchart TD
 U["访客 · Vue 3"] --> W["浏览器 Web Worker<br/>搜索、组合筛选、排序、分页"]
 W -->|按需读文件| N["Nginx 静态站点"]
 N --> P["公开 JSON<br/>首页、成员相册、索引、分片"]
 U -->|有效照片| X["来源站原图"]
 U -->|存档预览或原图| R["Nginx 反向代理"]
 R --> G["Go 存档服务"]
 G --> A["私有许可清单、预览及备份"]
 G -->|仅原图扣额度| Q["独立 SQLite<br/>每 IP 滚动一小时 500 张"]
 T["每周一 02:00<br/>TypeScript 三源采集"] -.-> M["MySQL 历史和身份映射"]
 T -.-> A
 M -.->|离线生成并校验| P
 style W fill:#e9f7ee,stroke:#28955a,color:#12442b
 style G fill:#e8f0ff,stroke:#3768cc,color:#173a7a
 style Q fill:#fff4df,stroke:#bd832e,color:#643806
```

### 一次访问怎样完成

1. 首页和照片广场首屏提前生成。浏览器在首页返回后预取紧凑索引，开启省流量时按需获取。普通分享链接直接读取成员 JSON。
2. 11 类成员条件和 7 类照片条件可以联动。照片同类多选取并集，不同条件同时满足。官网链接可以借用同图粉丝站的年份，但年份、队伍等必须命中同一版本。浏览器按页显示 20 项，图片懒加载。
3. 外链只提供查看和保存 TXT。Go 提供失效存档的 WebP 预览及单张原图下载，预览不扣额度。Go 停机时仍可浏览静态相册、筛选和访问外链。
4. 周更发布新版本，已经打开的标签页继续读取原版本，刷新后切换。每周任务结束即退出。下载次数保留在版本目录以外。

### 为什么选择浏览器筛选

照片按周更新，访客看到相同的数据，连续筛选可以复用本机已加载的分片。代价是首次查询新范围可能需要下载额外文件，手机也要承担计算。旧实验的[模拟移动端对照](bench/README.md)中，静态版连续切换年份较快，Go 查询版冷开分享相册较快。新版已调整预加载与点击等待时间，旧数字仅供参考。

[原主线 main 和分支对照](https://github.com/30466/snh48-member-audit/tree/main) 保留 Hono + 全量 JSON 的代码，可供回退。[Go 查询分支](https://github.com/30466/snh48-member-audit/tree/bench/go-sqlite)保留服务端筛选备选方案。切换 GitHub 默认分支不会自动更新宝塔。


## 三个来源

三套来源在本机 MySQL 的 `snh48_photos` 库中分表保存，各自保留来源编号和采集批次。

| 来源 | 采集内容 | 身份编号 |
| --- | --- | --- |
| [SNH48 GROUP 官网](https://www.snh48.com/member_list.html)及各分团官网 | [官方公开名册](https://h5.48.cn/resource/json/allmembers_0.jsonp)返回的完整资料、当前头像和队服照。每次保留快照，以便追溯变化 | `O` + 官网 SID |
| 塞纳河档案，由 **路空空k** 维护 | 只读导出授权数据库，保留完整 SQL 备份，按实际表结构提取成员资料及新旧照片链接，下载可用图片 | `R` + 原库唯一 ID。原库 SID、口袋 ID 分开保存 |
| [粉丝站 · SNH48 GROUP 历年公式照检索](https://snh48-group-member-girls-gsz-1301155593.cos.ap-shanghai.myqcloud.com/SNH48_GROUP_MEMBER_GIRLS_GSZ/memberListSearch.html) | 独立采集公开目录、历史团体编号、各期公式照和队服照。图片来自粉丝站自己的腾讯云 COS | `F` + 粉丝站主号，另存历史 SID |

合作者的当前远程库名以本机 `~/.config/snh48-member-audit/source.database` 为准。半年以前的 SQL 文件名已停用，不能用于推断线上库名。详见[备份与源库核对](PHOTO_DATABASE.md#合作者备份)。

## 三源怎样认出同一位成员

**官网和粉丝站使用同一套 SID 编号体系，塞纳河档案有自己的唯一 ID。** 图库把官网 SID、粉丝站主号和历史 SID 与合作者档案中的 SID、姓名交叉核对，归到同一份成员档案。一个人可能有多个 SID。没有原库对应记录时也保留外站档案。

官网另有 `pocket_id`（口袋48账号编号）。值为 0 时按缺失理解，不能用来关联成员。非零值可以辅助核对。详见[编号对照、真实案例和核对统计](REVIEW.md#三源编号对照)。

## 合作者数据库版本

合作者当前远程库的 14 张表名与 CP 原版基线相符，按 **CP V0（待核验）** 标识。表清单未见 `flyway_schema_history`。V0 表示迁移起点，不能据此认定远程已执行 baseline 或 31 个成员字段都已核实。CP V1 新增总选排名表，V1.1 导入排名数据，当前 CP 迁移脚本到 V17。

**半年前的 SQL 备份已停用**，仅供历史追溯。禁止将其文件名用作当前库名，或用其数据替代最新远程备份。两项目共用同一个合作者来源，具体库名见本机私有说明 `local/合作者远程库说明.md`。独立图库的 V12 是图库自己的版本，与 CP 版本分别计数。

图片库独立运行，周任务不需要 CP 仓库、CP 迁移脚本或总选私有数据。两种结构共用一个源库连接。[兼容规则与离线演练](PHOTO_DATABASE.md#合作者备份)。

## 本地运行

使用 Node.js 24.12+。在根目录运行 npm ci 和 npm run build。已有数据先按数据库文档升级，依次运行 `node src/jobs.ts catalog` 和 `npm start`。空仓库不含图片、凭据和业务数据，首次采集按运行手册操作。

| 入口 | 命令 | 用途 |
| --- | --- | --- |
| 核对成员.command | npm run review | http://127.0.0.1:18809 三源核对，确认直接写本地 MySQL |
| 浏览图片库.command | npm start | http://127.0.0.1:18808 图库，仅访问本地索引 |
| 采集官网.command | node src/jobs.ts official | 增量下载，完整批次入库。--sid 10341 仅采样，--full 跳过条件复用 |
| 采集粉丝站.command | node src/jobs.ts fans | 刷新索引，跳过已下载。--resume 接上次，--limit 10 限量，--index-only 仅索引，--retry 复查失败链接 |
| 采集合作者原库.command | [备份配置](PHOTO_DATABASE.md) | 只读备份，兼容 CP V0 和 V17 |
| 采集原库成员与图片.command | node src/jobs.ts source --images | 从本机 cp_local 只读取得成员及图片 |
| 更新图片库.command | node src/jobs.ts update | 完整官网采集、历史地址复查、更新网站索引 |
| 名册差异 | node src/jobs.ts compare | 官网对比最新原库快照，追加旧快照 JSON 路径则与旧名册相比。输出 local/rosters |


## 测试

npm run build 检查类型并打包两个前端。npm test 运行离线测试。RUN_PHOTO_DB_TEST=1 npm test 另在随机临时 MySQL 库验证迁移、审核和历史并集，需本机测试库管理权限。

Go 服务测试在 archive 下运行 `go test ./...`。生产配置见 [ARCHIVE.md](ARCHIVE.md)。
