# SNH48 三源成员照片库

从官网、塞纳河档案和粉丝站采集照片，保留历史版本。成员相册和照片广场使用同一份照片并集，失效存档是其中有本地备份且已没有有效直链的子集。

## 混合分流 · Nginx + Hono + SQLite

**实验分支** · [返回主线对照表](https://github.com/30466/snh48-member-audit/blob/main/README.md#架构选择与分支导航) · [统一实验说明](https://github.com/30466/snh48-member-audit/blob/bench/compare/bench/README.md)

`npm start` 启动这里保留的原网站。下图说明 `bench/` 中的实验，未替换生产部署。

默认列表和未筛选相册由 Nginx 直接返回。搜索、组合筛选交给 Hono 和 SQLite。实验由测试客户端选择路径，尚未接到正式前端。

```mermaid
flowchart TD
    U["测试客户端"]:::a
    N["Nginx"]:::a
    H["Hono<br/>成员搜索与条件联动"]:::b
    Q["SQLite<br/>照片过滤、计数和分页"]:::b
    B["TypeScript 离线生成查询表"]:::a
    D["Hono 下载 + SQLite 配额"]:::d
    P["默认页 JSON"]:::c
    C["小缓存<br/>仅复用部分查询结果"]:::c
    U --> N
    N -->|组合查询| H
    H --> Q
    B -.-> Q
    N -->|存档| D
    B -.-> P
    N -->|固定路径| P
    H -->|可缓存请求| C
    classDef a fill:#f1f5f9,stroke:#8494ac,color:#18283e
    classDef b fill:#e8f0ff,stroke:#3768cc,color:#173a7a
    classDef c fill:#e9f7ee,stroke:#28955a,color:#12442b
    classDef d fill:#fff4df,stroke:#bd832e,color:#643806
```

| 访客操作 | 本方案如何处理 |
| --- | --- |
| 搜成员 | Hono 在成员摘要中查姓名、拼音等，筛出候选成员编号。 |
| 选照片 | SQLite 按照片版本条件取匹配项并去重。Hono 根据候选版本计算可选条件，选择展示来源。 |
| 翻页 | 组合查询由 SQLite 计数、排序并按页取记录，Hono 组装卡片。默认页面走静态文件。 |
| 下载失效原图 | Hono 校验文件和额度，可写的 `quota.sqlite` 记录每个 IP 的下载次数。 本轮没有压测原图下载。 |

**优势**　默认页不占用查询进程。相同条件被反复访问时，最多缓存 64 组结果，估算上限 2 MiB。关键词搜索和存档不进该缓存。

**取舍**　静态文件、SQLite 和缓存必须来自同一版。筛选条件分散时命中率下降。轻量模式的 82.8 MiB 来自 bench/compare 的单独配置。

[分流规则](bench/static.ts) · [缓存](bench/bounded.ts) · [查询分工](bench/query.ts)

## 模块与入口（原网站和公共采集流程）

| 职责 | 实现 | 运行方式 |
| --- | --- | --- |
| [公众网站](WEBSITE.md) | Vue 3 + TypeScript，Node.js + Hono，SQLite 记录下载次数 | npm start，常驻 18808 |
| [采集和发布](COLLECTION.md) | TypeScript 命令行 src/jobs.ts，MySQL 保存历史，Sharp 生成预览 | 宝塔每周一 02:00 调用一次 |
| [身份核对](REVIEW.md) | 独立 Vue 3 + Hono，src/identity.ts 和 src/shared.ts 计算归属 | npm run review，本机 18809，按需运行 |
| [数据库与备份](PHOTO_DATABASE.md) | MySQL 8，Flyway 版本管理，磁盘保存图片 | 首次初始化或升级时检查 |

以下为各分支共用的采集背景。官网、塞纳河档案和粉丝站分别入库，按成员映射合并历史批次。公开网站的有效图片直接从来源站加载，私有备份不随实验代码发布。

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

## 原网站本地运行

使用 Node.js 24.12+。在根目录运行 npm ci 和 npm run build。已有数据先按数据库文档升级，再运行 node src/jobs.ts catalog 和 npm start。空仓库不含图片、凭据和业务数据，首次采集按运行手册操作。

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
