# SFS 汉化模组下载中心 - 部署指南

本文档指导你部署主站到 Cloudflare Pages，并初始化 D1 数据库以启用评分 / 下载记录 / 收藏统计 / 评论区 / 交流区功能。

## Windows 本地预览

安装 Node.js 24 和 Wrangler 4 后，在项目根目录运行 ` .\tools\dev-local.cmd`，访问 http://127.0.0.1:8788/#forum 。脚本初始化本地 D1，并启动 Pages Functions 和 KV；数据保存在 `.wrangler/forum-preview`。论坛首次访问自动建表并添加 `0007_forum_browsing.sql` 中的索引。外部图片、网盘和 Waline 评论服务仍依赖网络。

运行 `node --test tests/*.test.mjs tests/*.cjs` 检查接口、下载和蓝图。论坛测试使用 Node 内置 SQLite，建议 Node.js 24。

## 前置条件

- 已注册 [Cloudflare](https://dash.cloudflare.com) 账号
- 本地已安装 Node.js 18+（推荐 20+）
- 主站已部署在 Cloudflare Pages（项目名 `sfszhmod`）

## 第 1 步：登录 Cloudflare

在项目根目录打开终端：

```bash
npx wrangler login
```

浏览器会自动打开授权页面，点击"允许"即可。验证登录：

```bash
npx wrangler whoami
```

## 第 2 步：创建 D1 数据库

```bash
npx wrangler d1 create sfs-db
```

输出类似：

```
✅ Successfully created DB 'sfs-db' in region APAC
Created your database using D1's new storage backend.
[[d1_databases]]
binding = "DB"
database_name = "sfs-db"
database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
```

**记下 `database_id`**，后面要填到主站配置文件里。

## 第 3 步：填入数据库 ID

把上一步得到的 `database_id` 填入 `/workspace/wrangler.toml` 的 `database_id` 字段（绑定名 `SFS_DB`）。

## 第 4 步：初始化数据库表结构

在项目根目录执行（该 schema 创建评分表 + 下载记录表）：

```bash
npx wrangler d1 execute sfs-db --remote --file=./migrations/0001_init.sql
```

看到 `Executed 2 statements` 之类的输出即成功。

## 第 5 步：重新部署主站

主站是 Cloudflare Pages 项目。两种方式任选：

### 方式 A：Git 集成（推荐）

```bash
git add -A
git commit -m "feat: 移除评论区，新增热力值/更新日期排序，黑白简约详情页"
git push
```

Pages 会自动构建部署。

### 方式 B：Wrangler 直传

```bash
cd /workspace
npx wrangler pages deploy . --project-name sfszhmod
```

## 第 6 步：验证

部署完成后访问以下地址确认：

| 功能 | 验证方式 |
|------|---------|
| 独立模组页 | 打开任意 `/mod/模组slug`，确认黑白简约页面正常、SEO meta 存在 |
| 评分 | 点击星星评分，确认平均分和人数更新 |
| 下载记录 | 点击下载，打开"下载记录"查看个人记录 |
| 收藏统计 | 收藏一个模组，确认计数 +1 |
| 排序 | 首页下拉选择"热力值"或"更新日期"，确认卡片顺序变化 |

## 常见问题

### 下载统计 / 收藏统计不显示

原因：统计加载时机在页面加载后固定 500ms 执行，若数据加载较慢导致卡片未渲染，计数就永远不显示。

已修复：统计加载已移到卡片渲染完成后执行（`renderFiles` 内调用），并加了防重复请求。重新部署主站后即可正常显示。

### 评分/下载记录报错

- 确认主站 `wrangler.toml` 的 `database_id` 已填写
- 确认 D1 表已初始化（第 4 步）
- 确认主站已重新部署（Pages 需要重新构建）

### 热力值排序不生效

- 确认 `data/data.json` 中对应模组已填写 `heat` 字段（支持 `12.5万`、`125000` 等格式）
- 确认首页下拉已选择"热力值"


## 评论区与交流区说明（2026-12 新增）

### 评论区（模组详情弹窗 + 独立详情页）
- 前端使用本地 `waline/` 资源，请求走 `/waline-proxy` 代理到 Waline Worker（`https://waline-on-worker.a2107478976.workers.dev`）。
- 代理层（`functions/waline-proxy/[[path]].js`）已加：同源校验、只放行评论读写接口、昵称/长度/链接/复读校验、按 IP 限流（15 秒 1 条、10 分钟 8 条、每天 60 条）、点赞限流。
- 前端已加：15 秒冷却、字数/链接/复读校验、提交中提示。
- Worker 侧（`waline-worker/`）也补了长度/链接/复读检查和同 IP 10 分钟频率限制，并修复根评论 `pid/rid` 字段导致新评论不显示的问题。**要让 Worker 侧改动生效，需要在 `waline-worker` 目录重新执行 `npx wrangler deploy`**；只部署主站时代理层防护也会立即生效。

### 交流区（新分栏「交流」）
- 接口：`functions/api/forum.js`（GET 拉取帖子/身份/公告；POST 执行发帖、置顶、删除、站主设置等）。
- 数据表：`migrations/0002_forum.sql`（`forum_posts` / `forum_roles` / `forum_invites` / `forum_config`）。接口首次访问会自动建表，也可以手动执行：
  ```bash
  npx wrangler d1 execute sfs-db --remote --file=./migrations/0002_forum.sql
  ```
- 权限：
  - 站主：首次在「交流 → 管理设置」设置昵称和口令（至少 6 位）后获得；可置顶/删除任意帖子、发公告、生成 24 小时有效的一次性管理员邀请码、移除管理员。
  - 管理员：在「管理设置 → 激活管理员邀请码」输入站主给的邀请码获得；可置顶（最多 3 条）和删除帖子，不能删除站主的帖子或修改站主设置。
  - 游客：可发帖（带昵称，15 秒冷却、10 分钟最多 6 条、重复内容拦截）并引用模组卡片；帖子里点击引用的模组卡片可直达模组详情。
- 回复：所有访客都可以回复帖子和某一条回复（显示「回复 @昵称」并附带原回复引用块、楼层号、楼主标识），回复同样受 15 秒冷却、10 分钟最多 6 条、重复内容拦截；站主可删任意回复，管理员只能删非站主回复，删帖会连带清掉该帖回复。数据表 `forum_replies`（`migrations/0003_forum_replies.sql`，接口首次访问会自动建表）。
- 论坛化展示：帖子与回复显示楼层号（#1、#2…），帖子支持「最新发布 / 最新回复」排序和主题/回复统计，回复显示引用内容并可点击「查看被回复」定位。
- 头像：点「交流」右上角「头像」按钮选图，前端自动裁切压缩成 128×128（WebP/JPEG，通常 2–8KB）后 `set_avatar` 存 D1；头像按浏览器身份（`sfs_uid` cookie）绑定，显示在该浏览器发的帖子和回复旁。数据表 `forum_profiles`（`migrations/0004_forum_profiles.sql`，接口首次访问自动建表）；仅接受 `data:image/(png|jpeg|webp);base64,...` 且限制 40000 字符。
- 权限：管理员看不到也删不了站主的帖子、回复（前端隐藏按钮 + 服务端 403 双重校验），管理员说明文案已同步更新。
- 表情包：发帖框和回复框都有「表情」按钮，面板分「常用 / 表情 / 手势 / 动物 / 物品」5 类，点表情插入光标位置；纯表情内容（最多 24 字符）在帖子和回复中会自动放大显示成大贴图。表情就是普通 UTF-8 文本，无额外存储和上传风险。
- 账号系统：交流区右上角「登录 / 注册」可注册账号（用户名 3-20 位字母数字下划线或中文、密码至少 8 位）并登录。登录态用 `sfs_sid` HttpOnly cookie（30 天），账号身份为 `acct:<id>`，帖子、回复、头像、点赞、站主/管理员身份都跟着账号走，换浏览器登录也能看到；昵称可在「账号」面板修改，历史帖子和回复会同步改名。数据表 `forum_accounts` / `forum_sessions`（`migrations/0006_forum_accounts.sql`，接口首次访问自动建表）。
- 账号安全：密码 PBKDF2 10 万次加盐哈希，会话 token 只存哈希；注册每 IP 每小时 8 次、登录每 IP 10 分钟 15 次限流。
- 站主/管理员迁移：原有浏览器有站主或管理员身份时，直接在该浏览器注册账号会自动把身份和头像带到新账号并清掉旧浏览器身份；换设备则先登录账号，再到「站主设置」输入口令或兑换邀请码绑定管理身份。老游客帖子仍保留原身份显示。
- 点赞与分享：帖子和回复都可点赞（按浏览器身份切换，同一个人再点取消），帖子底部有分享按钮（复制带 `?post=ID#forum` 的链接，打开后自动定位并高亮该帖）。数据表 `forum_likes`（`migrations/0005_forum_likes.sql`，接口首次访问自动建表）；点赞接口每 IP 每分钟最多 30 次。
- 论坛列表每页 12 个主题，预览最近 3 条回复。支持搜索内容、昵称及引用模组标识，筛选我的帖子、我参与的和待回复。`?post=ID#forum` 可直达单帖，回复每页 20 条；`&reply=回复ID` 可定位引用的楼层。
