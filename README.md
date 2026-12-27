# 成员档案与图片核对

Vue 3、Hono、TypeScript，MySQL 8 用 Flyway 管理。采集、命令行、后台和前端都使用 Node.js 24.12+。本项目独立于 CP，所有真实数据留在本机。

## 已配置机器

在项目根目录运行 npm ci 和 npm run build。已有数据库不要重复初始化。

| 入口 | 命令 | 用途 |
| --- | --- | --- |
| 核对成员.command | npm run review | http://127.0.0.1:18809 三源核对，确认直接写本地 MySQL |
| 浏览图片库.command | npm start | http://127.0.0.1:18808 图库，仅访问本地索引 |
| 采集官网.command | node src/jobs.ts official | 增量下载，完整批次入库。--sid 10341 仅采样，--full 跳过条件复用 |
| 采集粉丝站.command | node src/jobs.ts fans | 刷新索引，跳过已下载。--resume 接上次，--limit 10 限量，--index-only 仅索引，--retry 复查失败链接 |
| 采集合作者原库.command | 见下方 | 备份并隔离升级，原库不写 |
| 采集原库成员与图片.command | node src/jobs.ts source --images | 从本机 cp_local 只读取得成员及图片 |
| 更新图片库.command | node src/jobs.ts update | 完整官网采集、历史地址复查、更新网站索引 |
| 名册差异 | node src/jobs.ts compare | 官网对比最新原库快照，追加旧快照 JSON 路径则与旧名册相比。输出 local/rosters |

每周独立采集.command 依次调用官网和合作者任务。weekly.timer 和 weekly.service 是每周一北京时间 02:00 的部署模板，未自动安装。宝塔计划任务也可使用 /bin/bash 加命令文件绝对路径。粉丝站单独运行，下载可能持续数小时，遇到限流暂停。运行前配置 Node、mysql、mysqldump、Flyway 的 PATH。锁文件位于 local，不能公开此目录。

核对页面要单独在本机运行，不能反代到公网。已确认的结果优先于计算规则，独立保留表示当前卡片作为主记录，别的记录仍可指向它。人工判断可重新选择并保留历史。点击导出可另存已确认记录。旧离线页面若有未导入的判断，请从旧浏览器导出 JSON，在批次更新之前用 node src/jobs.ts import 文件路径 导入。导入后重启核对服务。新页面导出的 JSON 用于查看，格式不同。

前端入口为 web.ts 和 src/web.ts，后端入口为 server.ts 和 src/api.ts。src/shared.ts 共享核对类型及归属计算。src/jobs.ts 调用各采集模块。变更后运行 npm run build 和 npm test。本机可额外运行 RUN_PHOTO_DB_TEST=1 npm test，在自动创建的随机测试库跑全套迁移和审核保存，需要本机 MySQL 管理权限。详细说明见 [数据库与备份](PHOTO_DATABASE.md)。

旧 Python 工具和离线示例保留在历史提交 a0d4d24。新版将交互核对和相册改为本机网站，不再生成旧版独立离线相册。旧 HTML 文件可继续查看。
