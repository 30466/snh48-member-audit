# SNH48 成员资料核对

抓取 [SNH48 GROUP 官网成员名册](https://www.snh48.com/member_list.html)，和上次快照或本地成员表进行只读比对。报告是单个离线 HTML 文件，可按姓名、SID、团体和字段筛选，也可导出 JSON。

工具独立运行，无需网站、账号系统或审核服务。名册核对不会写回源数据库、提交审核、创建成员或判定退团。独立照片库的导入和切换是另外的手动操作。仓库不附真实名册和数据库。

## 本机独立图库

- [新建独立照片库、导入与历史保留](PHOTO_DATABASE.md)。资料快照、抓取结果、网址变动和文件分别保存。不会修改 CP 数据库。
- 初始化后双击「更新图片库.command」采集并复查，双击「浏览图片库.command」启动本机图片站。只在本机预览，未上线。图片不随 Git 分发。
- 只使用名册差异核对或建立一次性离线相册时，无需配置照片数据库和 Web 服务。

## 在 Mac 上使用

安装 Python 3.10 或以上版本，双击 **核对成员.command**。也可以在项目目录执行 `bash 核对成员.command`。

| 选项 | 行为 |
| --- | --- |
| 1　官网对比上一次快照 | 先找出本地最后修改的官网快照，再采集一次。首次运行只保存基线 |
| 2　官网对比本地 MySQL | 采集后输入本机库名、只读用户名和 socket，由 MySQL 提示输入密码 |
| 3　只采集 | 保存经过字段筛选的官网快照 |
| 4　离线示例 | 用虚构成员体验编号冲突、字段变化和筛选，无需数据库或联网 |

文件按时间放在 `~/Documents/成员资料核对/`。打开报告不需要联网，点击成员姓名会跳到该 SID 当前的官网详情。历史 SID 可能已变更归属。报告首页按记录计数，下面按差异项列出，同一个人可以出现多行。

## 命令行

只使用 Python 标准库。MySQL 比对另需本机 `mysql` 客户端和只读账号。以下命令在项目根目录运行，已有结果不会被覆盖。

```bash
python3 -m member_audit compare --demo -o reports/demo.html

# 当天只取一次，后续使用已保存快照
python3 -m member_audit fetch -o reports/today.json
python3 -m member_audit compare --database sample_archive --user sample_reader \
  --socket /tmp/mysql.sock --snapshot reports/today.json -o reports/local.html

# 另一天重新采集，对照旧版
python3 -m member_audit fetch -o reports/later.json
python3 -m member_audit compare --previous reports/today.json \
  --snapshot reports/later.json -o reports/changes.html
```

- 省略 `--snapshot` 会向官网请求一次名册。`--json` 将报告改为结构化数据，请用新的输出文件名。
- 指定 `--baseline local.json` 可以用本地 JSON 数组替代 MySQL，每条记录使用 [COLUMNS](member_audit/sources.py) 的英文键，缺值保留键并填空字符串。此方式和历史快照模式均无需 MySQL。
- MySQL 模式使用本机 Unix socket、只读事务和固定字段查询，要求存在 `member_details_zh` 表。若列名不同，先核对 [字段映射](member_audit/sources.py)。请为程序提供仅具备读取所需字段权限的账号。
- 默认由 mysql 客户端交互式询问密码。自动化时可指定 `--defaults-file` 指向仓库外、权限为 600 的可信 MySQL 客户端配置。切勿把密码写在命令行、脚本或仓库里。
- 快照和差异报告含成员信息，建议仅在本地保存。报告也可能包含本地独有的资料。公开仓库只跟踪源代码、使用说明和合成测试。

## 怎样看待差异

1. 同一官网 SID 仅对应一条本地记录且姓名一致，才逐字段比较。官网 SID、本地唯一 ID 是两套编号。对比两份官网快照时，旧快照用 SID 作为基线 ID。
2. 同号异名、本地 SID 重复均归到编号冲突，不继续做该行的资料比较。新 SID 仅提示同名候选。官网同名多号可能来自兼任、移籍或重名，不能据此合并。
3. 本地标为 YES 但本次找不到 SID 的条目单列。缺页、历史身份变化和未填 SID 都可能导致未匹配。状态码按原值对照。
4. 字段比较忽略空白、大小写及 HTML 换行，统一部分队伍前缀、身高单位和生日月日格式。另提示官网经历首行明确写有加入日期、却与入团字段不同的情况。经验性规则只作参考，官网空值不应覆盖本地补充。
5. 名册通过[官网页面脚本](https://www.snh48.com/js/ot_nav_map.js)所用的[公开文件](https://h5.48.cn/resource/json/allmembers_0.jsonp)读取。仅解析 JSON，不执行回调。核对文件更新时间和获取时间，缓存内容可能滞后。来源为 SNH48.com，请尊重官网使用约定，优先复用本地快照。

## 验证

```bash
python3 -m unittest discover -s tests -v
```

测试只用合成记录，无需联网、真实数据库或凭据。若官网结构变化、总数不符、出现重复官网 SID 或本地唯一 ID，程序停止，保留已有报告。请核对来源后再调整读取规则。

## 官网照片和离线相册

在「核对成员.command」选 5，或在终端执行以下命令。输出目录必须是新目录，建议放在仓库外。全册可能占用数百 MB，先用指定 SID 小范围核对。

```bash
python3 -m member_audit.photos --sid 10341 -o "$HOME/Documents/成员资料核对/单人照片-$(date +%s)"
python3 -m member_audit.photos -o "$HOME/Documents/成员资料核对/官网照片-$(date +%s)"
```

可加 `--snapshot 名册快照.json` 沿用之前的名册。快照只确定人员范围，图片取自执行当天。五个团的[官网成员详情脚本](https://www.snh48.com/js/member_details.js)按 SID 加载一个头像和四张队服照。SNH、BEJ、GNZ、CKG、CGT 分别使用各团域名。[IDOLS FT](https://idft.snh48.com/js/member-detail.js) 使用独立域名和单数 image 路径，SHY 只核对集团站。每站串行，有请求间隔，遇到拒绝或限流停止该站。只请求页面使用的图片位，不枚举其他编号。

- 双击输出目录的「相册.html」离线查看。可搜姓名、SID、团体及缺图状态，点击看原图。
- `photos.json` 记录来源、编号、位置、采集时间和内容 SHA-256。图片按内容保存到同目录 `images/`。再次采集使用新目录，避免固定地址换图覆盖旧图。
- `portrait` 是官网头像，`uniform` 是官网队服照，对应旧库全身照。它们都表示官网当时展示的内容。采集日、文件更新时间、文件名不能证明拍摄年月。
- 404、网络失败、默认图和非图片响应单独标记。相同文件出现在不同 SID 下标为 shared，保留供核对。缺图不能推断退团。采集命令不写数据库，不发布照片，不向 CP 发送请求。
- [48fans 旧图集](https://github.com/48fans/profile-images/tree/master/SNH48)只按名字收录部分早期成员。历史图需要独立核实人物、日期和使用许可，工具不自动合并。

## 独立照片库

[查看建库、导入、对比和回退说明](PHOTO_DATABASE.md)。简介与排名继续由原系统维护。MySQL 的 `snh48_photos` 单独管理照片和一份只作比对的原始资料快照。`local/` 中的备份、照片和离线对照页不进 Git。

## Vue 和 Hono 图片站

网站运行环境为 Node.js 24.12+。启动前先按 [照片库说明](PHOTO_DATABASE.md) 初始化独立库并生成 local/catalog.json。网站只读取本机索引，采集、归档和 Flyway 维护命令仍使用 Python。不要把 local 目录映射为静态网站。

```bash
npm ci
npm run build
npm test
npm start
```

本机打开 http://127.0.0.1:18808/ 。可按姓名、缩写、拼音、ID 和 11 种成员资料筛选。每名成员保留一个头像，早期版本标为历次头像，未经核实不标公式照发布年月。首次取图失败且从未有文件的地址不会出现在失效存档中。

## 每周更新

双击「每周独立采集.command」运行官网与合作方两条独立采集任务，不自动合并或发布。原「更新图片库.command」是旧的发布流程。

服务器可在宝塔「计划任务 → Shell 脚本」选择**每周一 02:00**，确认服务器使用北京时间。使用已准备好 MySQL、Flyway、Python 3.10+、本机配置目录和独立照片库的同一运行用户。示例目录、用户名和 socket 按实际环境修改。启动脚本要能在计划任务的 PATH 中找到 flyway 和 mysql。

```bash
cd /opt/snh48-member-audit
export PHOTO_MYSQL_SOCKET=/tmp/mysql.sock
/bin/bash 每周独立采集.command
```

也可二选一用 systemd。先编辑 weekly.service，核对 User、WorkingDirectory、ExecStart、PATH 和 MySQL socket，再由管理员安装。定时器明确使用 Asia/Shanghai，关机错过后会补跑一次，Linux 有 flock 时脚本会阻止重叠执行。不要同时启用宝塔计划任务和 systemd。

```bash
install -m 644 weekly.service /etc/systemd/system/snh48-photos.service
install -m 644 weekly.timer /etc/systemd/system/snh48-photos.timer
systemctl daemon-reload
systemctl enable --now snh48-photos.timer
systemctl list-timers snh48-photos.timer
```

## 只采集，暂不合并

三个入口分开运行。数据和清单仅保存在本机 local/ 及独立图片库中。此阶段不要调用原来的“更新图片库”发布流程。

| 入口 | 范围 | 本地结果 |
| --- | --- | --- |
| 采集合作者原库.command | 远程整库备份、独立恢复、工作副本升级、成员图片归档 | 私有备份目录和 local/source-exports/ |
| 采集原库成员与图片.command | 只读 cp_local 成员表，保留每个图片位置和时间 | local/source-exports/UTC时间/ |
| 采集官网.command | 当前官网名单、头像和队服原图 | local/official-runs/UTC时间/ |
| 采集粉丝站.command | 粉丝站版本、历史身份、图片和状态 | local/fans/、local/images/ 和 fan_* 表 |

原库默认采用本机副本。需要指定另一份获准读取的成员库时，单独配置权限 600 的 MySQL 客户端配置文件，账号只需成员表 SELECT。使用 python3 -m member_audit.source_export --database 库名 --config 配置路径 --images 。省略 --images 只保存成员资料和图片地址。每次创建新的快照，不覆盖旧记录。采集时间统一保存 UTC，不能用来推断照片发布日期。

粉丝站首次采集时间较长。再次双击会刷新公开索引并跳过已有的成功记录。可在终端指定 --resume 沿用最近索引，--limit 100 限定本次请求数量，--index-only 仅保存索引。--retry 用于手工复查失效地址。遇到 403、429、503 停止，不绕过访问限制。原图仅作本地归档，暂不发布到图库或 CP。每周任务如仅需采集官网，指定采集官网.command，勿与原发布任务重复运行。

### 原库与 CP 的关系

原库是合作方原版 CP 后端使用的业务数据库。这里的「采集原库成员与图片」只读取本机 cp_local 中的 member_details_zh，按 UTC 保存成员快照、链接和可下载的图片。不会连接远端刷新 cp_local，不会复制用户或评论。启动时的 validate 仅校验独立图片库的 Flyway 历史。

### 合作者整库采集

双击「采集合作者原库.command」。该脚本在本项目运行，仅读取相邻 CP-H5/db/migration 的 SQL 和 ~/.config/cp-atlas/private-migrations 的私有 V1.1。可以通过 --migrations 指向单独准备的迁移文件夹。不会启动 CP 服务，不修改 CP 的代码、当前库或合作者的库。

1. 在 ~/.config/snh48-member-audit/source.database 填一行数据库名。在同目录 source.cnf 的 [client] 节配置 host、port、user，文件权限 600。手动双击时由 mysqldump 提示输入密码，不回显。远程连接强制 TLS。源账号需具备导出权限，包含例程、事件和触发器。备份主机和线上站点目录隔离。
2. 每次将完整 SQL、SHA-256、UTC 时间、恢复行数和工作库版本写入 ~/.local/share/snh48-member-audit/partner/ 下新的私有目录。该目录含敏感账号数据，禁止公开。MySQL 8 本机默认使用 socket 和本地 root，或提供仅本机可读的 restore-admin.cnf 来创建隔离库和专用临时账号。每次创建 auditraw 和 auditwork 两个带时间的新库，操作结束锁定本次账号以保留视图定义者。不会自动清理旧库，注意剩余空间。
3. 仅接受已核对的原版 14 表结构。结构变化或出现特殊定义者对象时暂停并保留备份。原始副本保持原样，工作副本在 V0 基线上用 Flyway 升级和校验。成员及图片来自原始副本。图片采集失败记录在 observations.jsonl，任务完成不代表每个图片地址都可用。
4. 离线演练可用 python3 -m member_audit.partner --from-dump /绝对路径/snapshot.sql --upgrade 。只使用自己信任的原始备份。省略 --upgrade 仅恢复原始副本和导出成员。添加 --images 可另行下载照片。

无人值守前请为原库专门准备只读导出账号，将凭据保存在权限 600 的 source.cnf，并在同目录建立空文件 unattended。未配置时后台拒绝发起远端连接。每周一 02:00 的服务模板依次运行官网、合作者任务，独立报告退出状态。粉丝站保留单独入口，不会在这里重复启动。模板本身不会启用定时器。

### 图片增量规则

官网每次重新拉取名单。按各自来源、原 URL 查找历史清单，验证本地文件格式和 SHA-256。对提供 ETag 或 Last-Modified 的资源发条件请求。304 复用已校验的本地文件，200 下载并保存当前版本，旧批次不覆盖。首次出现、本地丢失、文件损坏或无验证头时正常下载。官网传 --full 可强制全量。原库图片使用同一策略，但旧图床专用重定向仍按原流程获取。增量减少图片传输，不省略对服务器的变更检查。
