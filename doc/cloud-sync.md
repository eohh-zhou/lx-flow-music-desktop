# Google Drive 同步（桌面端）

在「设置 → 数据同步 → Google Drive 云端同步」连接账号。无需自建服务器；电脑和未来的手机端通过 Google Drive 的应用数据空间交换版本。

## 第一次连接

1. 在 [Google Cloud](https://console.cloud.google.com/) 创建项目并启用 **Google Drive API**。
2. 配置 Google Auth Platform 的 Branding、Audience 和 Data Access。个人测试时把自己的 Google 账号加入测试用户。应用只请求 `https://www.googleapis.com/auth/drive.appdata` 权限。
3. 创建 **Desktop app / 桌面应用** 类型的 OAuth 客户端，下载 JSON 配置。
4. 在软件中点击「导入 Google 授权配置」，再点击「连接 Google Drive」。在系统浏览器中登录和授权。
5. 点击「立即同步」。首次连接已有云端数据时，若两边内容不同，会要求选择版本；即使本机列表为空，也不会自动覆盖。
6. 可开启「自动同步」：修改后约 10 秒上传，每 5 分钟检查其他设备更新。程序退出后不再同步；网络恢复后会在下一轮重试。

当前版本由使用者导入自己的 OAuth 项目配置。发布给普通用户前，可由维护者统一准备 Google 项目及各平台客户端，减少首次设置步骤。不要将个人 refresh token 或配置 JSON 提交到代码仓库。Google 外部应用处于 Testing 状态时，授权可能按 Google 的规则到期，需要重新连接；长期使用应按 Google 要求设置发布状态。

## 同步范围

| 同步 | 保留在各设备 |
| --- | --- |
| 默认列表、我的收藏、用户歌单及顺序 | 本地音频文件和文件路径、临时播放列表 |
| 在线歌曲身份、名称、歌手、专辑、音质元数据 | 已解析的播放链接、封面链接、歌词缓存、换源缓存 |
| 不喜欢的歌曲 / 歌手规则 | 收听统计、报告、软件设置、Cookie、API 密钥、账号登录信息 |

歌单中只有本地音频时，同步该歌单名称和空的在线歌曲列表。下载云端版本时保留已有本地歌曲，放在该列表在线歌曲之后。若云端删除了一个仍含本地歌曲的歌单，桌面保留该歌单及本地歌曲；后续同步可能把这个歌单名称重新发布为空在线列表。

Google Drive 使用隐藏的 `appDataFolder`，普通网盘文件列表看不到它。云端文件是 JSON，内容受 Google 账号权限保护，当前协议未额外做端到端加密。桌面 OAuth 授权使用系统浏览器、PKCE、随机 state 和本机回环回调；令牌由 Electron `safeStorage` 加密后保存在本机，不经过渲染界面，也不包含在软件设置备份中。

## 冲突与恢复

- 单设备修改时自动推送或拉取。两端同时修改、多个云端分支、首次连接内容不一致时暂停自动同步，请选择保留本机或指定云端版本。选择针对整个同步范围，当前版本不逐首合并歌单。
- 时间只用于显示，不用于决定谁覆盖谁。每次变更产生独立版本；冲突选择及恢复历史也创建新版本，旧云端内容保留。
- 「云端历史版本」显示最近 20 个版本，可确认后恢复。
- 替换本机数据之前，在应用数据目录的 `LxDatas/cloud-sync-backups/` 保存同步范围的 JSON 备份；备份失败则停止替换。文件协议为 `lx-flow-local-backup`，供恢复工具或开发者读取，并非现有 `.lxmc` 导入文件。本地音频不被修改。
- 数据库提交时再次核对本机内容，若网络等待期间有新修改，就停止覆盖并提示重新同步。
- 断开连接会移除本机令牌并关闭自动同步，保留本机与云端数据；如需撤销 Google 侧授权，可在 Google 账号的第三方连接中移除应用。
- Google Drive 同步与现有局域网同步互斥。使用 Drive 前先关闭局域网同步开关。

第一版限制：单个版本最多 20 MiB；最多读取 2000 个云端文件、20 个同时冲突的分支。历史不会自动删除，达到限制后停止写入，等待支持历史压缩的后续版本。不要手动删除版本链中的部分文件。

## 手机端接入

手机端在**同一个 Google Cloud 项目**下创建 Android / iOS OAuth 客户端，使用手机平台的 Google 授权流程，并登录同一账号。不要在手机端复用桌面 OAuth secret 或本机加密令牌。完成授权后，按照 [v1 协议](cloud-sync-protocol.md) 实现 Drive 存储、版本图、冲突与本地事务即可。

桌面实现：`src/main/modules/cloudSync/`；共享数据定义与规范化：`src/common/{types,utils}/cloudSync.ts`；原子数据库替换：`src/main/worker/dbService/modules/cloudSync/`。模拟 Google HTTP / OAuth、本机回环登录、双设备并发、上传重试与真实 SQLite 回滚测试在 `scripts/cloud-sync-tests.cjs`。自动测试不访问真实 Google 账号，实际账号的授权与跨平台联调需使用自己的客户端配置完成。

参考：[Google 原生应用 OAuth](https://developers.google.com/identity/protocols/oauth2/native-app)、[Drive 应用数据空间](https://developers.google.com/workspace/drive/api/guides/appdata)、[Drive 自定义属性](https://developers.google.com/workspace/drive/api/guides/properties)、[Drive 可恢复上传](https://developers.google.com/workspace/drive/api/guides/manage-uploads)。
