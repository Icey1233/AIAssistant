# 小助手登录与同步

手机和电脑从 `https://icey1233.github.io/AIAssistant/projects/` 打开助手，使用同一个密码登录，每次登录有效 7 天。网页从密码分别派生登录凭据和数据加密密钥。北京函数为登录会话签发短期 OSS 凭证，只能列举、读取和写入私有桶 `super-auto` 的对应数据目录，旧账户使用 `aiassistant/v2/`，迁移后使用 `aiassistant/v3/<salt>/`。服务端登录记录单独存放在 `aiassistant/auth-v2/`。旧版加密资料保留在 `aiassistant/v1/`。

## RAM

在阿里云 RAM 控制台依次创建以下角色。选择自定义信任策略，粘贴对应信任 JSON。把两个文件里的 `<ACCOUNT_ID>` 替换为当前阿里云账号 UID。再为每个角色创建并绑定对应的自定义权限策略。

| 角色 | 信任策略 | 权限策略 |
| --- | --- | --- |
| AiAssistantIssuer | issuer-trust.json | issuer-policy.json |
| AiAssistantStorage | storage-trust.json | storage-policy.json |

## 部署

1. 在本目录运行 `python3 package_fc.py` 和 `python3 package_fc.py --mail`。需要 npm。部署包默认放在 Mac 的 `~/Library/Application Support/AIAssistant/`。首次打包时自动生成仅用于初始化的本机文件 `initial-setup`。北京部署包只包含其 SHA-256 摘要。
2. 在函数计算北京地域创建事件函数 `aiassistant-sts`。选择 Node.js 内置运行时、入口 `index.handler`、函数角色 `AiAssistantIssuer`、最低实例 0、超时 15 秒，允许访问公网 STS。上传 `aiassistant-sts.zip`。
3. 在香港地域为邮箱函数上传 `aiassistant-mail.zip`。两个函数使用 HTTPS 触发器，允许 POST 和 OPTIONS，选择匿名调用，由函数校验来源和登录状态。香港函数向北京函数验证会话后才连接邮箱。FC 默认网关会添加跨域响应头，函数内重复设置会导致浏览器拒绝响应。请保持请求和响应正文日志关闭。
4. 设定 Bucket 跨域规则。来源为 `https://icey1233.github.io`，允许 GET、PUT、HEAD，允许请求头 `authorization`、`content-type`、`x-oss-*`，暴露响应头 `ETag` 和 `x-oss-request-id`。
5. 仅首次初始化时，管理员从本机向北京函数提交 `approve` 请求，`device` 为目标浏览器显示的设备标识，`setup` 取自本机初始化文件。24 小时内在该浏览器设置密码。设置完成后初始化入口自动关闭。其他设备直接使用同一密码登录。

## Skill 发布

网页可以先发布。旧服务仍支持单文件，网页发现目录缺少 `bundleVersion` 时只允许在本地预览、编辑和下载完整包。更新北京 `aiassistant-sts` 后刷新网页即可发布完整包。运行 `node --test migration.test.cjs skills.test.cjs` 可用模拟 OSS 测试权限和并发写入。运行 `python3 package_fc.py` 生成包含 `skills.js`、`skill-bundle.js`、公开示例 `seed.json` 和原登录依赖的 ZIP。沿用现有初始化文件、函数角色和触发器，无需改动香港邮件函数。部署后用页面发起匿名 `skills-list` 应得到 200、`bundleVersion: 1` 和公开目录，未登录的 `skills-save` 应得到 401。日常新增和更新直接通过 Skill 网页完成。

- `skills-list` 按当前权限返回分类和卡片。包条目只附带 `bundleInfo` 中的根目录名、文件数和原始总字节数。文件路径和内容不随目录返回。`skills-read` 按 ID 重新检查权限，单文件返回 `{content}`，完整包返回 `{bundle}`。访客不可枚举私密标题或分类，私密分类中的显式公开条目隐藏分类归属。不存在、正文缺失和无权读取均返回 404。
- `skills-save` 仅接受匹配当前登录版本的有效会话。每次提交带上刚读到的 `revision`，冲突返回 409。单文件沿用 `kind: "skill"` 和 `item.content`，UTF-8 正文最多 1 MiB。完整包用 `kind: "bundle"` 和 `item.bundle`，与 `content` 互斥。两者都省略时保留原文件，停止维护的已有版本可以继续下载。将完整包改回单文件须明确提交 `item.replaceBundle: true`。
- `bundle` 包含根目录名 `name` 和 `files` 数组。每个文件包含相对路径 `path`、标准 Base64 编码的 `data` 和可选布尔值 `executable`。一个包最多 256 个普通文件，解码后共计最多 3 MiB。根目录必须含非空 UTF-8 文本 `SKILL.md`，最多 1 MiB。包名最多 100 个字符，相对路径最多 240 个字符、16 层。路径使用 NFC 和正斜线，拒绝绝对路径、回退、重名及文件与目录冲突。云函数只校验和存储文件，不执行脚本或解压 ZIP。
- 一个完整包保存为单个私有对象，发布时目录与所有文件一同切换。公开会让访客获得包中全部文件，请先核对附件。请求体预留 Base64 和路径开销，保存接口接受最多 4.5 MiB JSON，触发器再封装 Base64 后最多 6 MiB。其他接口沿用原请求长度上限。
- 在 Skill 页单独登录时，`start`、`login`、`verify` 带 `scope: "skills"`。这类会话可读写 Skill，无法申请工具存储凭证、访问邮箱、设置首次密码或发起账号迁移。工具已有登录可直接读写 Skill。共享密码仍是工具本身的密码，切勿作为分享口令提供给访客。
- 数据位于服务端私有前缀 `aiassistant/auth-v2/skills/`，浏览器无该前缀的 OSS 凭证。每次保存先写新正文，再以禁止覆盖方式创建下一版目录。并发保存仅一份目录生效，旧版本和未引用的正文仍留在私有存储，读取接口只使用最新目录。不要给此目录设置会删除在用对象的生命周期规则。
- 与首个账户初始化相同，存储桶需要从未开启过版本控制。阿里云 [PutObject 说明](https://help.aliyun.com/zh/oss/developer-reference/putobject/) 指出启用或暂停版本控制都会使禁止覆盖请求头失效。服务检测到版本响应头会中止发布。
- 首次保存前使用仓库已公开的示例。首次保存后以 OSS 目录为准。不要向 `seed.json` 或 Pages 仓库添加私有资料。已分享的静态示例、旧版公开文件、Git 历史和访客保存的副本无法通过改权限收回。

## 游戏上传与下架

在仓库根目录运行 `node cloud/site-preview.cjs`，从 [本地首页](http://127.0.0.1:48621/) 进入游戏专区。选择「使用演示账号体验」，用测试文件演练上传、发布和下架。站点、Skill 和游戏接口都指向同一个本机测试进程。重启进程会清空演示账号会话和已上传的作品，浏览器本地存储的项目和记录仍可保留。请不要在演示站点输入真实密码、上传私有工程或备份。

线上版本需要同时更新北京 `aiassistant-sts` 函数和静态网页。先在 `cloud/` 下运行 `node --test *.test.cjs`、`python3 package_fc.py`，使用包含 `games.js` 的新 ZIP 更新北京函数。确认不带会话的 `games-list` 返回 200、未登录的 `games-start` 返回 401，再更新网页。在独立浏览器中检查公开列表、试玩、下载以及下架后的访问。沿用现有账户、存储桶和角色。无需改动邮件函数或向访客签发 OSS 凭证。

- 只有完整工具会话可写入游戏。登录后先调用 `games-start` 获取上传编号，24 小时内可用 `games-part` 逐块上传并调用 `games-publish` 发布。重传相同分块会成功，内容不同会返回 409。Skill 专属会话没有这些权限。
- 游戏支持单文件 HTML、ZIP、APK、EXE、DMG、MSI、7Z、RAR 和 TAR.GZ，最大 128 MiB。可选 PNG、JPEG 或 WebP 封面最大 2 MiB。每块原始文件最多 2 MiB，用 Base64 包装成 JSON 交给函数转送。浏览器需等全部分块到齐才能启动或下载游戏。函数只检查文件名、类型、分块长度和封面文件头，不检测恶意软件，也不解压或运行游戏。请先自行确认安装包可信、HTML 为可离线运行的单文件，并检查发布内容是否包含私有资料。
- 在全部分块通过检查后，`games-publish` 才会创建新版公开目录。并发修改目录时，只有一个相同版本的请求能成功。遇到 409 或断网请先刷新目录，确认作品状态再操作。
- 访客可通过 `games-list` 获取目录，`games-file` 每次读取都检查当前公开状态。下架操作 `games-remove` 更新目录，随后的读取返回 404。已传到访客设备的内容无法收回。独立提交到 Git 的静态游戏按原方式维护。
- 数据保存在 `aiassistant/auth-v2/games/` 下。与 Skill 相同，存储桶须从未启用过版本控制。上传中断、过期或下架后，分块和历史目录仍在私有存储中并占用空间。清理前需排除所有在用文件及尚未过期的上传。发布大文件前请核对云函数与对象存储的流量预算。
