# SNH48 三源成员照片库

从官网、塞纳河档案和粉丝站采集照片，保留历史版本。成员相册和照片广场使用同一份照片并集，失效存档是其中有本地备份且已没有有效直链的子集。

## 当前主线 · Vue + Hono + JSON

以下为主线实现。[查看十个分支和选型依据](#架构选择与分支导航)

每周生成图库目录。访客打开相册时，Hono 从内存中查找照片，浏览器再向图片来源站请求原图。

```mermaid
flowchart TD
    U["Vue 3 · 浏览器"]:::a
    N["Nginx · 网站入口"]:::a
    H["Node.js + Hono<br/>搜索、筛选、排序、分页"]:::b
    I["私有 JSON 索引<br/>加载到服务内存"]:::c
    D["存档原图 + SQLite 配额"]:::d
    M["每周采集 · TypeScript + MySQL"]:::a
    U --> N
    N -->|图库请求| H
    H -->|查询| I
    H -->|下载| D
    M -.->|生成| I
    classDef a fill:#f1f5f9,stroke:#8494ac,color:#18283e
    classDef b fill:#e8f0ff,stroke:#3768cc,color:#173a7a
    classDef c fill:#e9f7ee,stroke:#28955a,color:#12442b
    classDef d fill:#fff4df,stroke:#bd832e,color:#643806
```

| 访客操作 | 本方案如何处理 |
| --- | --- |
| 搜成员 | Hono 在成员编号、姓名、缩写、拼音和期数中查找。 |
| 选照片 | Hono 遍历已加载的照片和版本，算出可选条件、计数与封面。 |
| 翻页 | Hono 对列表排序后每页返回 20 项。打开相册时获取该成员匹配的照片。 |
| 下载失效原图 | Hono 校验文件和额度，可写的 `quota.sqlite` 记录每个 IP 的下载次数。 |

**优势**　可以沿用现有部署。采集数据库短时离线时，网站仍能用已发布目录提供查询。

**取舍**　服务需保留全量对象，访问广场时即使只展示 20 张也要先筛选、排序。

[公开站服务](server.ts) · [筛选定义](src/photoFilters.ts) · [每周任务](weekly-server.sh)

## 架构选择与分支导航

**现阶段保留主线运行，下一版优先验证 Go + SQLite。** 站点按周更新，访客主要看相册和筛选。每周采集仍用 TypeScript 和 MySQL，线上查询只需要一份可替换的只读快照。下表点击分支可看各自流程图。

| 分支 | 谁处理查询 | 主要用途 |
| --- | --- | --- |
| [`main`](https://github.com/30466/snh48-member-audit/blob/main/README.md) | Hono 在内存中查 JSON | 部署简单，适合继续运行和回退 |
| [`bench/json`](https://github.com/30466/snh48-member-audit/blob/bench/json/README.md) | 原 Hono 服务 + 测试客户端 | 保留可重复的对照基准 |
| [`bench/static`](https://github.com/30466/snh48-member-audit/blob/bench/static/README.md) | Nginx 取现成页面 | 适合默认页，不支持任意筛选 |
| [`bench/sqlite`](https://github.com/30466/snh48-member-audit/blob/bench/sqlite/README.md) | Hono 搜成员，SQLite 查照片 | 保留 TypeScript，减少内存 |
| [`bench/mysql`](https://github.com/30466/snh48-member-audit/blob/bench/mysql/README.md) | Hono 搜成员，MySQL 查照片 | 多个服务可共享读表 |
| [`bench/hybrid`](https://github.com/30466/snh48-member-audit/blob/bench/hybrid/README.md) | 固定页走静态，其他走 Hono 和 SQLite | 热门请求多时收益大 |
| [`bench/compare`](https://github.com/30466/snh48-member-audit/blob/bench/compare/README.md) | 对比七种 Linux 配置 | 用于复现实验和比较成本 |
| [`bench/go`](https://github.com/30466/snh48-member-audit/blob/bench/go/README.md) | Go 在内存查预处理索引 | 无需在线 SQL，代码路径短 |
| [`bench/browser-index`](https://github.com/30466/snh48-member-audit/blob/bench/browser-index/README.md) | 浏览器 Worker 筛选和分页 | 反复筛选快，可独立浏览 |
| [`bench/go-sqlite`](https://github.com/30466/snh48-member-audit/blob/bench/go-sqlite/README.md) | SQLite 搜成员和取页，Go 算照片规则 | 首次筛选与打开分享相册快 |

### 下一版建议架构（尚未上线）

```mermaid
flowchart TD
    T["每周一 02:00<br/>TypeScript 采集三源"]:::a
    M["MySQL<br/>保存所有批次和人工映射"]:::a
    Q["只读 SQLite<br/>当前图库快照"]:::c
    V["访客 · Vue 3"]:::a
    N["Nginx"]:::a
    P["前端页面、JS 和 CSS"]:::c
    G["Go<br/>组合筛选与下载校验"]:::b
    L["私有原图 + 可写配额库"]:::d
    V --> N
    N --> P
    N -->|查询或下载| G
    G -->|读取当页| Q
    G -->|存档下载| L
    T -.-> M
    M -.->|离线生成并校验| Q
    classDef a fill:#f1f5f9,stroke:#8494ac,color:#18283e
    classDef b fill:#e8f0ff,stroke:#3768cc,color:#173a7a
    classDef c fill:#e9f7ee,stroke:#28955a,color:#12442b
    classDef d fill:#fff4df,stroke:#bd832e,color:#643806
```

实线是访客请求，虚线是每周更新。**静态前端**表示页面、脚本和样式可以直接发给访客，**静态查询**才表示搜索和翻页也不用在线查询接口。推荐方案保留查询接口。SQLite 是本机数据库文件，无需再启动一个数据库服务。更新图库时只换只读文件，下载配额单独保存。

提前生成默认列表和相册也可行。现有 Go + SQLite 实验仍由 Go 返回这些数据。建议等线上访问统计能确认哪些页面最热门，再决定是否为它们单独生成静态 JSON。

### 用一次查询看懂分工

例如在广场选「官网、2024 年、Team G」，再看第 2 页。当前有 **11 类成员条件、7 类照片条件**。同一张图可以用官网链接和粉丝站补录的年份，但年份、队伍必须在同一版本上成立。不能把 2024 年 Team X 和 2023 年 Team G 拼成命中。先按规则选出照片，再在去重结果中取第 21 至 40 项。

- 主线让 Hono 在内存中处理完整请求。MySQL 留存历史，SQLite 只记录下载次数。
- 推荐版让 SQLite 先找成员，Go 判断上面的照片规则并排序，SQLite 再读取当页详情。访问失效原图才需要写入独立配额库。
- 静态查询版把相同规则交给浏览器。已有分片可重复使用，首次访问新范围则要下载数据。纯静态文件本身无法落实每个 IP 每小时 100 张的下载限制。

### 为什么选择 Go + SQLite

| 同一份图库，三轮中位数 | 静态查询 + 独立下载 | Go + SQLite |
| --- | ---: | ---: |
| 打开首页 | 613 ms | 531 ms |
| 进入照片广场 | 132 ms | 228 ms |
| 首次选年份 | 550 ms | 216 ms |
| 后续切换年份 | 133 ms | 217 ms |
| 直接打开分享相册 | 664 ms | 502 ms |
| 首页到十次筛选的压缩流量 | 179.2 KiB | 78.8 KiB |

两版均通过 83 组结果对照。Chrome 模拟移动设备，网络约 4 Mbit/s、延迟 80 ms，页面 CPU 四倍降速，未加载原图。另测下载后，独立 Go 下载进程约 13.6 MiB，合并进程约 32.4 MiB。差额约 19 MiB。数据是本机阶段末采样，不能推算生产峰值或长期稳定性。[浏览器测试方法和边界](https://github.com/30466/snh48-member-audit/blob/bench/browser-index/bench/README.md)

如果访问以分享、首次查看和少量筛选为主，推荐版等待较短，手机传输较少。如果实际用户经常连续切换条件，或查询服务承压，再考虑静态查询。若团队要保持全 TypeScript，可选 Hono + SQLite。只有需要多人实时写入或多台服务实时共享数据时，再优先评估在线 MySQL。

**语言和数据组织是两个选择。** 同一组 Linux 实验里，保留 Node + Hono，把全量 JSON 改为只读 SQLite 后，混合 8 并发阶段末 Node 内存从 314.23 降到 115.35 MiB。换用 MySQL 查询表为 224.48 MiB，未计数据库进程。Go 测试还改了数据编码和算法，且运行环境不同，不能据此算出单纯换语言的收益。[Linux 实验原始数据](PERFORMANCE.md)

### 切换前还要验证什么

1. 接好存档预览、可信代理传递的真实 IP 和原有配额记录，验证连续下载第 101 张被限制。
2. 周更生成新快照后先校验再切换，保留旧版。模拟采集失败、切换失败和回退，下载次数不能随快照一起清空。
3. 用安卓真机和接近服务器配置的环境验证首屏、分享、复杂筛选及采集与访问同时发生时的资源占用。通过后再决定上线，保留主线作为回退方案。

## 主线模块与入口

| 职责 | 实现 | 运行方式 |
| --- | --- | --- |
| [公众网站](WEBSITE.md) | Vue 3 + TypeScript，Node.js + Hono，SQLite 记录下载次数 | npm start，常驻 18808 |
| [采集和发布](COLLECTION.md) | TypeScript 命令行 src/jobs.ts，MySQL 保存历史，Sharp 生成预览 | 宝塔每周一 02:00 调用一次 |
| [身份核对](REVIEW.md) | 独立 Vue 3 + Hono，src/identity.ts 和 src/shared.ts 计算归属 | npm run review，本机 18809，按需运行 |
| [数据库与备份](PHOTO_DATABASE.md) | MySQL 8，Flyway 版本管理，磁盘保存图片 | 首次初始化或升级时检查 |

```mermaid
flowchart TD
 A[三源独立采集] --> B[(MySQL 历次记录)]
 A --> C[本地图片文件]
 B --> D[成员映射]
 E[本机审核台] --> D
 D --> F[跨批次合并及链接判定]
 C --> F
 F --> G[网站索引及存档预览]
 G --> H[Hono 网站]
 H --> I[Vue 相册和广场]
 I --> J[有效图片由浏览器直连来源站]
 I --> K[存档原图经网站限额下载]
```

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
