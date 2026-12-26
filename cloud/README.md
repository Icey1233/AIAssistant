# 小助手登录与同步

手机和电脑从 `https://icey1233.github.io/AIAssistant/projects/` 打开助手，使用同一个密码登录，每次登录有效 7 天。网页从密码分别派生登录凭据和数据加密密钥。北京函数为登录会话签发短期 OSS 凭证，只能列举、读取和写入私有桶 `super-auto` 的 `aiassistant/v2/` 目录。服务端登录记录单独存放在 `aiassistant/auth-v2/`。旧版加密资料保留在 `aiassistant/v1/`。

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

## Skill 私密正文

Skill 管理界面通过 `skill-storage` action 获取只允许访问 `aiassistant/v2/skills/` 的短时 STS 凭证，正文直接上传到该目录。公开 Skill 页面使用 `skill` action，函数先确认当前七天会话，再由服务端读取对象并返回最多 1 MiB 内容。更新 `cloud/index.js` 后需要重新部署 `aiassistant-sts` 函数，静态页面更新不会自动更新云函数。
