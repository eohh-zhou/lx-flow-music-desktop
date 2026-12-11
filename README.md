<p align="center"><a href="https://github.com/eohh-zhou/lx-flow-music-desktop"><img width="200" src="./doc/images/icon.png" alt="LX Flow Music logo"></a></p>

<h1 align="center">LX Flow Music</h1>

<p align="center">
  <a href="https://github.com/eohh-zhou/lx-flow-music-desktop/releases"><img src="https://img.shields.io/github/release/eohh-zhou/lx-flow-music-desktop" alt="Release version"></a>
  <a href="https://github.com/eohh-zhou/lx-flow-music-desktop/actions/workflows/release.yml"><img src="https://github.com/eohh-zhou/lx-flow-music-desktop/actions/workflows/release.yml/badge.svg" alt="Build status"></a>
</p>

<p align="center">基于 LX Music Desktop 的个人使用修改版，当前最新版本为 3.5.2。支持 LX个性化推荐、AI推荐、Bilibili 音乐、缓存策略与 WebDAV / Google Drive 云端同步，以及企鹅音乐与网易云音乐的账号推荐、播放记录同步和歌单联动。</p>

## v3.5.2 更新亮点

- **酷我源跨平台串歌防错兜底**：自动检测第三方自定义音源将酷我曲目误映射到 QQ 音乐域名导致的串歌返回，优先尝试 `flac24bit` 真通道或安全回退跨平台换源；同时修复换源算法中空歌手名导致的误匹配。
- **WebDAV 云端同步（坚果云免建项目直连）**：在「设置 → 数据同步」接入标准 WebDAV 同步，内置坚果云一键模板与配置引导，与手机版 `/LX_Music/playlists.json` 无缝互通；支持双向自动同步、首次/冲突安全选择、覆盖前本机自动备份与系统加密存储密码。

查看[完整更新公告](https://github.com/eohh-zhou/lx-flow-music-desktop/releases/tag/v3.5.2)、[缓存管理说明](doc/cache.md)及[Google Drive 同步说明](doc/cloud-sync.md)。

## 个人使用版说明

这是我基于 [LX Music Desktop](https://github.com/lyswhut/lx-music-desktop) 修改维护的个人使用版，并非原项目官方发行版。原项目的版权、许可和署名均保留在本仓库中；本项目同样遵循 Apache License 2.0。

原项目：<https://github.com/lyswhut/lx-music-desktop>

## 我增加和调整的功能

### 为你推荐

- LX推荐以「我的列表」歌单为基础，逐步结合近期完播、反复播放、实际收听时长和主动跳过记录，推荐歌单里没有的单曲。
- 可选择曲库范围、探索程度和参考歌单，支持不感兴趣反馈；每首参考歌曲在一次推荐的完整结果中最多带出两首，兼顾不同歌手和专辑。
- AI推荐可配置兼容模型接口，先规划多个搜索方向，再从真实曲库候选中筛选与排序；候选不足时适量补充检索，避免用不符合需求的歌曲凑数。可自行选择是否使用个人听歌偏好。
- 两种推荐均以单列歌曲列表展示本次全部合格结果，支持整行双击播放、多选批量操作、加入待播放列表、右键菜单、下载、加入歌单与不感兴趣撤销反馈。
- 收听统计保存在本机；LX推荐不调用模型 API，AI推荐仅在手动生成时调用，打开页面和切换平台读取缓存。

### 听歌档案与音乐报告

- 在「我的音乐 → 听歌档案」查看本月或本年的收听小时数、常听歌曲、常听歌手及收听节奏。
- 月报、年报自动归档，也能提前查看当前月份和年份的总结。
- 音乐报告提供 1080 × 1440 分享卡，可保存为 PNG 或复制图片，支持隐藏歌曲与歌手名称；详细趋势和完整排行榜在收听概览查看。
- 可暂停记录、调整收听偏好是否参与推荐、忽略单曲偏好或重置学习；统计与报告独立保留。
- 数据保存在本机，自动清理过期明细与报告，不额外缓存音频或报告图片。详见[听歌档案说明](doc/listening.md)。

### Bilibili 音乐

- 支持导入公开收藏夹、合集、系列与分 P 视频歌单，以及浏览热门和最新音乐合集。
- 内置 Bilibili 音频播放，并提供歌曲艺术家识别和歌词匹配。
- 企鹅音乐、网易云和 bili 音乐的平台推荐统一收纳在侧栏「音乐推荐」中。

### 企鹅音乐

- 左侧导航可直接进入企鹅音乐推荐，不必再翻到深层歌单页。
- 账号视图包含主页推荐、我的歌单、雷达推荐、推荐歌单、推荐新歌；「我的歌单」可浏览账号创建和收藏的歌单并在应用内播放。
- 独立企鹅音乐设置页：用登录窗口获取登录状态，不必手动粘贴 Cookie；登录信息只保存在本机。
- 「我的列表」右键「同步到企鹅音乐」，预览匹配结果后会复用已有同名歌单、补充缺少的歌曲；没有同名歌单时新建，不会删除已有歌曲或歌单。

### 网易云音乐

- 登录后可浏览账号创建和收藏的歌单。
- 支持每日推荐、私人 FM、推荐歌单、推荐新歌，以及播放记录自动同步（支持网易云直连与跨音源匹配）；当前播放歌曲会在列表和歌单封面显示节奏条，悬停可暂停或继续。
- 本地歌单可匹配后增量同步到网易云音乐，保留现有歌曲并按本地顺序排列。

### 界面与播放

- 设置采用覆盖整个应用内容区的页面布局，支持跨分类搜索、关键词匹配和结果定位高亮，可用方向键、Enter 与 Esc 操作。
- 左侧导航栏支持一键收起为可点击的图标栏，并记住上次状态；歌单和平台推荐可从弹出列表选择。
- 工具栏换肤按钮可立即切换当前皮肤，点哪个就用哪个；皮肤弹窗可单独调整左侧栏透明度、右侧栏透明度，以及左侧栏、右侧栏各自的毛玻璃强度。
- 提供多套纯色主题，以及雨天、黄昏海、极光、山湖、手绘原野、乡云等图片主题；壁纸会透过侧栏和列表，并保留可读的半透明底与较轻的毛玻璃。
- 搜索支持歌曲、歌单、歌手、专辑；可打开歌手详情查看歌曲和专辑。
- 播放栏提供六种进度条样式，默认接近网易云：圆形封面、居中控制按钮、全宽顶边进度条。
- 桌面歌词改为接近网易云的单行条：每次打开都在桌面顶部水平居中；悬停显示工具栏；贴到屏幕顶部时工具栏会移到歌词下方。
- 基本设置可选择字体和字号；窗口最小化、最大化、关闭按钮改为圆角矩形。
- Windows Setup 安装版可通过 GitHub Releases 在软件内检查、下载和安装后续更新。

### 运行与资源占用

- 在「设置 → 缓存与策略」查看资源、歌曲链接、原始歌词、换源匹配和推荐结果的占用，按分类或批量清理，并设置下次启动生效的资源缓存上限。详见[缓存管理说明](doc/cache.md)。
- 在「设置 → 数据同步」支持 **WebDAV 云端同步**（内置坚果云预设，与手机版 `/LX_Music/playlists.json` 互通，密码加密存储）和 **Google Drive 云端同步**（支持冲突选择和最近 20 个历史版本恢复，详见[连接说明](doc/cloud-sync.md)与[手机端通用协议](doc/cloud-sync-protocol.md)）。
- 歌单封面按需读取，侧栏收起或窗口隐藏时暂停后续封面加载。
- 推荐只读取歌曲身份与偏好所需的信息，继续完整排除「我的列表」里已有的歌曲。
- 在线歌单、排行榜、歌手资料及混响音效使用有上限的缓存，减少长时间浏览与切换音效带来的额外内存积累。
- 频谱在暂停、停止播放或窗口隐藏时停止绘制，恢复显示后随播放状态继续。

## 下载与更新

请从 [GitHub Releases](https://github.com/eohh-zhou/lx-flow-music-desktop/releases) 下载 Windows x64 版本。当前发布版本：[v3.5.2](https://github.com/eohh-zhou/lx-flow-music-desktop/releases/tag/v3.5.2)。

| 包类型 | 文件名示例 | 适用场景 |
| --- | --- | --- |
| Setup 安装版 | `LXFlowMusic-v3.5.2-x64-Setup.exe` | 推荐。安装后可在软件内完成后续更新。 |
| 绿色免安装版 | `LXFlowMusic-v3.5.2-win_x64-green.7z` | 解压后直接运行 `LXFlowMusic.exe`。不支持自动安装更新。 |

从绿色版迁移到支持自动更新的版本时，只需安装一次 Setup 安装版。

## 用户界面

以下为当前版本的实机截图。

**平台推荐 · 首页推荐**

<p><img width="100%" src="./doc/images/app.png" alt="平台首页推荐：猜你喜欢、今日私享、推荐歌单和新歌推荐，侧栏显示平台别名"></p>

**LX 推荐 · 完整单曲列表**

<p><img width="100%" src="./doc/images/lx-recommendation.png" alt="LX 推荐界面：单列歌曲、参考歌单、探索程度和歌曲推荐理由"></p>

**bili 音乐推荐 · 热门合集**

<p><img width="100%" src="./doc/images/bilibili-recommendation.png" alt="B站音乐推荐：热门合集、分类筛选和打开歌单入口"></p>

**听歌档案 · 收听概览**

以下听歌档案与分享图界面使用演示数据。

<p><img width="100%" src="./doc/images/listening-report.png" alt="听歌档案月度收听概览：收听小时数、连续收听天数、有效收听次数、听过的歌曲、完整听完和主动快跳"></p>

**音乐报告 · 分享图**

<p><img width="100%" src="./doc/images/music-share.png" alt="音乐报告分享卡预览，可保存 PNG、复制图片或隐藏歌曲与歌手名称"></p>

**全页设置 · 搜索与分类导航**

<p><img width="100%" src="./doc/images/settings-full-page.png" alt="覆盖应用内容区的设置页面，顶部设置搜索、左侧分类导航和返回按钮"></p>
