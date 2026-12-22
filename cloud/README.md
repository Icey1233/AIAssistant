# 北京 OSS 临时凭证签发

手机和电脑从 `https://icey1233.github.io` 打开助手。网页以配对密钥换取一小时的临时凭证，只能列举、读取和写入私有桶 `super-auto` 的 `aiassistant/` 目录。同步数据由网页另用口令加密。

## RAM

在阿里云 RAM 控制台依次创建以下角色。选择自定义信任策略，粘贴对应信任 JSON。把两个文件里的 `<ACCOUNT_ID>` 替换为当前阿里云账号 UID。再为每个角色创建并绑定对应的自定义权限策略。

| 角色 | 信任策略 | 权限策略 |
| --- | --- | --- |
| AiAssistantIssuer | issuer-trust.json | issuer-policy.json |
| AiAssistantStorage | storage-trust.json | storage-policy.json |

## 部署

1. 在本目录运行 `python3 package_fc.py`。需要 npm。首次运行会生成随机配对密钥，后续打包复用。部署包和密钥默认放在 Mac 的 `~/Library/Application Support/AIAssistant/`。部署包仅包含密钥的 SHA-256 摘要。
2. 在函数计算北京地域创建事件函数 `aiassistant-sts`。选择 Node.js 内置运行时、入口 `index.handler`、函数角色 `AiAssistantIssuer`、最低实例 0、超时 15 秒，允许访问公网 STS。上传 `aiassistant-sts.zip`。
3. 创建 HTTP 触发器，使用 HTTPS 地址，允许 POST 和 OPTIONS，选择匿名调用，由函数校验来源和配对密钥。FC 默认网关会添加跨域响应头，函数内重复设置会导致浏览器拒绝响应。请求与响应包含敏感凭证，请保持请求和响应正文日志关闭。
4. 设定 Bucket 跨域规则。来源为 `https://icey1233.github.io`，允许 GET、PUT、HEAD，允许请求头 `authorization`、`content-type`、`x-oss-*`，暴露响应头 `ETag` 和 `x-oss-request-id`。
5. 在手机和电脑的网页中分别填写触发器 HTTPS 地址和 `配对密钥.txt` 中的内容，使用相同同步口令。密钥仅在个人设备间传递，口令单独保管。

## 更换配对密钥

将原密钥文件移到安全位置，重新打包并部署，随后在各设备上输入新密钥。旧凭证最多仍有效一小时。需要立即停止签发时，在控制台停用 HTTP 触发器。
