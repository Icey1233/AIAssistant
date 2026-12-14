# 猫死机的游戏专区

## 发布一款游戏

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
