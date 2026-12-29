# 公开前端 · Vue 3 静态站点

[总览](README.md) · [Go 后端](ARCHIVE.md) · [周更](COLLECTION.md)

## 本地预览和打包

使用 Node 24.12+。已有私有 local/catalog.json 时执行以下命令。没有快照时先按采集文档准备数据。

```sh
npm ci
npm run build
npm start
```

浏览 http://127.0.0.1:18808/ 。本地 npm start 先运行 npm run publish:data，再以 Hono 提供本地预览和旧接口回归基准。生产查询无需常驻 Node。独立核对台 npm run review 不对外发布。

- [Gallery.vue](web/Gallery.vue) 仅在输入搜索文字时等待 120 ms。筛选按钮和翻页立即发起查询。
- [Worker](web/lookup.worker.ts) 在独立线程运行[查询规则](web/staticQuery.ts)。首页返回后 250 ms 尝试预取索引，失败后可重试。每片最多 4096 条，缓存最多 12 片。
- [导出器](src/exportStatic.ts) 从本地私有索引生成 local/public/data 和私有 local/allow.json。按来源选外链，同一成员同一文件只显示一次。普通相册为单独文件，带筛选的分享链接由 Worker 计算。
- 相册「分享」复制当前网址并在顶部提示。保存原图链接只导出公开链接，分类标签只影响浏览。可用 `node src/saveAlbum.ts 清单路径` 在个人电脑读取清单。

## 宝塔部署

PHP 项目选纯静态，站点根目录 /www/wwwroot/photo.abm48.com。只发布 gallery.html（改名 index.html）、dist/web.js、dist/web.css、dist/lookup.js、contact-qq.jpg。禁止公开整个仓库、dist、私有目录和采集配置。以下片段合入已有 HTTPS server，替换重复的 location。首次切换前按周更文档生成 current 和版本目录。Nginx 用户 www 需对存储父目录有穿越权限，仅对公开文件有读取权限。

```nginx
location = /data/home.json {
    alias /www/storage/photo.abm48.com/current/home.json;
    default_type application/json;
    add_header Cache-Control "no-cache";
}
location ~ "^/data/([a-f0-9]{16})/((?:index|[0-9]+|member/[FO]?[0-9]+)\.json)$" {
    alias /www/storage/photo.abm48.com/releases/$1/public/$2;
    default_type application/json;
    add_header Cache-Control "public, max-age=604800, immutable";
}
location /data/ { return 404; }
location ^~ /api/ {
    proxy_set_header X-Real-IP $remote_addr;
    proxy_pass http://127.0.0.1:18810;
    proxy_read_timeout 95s;
}
location / {
    try_files $uri $uri/ /index.html;
    add_header Cache-Control "no-cache";
}
```

确保现有通用静态文件匹配规则不抢先匹配 data 或长期缓存未带版本号的 JS。启用 JSON gzip，允许同源 Worker，图片允许 HTTPS 外链。验证 nginx -t 后再重载。核对 /member/1028、/about 直接刷新、搜索、翻页和保存链接，确认不存在的 JSON 返回 404，私有原图无法直接读取。旧前端与当前前端依赖的接口不同，回滚时一并恢复入口文件和代理。
