# 猫死机

首页把「游戏专区」「Skill 库」放在公开空间，把「工作助手」「生活手帐」放在私人空间。游戏与公开 Skill 可匿名浏览。工作、生活与管理游戏需要完整的站长登录。单独登录 Skill 库只可管理 Skill。直接打开工作或生活的页面链接也要先通过验证。

## 本机体验

在 Mac 双击 `本机预览.command`，或用 Node.js 20 以上版本执行 `node cloud/site-preview.cjs`。打开 [首页](http://127.0.0.1:48621/)，进入私人空间时点「使用演示账号体验」，也可进入[带示例的工作台](http://127.0.0.1:48621/projects/?demo=1)。工作和生活的数据保存在当前浏览器，示例工作台的项目和待办刷新后重置。游戏和 Skill 的演示发布保存在本机服务内存中，重启服务会清空。演示账号只供试用，请勿存放真实资料或输入正式密码。

原有的离线文件入口供本机使用，不接入网站身份验证。正式站点需使用 HTTPS，并先按 [云函数说明](cloud/README.md) 更新服务，再发布 Pages。Pages 只发布网站目录和首页资源，静态网页源码是公开的。请勿将私人资料、未发布的游戏、备份和工程索引提交到公开仓库。登录用于限制网页访问和云端读写，本机已有的缓存不会随退出登录而删除。

## 从网页直接上传游戏

1. 在游戏专区点「上传游戏」。若尚未登录，登录后自动回到上传窗口。
2. 选一个不超过 128 MiB 的游戏文件。网页试玩用资源内嵌的单个 HTML 或 HTM 文件。ZIP、APK、EXE、DMG、MSI、7z、RAR、tar.gz 作为下载提供，不会自动解压运行。可选不超过 2 MiB 的 JPG、PNG 或 WebP 封面。
3. 核对标题、版本、简介和封面。单文件网页可先在隔离窗口试玩。点击「公开发布」后访客可访问，中途暂停可留在当前窗口继续。
4. 站长可从作品卡片下架。下架后不再提供该作品的新下载，已下载副本和服务端历史文件仍保留。

## 通过仓库维护静态游戏

保留这条途径供需要多个文件、独立网址或视频画廊的作品使用。

1. 在仓库的 `games/` 下给作品建一个目录，例如 `games/mist-harbor/`。把截图和视频放进去。网页游戏把 `index.html` 和它依赖的 CSS、脚本、图片一起放进去，保留原有目录结构。
2. 打开 `games/catalog.json`，把作品资料填入数组。第一款发布后，专区会以你的作品替换示例。添加更多作品时，用英文逗号分隔每个作品对象。专区按上传时间从新到旧显示。
3. 把素材和目录提交到 `main`，GitHub Pages 会自动更新。可在 Actions 里查看发布进度。

```json
[
  {
    "name": "雾港小记",
    "description": "沿着海岸铁道寻找信号源。",
    "uploadedAt": "2026-12-14",
    "web": "./mist-harbor/index.html",
    "downloads": [
      {
        "label": "下载 Windows 版",
        "url": "https://github.com/Icey1233/AIAssistant/releases/download/mist-harbor-v1/mist-harbor-windows.zip"
      }
    ],
    "media": [
      {
        "type": "image",
        "src": "./mist-harbor/screenshot.jpg",
        "caption": "游戏截图"
      },
      {
        "type": "video",
        "src": "./mist-harbor/trailer.mp4",
        "poster": "./mist-harbor/screenshot.jpg",
        "caption": "预告片"
      }
    ]
  }
]
```

- 把模板里的文件名、版本标签和链接换成你的实际文件。`./` 从 `games/` 算起，也可以填公开的 HTTPS 直链。
- 只有网页版本时可省略 `downloads`。只有安装版时可省略 `web`。多种安装包可以各放一个下载项。
- 截图和视频按 `media` 的顺序显示。视频建议使用 H.264 编码的 MP4。`poster` 是播放前显示的封面，可省略。
- `uploadedAt` 可写日期 `2026-12-14`，也可写具体时间，例如 `2026-12-14T20:30:00+08:00`。带具体时间时，专区按北京时间显示。
- 用 GitHub 网页上传到仓库时，每个文件上限是 25 MiB。安装包可以作为 GitHub Release 附件上传，再把附件的下载地址填入 `downloads`。 [上传文件](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository) · [发布安装包](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)

## 工作助手的本机工程与资料

在 Mac 上双击仓库根目录的 `本机工程.command`（需要 Python 3.9+ 和 Git）。脚本默认只读扫描 `~/Projects/WorkProject`，在访达中定位 `~/Library/Application Support/AIAssistant/本机工程索引.json`。也可以在终端传入一个或多个工程目录。

```sh
./本机工程.command --no-reveal ~/Projects/Example
```

1. 打开 `projects/index.html` 的工作空间，进入「工程与资料」，选中生成的 JSON。浏览器只能读取快照。更新时重新运行命令，再回到页面。支持文件授权的浏览器会尝试重读，其他浏览器需重新选择文件。
2. 展开目录可标记用途，或在「全部分支」中将工程、分支和用途关联到项目。不同渠道可以分别关联。「需核对」展示部分工作区风险。它不判断目录能否删除。脚本不 fetch，不切分支，只比较当前分支和本机缓存的上游，忽略子模块内部状态及被 Git 忽略的文件。
3. 在今日工作台或待办、反馈详情点「接着做」。写本机交接，选择资料路径、历史交接或已有技术经验。预览可编辑，点复制才写入剪贴板。整理为技术经验会打开原有知识库编辑器，确认保存后这部分文字按站点设置备份和同步。全局搜索也可以按交接里的关键词找回原任务。

索引按文件类型及内容去重。读取工程根目录、浅层目录、常见文档目录和说明文件的 Markdown 标题，以及 `todo.md`、`lessons.md` 的二级标题与行号。表格、PDF、Office 文档、HTML 报告等只显示文件名和路径。跳过隐藏目录、软链接、Unity 资源和缓存、深度超过八层的子目录等。索引不包含文件正文，仍含私有路径与提交摘要，请勿提交、发布或分享。

索引、分支关联、目录标记、任务交接和附加的路径仅存在当前浏览器的本地存储中，不进入项目备份。清理网站数据会丢失本机标记。「断开索引」只清除已导入的索引和文件句柄，保留手动标记和交接。

可选地在索引旁放置私有文件 `分支用途.json`，按绝对工作目录和分支标注用途。用 `local:` 标记本地分支，用 `remote:` 标记远端缓存。只有项目名与一个别名完全匹配时才提示候选，手动关联优先。

```json
{
  "/path/to/Example": {
    "local:main": {"alias": "示例项目", "purpose": "开发版本"},
    "remote:origin/release": {"alias": "示例项目（渠道版）", "purpose": "待核对渠道包"}
  }
}
```

运行 `python3 -B -m unittest discover -s tests` 可用临时 Git 仓库验证索引生成逻辑。

## Skill 目录

从工作、生活侧栏打开 [Skill 库](https://icey1233.github.io/AIAssistant/skills/)，点「上传 Skill」，也可以[直接打开上传窗口](https://icey1233.github.io/AIAssistant/skills/?upload=1)。登录后选择文件或拖入窗口，核对名称、简介、分类、版本和权限，点「保存为私密」或「公开发布」。详情页点「复制链接」即可分享。若只想在浏览器里查看或修改本机文件，在登录窗口点「仅在本机预览文件」，关闭前下载草稿。

- 单文件可粘贴正文或选择 UTF-8 Markdown，最大 1 MiB。页面会识别文件头中单行的 name、description 和 version。
- 完整包可选择文件夹或 ZIP。将非空的 `SKILL.md` 放在根目录，连同 `scripts/`、`references/`、`assets/` 等一起导入。ZIP 允许直接包含这些文件，或在外面包一层目录。ZIP 最大 5 MiB，解压后最多 256 个文件、合计 3 MiB，入口文件最多 1 MiB。使用 UTF-8 文件名，避免加密、符号链接或仅大小写不同的文件。不保留空目录、`.DS_Store` 和 `__MACOSX`。
- 在文件树中选择文档、脚本或图片。点「编辑」可修改 UTF-8 文本，脚本只展示源码。Markdown 可跳转到包内相对路径、显示本地常用图片。其他二进制附件随包下载。导出的 ZIP 含一层包名文件夹，保留文件结构和未改动文件的字节。需要保留脚本的 Unix 可执行标志时请选 ZIP，浏览器选择文件夹时无法读取这个标志。
- 全部附件与当前 Skill 共用权限。发布前请核对包中没有密钥、个人资料或无关文件。通过「编辑更新」选择新包可整体替换，链接不变。只改版本或权限会保留已有文件。新版网页连接旧云函数时仍能发布单文件，完整包可以预览、编辑和下载到本机。升级北京云函数并刷新页面后再导入发布。
- 默认私密。管理分类可改分类默认权限，单个 Skill 可跟随分类或单独设为公开、私密。私密分类中的显式公开条目不展示分类名称。共享密码也是工具密码，请勿提供给访客。
- 有正文时，「停止维护」仍可预览和下载。「未上传」可以只建条目。更新时从详情页点「编辑更新」，地址保持不变。
- 公开示例在 `skills/seed.json`，仅供初始化和旧云函数升级前只读展示。私密内容请勿放进仓库。已经公开过的历史副本无法撤回。云端发布及权限检查见 [部署说明](cloud/README.md#skill-发布)。
- 运行 `node cloud/skills-preview.cjs`，打开 [本地演示](http://127.0.0.1:8766/skills/)，按页面提示使用演示密码。演示只使用内存数据，重启后清空。运行 `node --test cloud/*.test.cjs` 验证服务端和共享登录。

## 导航与权限回归

本机装有 Chrome 时，可在项目外临时安装 Playwright。下面的测试会启动独立的本机预览，使用临时浏览器配置和演示资料，退出时关闭测试服务。HTTPS 子路径和登录接口通过本机模拟验证，不会写入线上数据。

```sh
test_dir="$(mktemp -d)"
npm install --prefix "$test_dir" --no-fund --no-audit playwright@1.66.1
NODE_PATH="$test_dir/node_modules" node tests/site-smoke.cjs
node --test cloud/*.test.cjs
python3 -B -m unittest discover -s tests
```
