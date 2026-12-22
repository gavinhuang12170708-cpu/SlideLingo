# 映译 · SlideLingo

观看本地英文课程时，直接在幻灯片上看中文。默认保留英文，指针移到文字上时显示中文，也可切换中文覆盖、编号标注和原画，右侧保留中英对照。原视频保持不变。

Local English-to-Chinese slide translation for macOS. Apple Vision reads video frames and a local translation model renders Chinese overlays. No API key or cloud account needed.

## 启动

首版面向 Apple Silicon Mac，已在 macOS 26 和 Chrome 上验证。需要 Xcode Command Line Tools 和 [uv](https://docs.astral.sh/uv/)。可在终端安装缺少的依赖。

```bash
xcode-select --install
# 已使用 Homebrew 的用户可执行以下命令安装 uv
brew install uv
```

在项目根目录执行以下命令，或者双击 **start.command**。

```bash
./start.command
```

首次运行需联网下载 Python 3.12、锁定的依赖和约 151 MiB 的模型文件，并在本机编译 Swift 识别工具。模型逐个校验 SHA-256。浏览器会打开 http://127.0.0.1:8765 。保留终端窗口，按 Control-C 关闭服务。依赖和模型就绪后可离线运行。端口占用时用 `./start.command --port 8877`。

## 看一节课

1. 打开视频，或把 Finder 中的文件拖到页面。NAS 需先挂载到 Finder。优先使用 H.264 + AAC 的 MP4，其他编码取决于浏览器。暂不支持直接粘贴在线视频网址。
2. 默认悬停翻译模式只显示指针所在文字块的中文，移开恢复英文。中文覆盖模式中，将指针移到中文上可查看原文，按住 Shift 临时显示整页原画。想保留英文排版时切到双语标注，悬停看中文，点击编号定位右侧译文。
3. 点击右侧条目修订机器翻译，修订会用于此浏览器下相同的英文。收藏此页可保存时间点和译文，点收藏列表中的条目跳转。右上角下载按钮导出当前页或全部收藏的 Markdown。
4. 讲者字幕自动优先匹配同名中文 SRT，例如 `课程.zh.srt`、`课程.zh-CN.srt`、`课程.chs.srt`，再尝试 `课程.srt` 和 `课程.en.srt`。可在启动前把 SRT 放进项目的 `.local/subtitles/`，也可将视频与字幕一起拖入或多选。单独从浏览器选择视频时，浏览器无法读取未授权的同目录文件。用 `--video` 启动时，服务也会查找该视频旁边的同名字幕。
5. 手动更换时，拖入 UTF-8 SRT 或点 CC 导入。再次点 CC 切换显示，Shift + 点 CC 可更换文件。语音转录和配音不在当前版本内。

空格播放或暂停，左右键跳转五秒，F 全屏，R 重新取样。暂停时也可识别。

可指定一个本地视频和起始秒数，便于复习。默认不开启视频文件服务，只有此模式才会在回环地址提供选中的视频。

```bash
./start.command --video "/path/to/lecture.mp4" --at 25
```

## 本地数据

- 默认通过浏览器选取视频，按约 850 毫秒的间隔检测变化，只有需要识别的画面才会以 JPEG 发往本机回环地址。服务只监听 127.0.0.1。字幕库内的 SRT 和命令行视频的匹配字幕会通过本机端口提供给播放器，请只放入你要播放的字幕。程序不上传视频、音频和字幕到第三方，不含分析追踪。请在可信的个人电脑上使用，回环服务没有用户账户隔离。
- SQLite 在 `.local/cache.sqlite` 中保留最近最多 4000 条画面哈希及原文、译文、坐标，不存图片。停止服务后可删除此文件。修订与收藏由浏览器按来源保存，清除该站点数据会移除它们。不同端口的记录不互通。收藏按片名和时长匹配。
- 可在 `.local/glossary.json` 添加私有词表，格式同 `glossary.json`，英文键为整块识别文字的小写形式，重启生效。用户资料与模型目录不进入仓库。
- 自动识别适合静态、高对比度的英文幻灯片。讲者移动、动画、复杂背景、代码和小字可能导致误识别、漏译或遮挡。覆盖颜色来自周边采样，不能复原底图。翻译可能滞后或误译术语，可暂停、切原画、人工修订。

## 开发

`ocr.swift` 读取单张标准输入图片，返回归一化坐标。 `engine.py` 合并同栏文本、过滤部分代码、翻译并缓存。 `server.py` 仅提供明确列出的资源。 `web/` 使用原生 HTML、CSS 与 JavaScript，无前端构建步骤。

```bash
uv run --frozen python -m unittest discover -s tests -v
node --check web/app.js
```

提交修改前请测试暂停、跳转、全屏、窄屏和拖入新视频。请用有权公开的自制示例复现问题，避免提交个人视频、字幕、模型、缓存和账户资料。

## 授权与依赖

本项目源码采用 [MIT](LICENSE)。翻译模型单独下载，参见 [OPUS-MT en-zh 转换版](https://huggingface.co/ooeoeo/opus-mt-en-zh-ct2-float16) 和 [Helsinki-NLP 原模型](https://huggingface.co/Helsinki-NLP/opus-mt-en-zh)。模型、Apple Vision、CTranslate2、SentencePiece、OpenCC 及其他第三方组件各自适用其授权。源码包不包含模型权重和演讲资料。
