# LX Flow Sync v1

本协议独立于 Electron、Vue 与 LX 的局域网 WebSocket 协议。桌面和手机客户端 MUST 使用相同的数据规范化及哈希规则。`MUST` 为兼容性要求。首个存储适配器为 Google Drive；未来网盘适配器可以复用版本与数据层。

## 1. 账号与存储发现

- Google OAuth scope：`https://www.googleapis.com/auth/drive.appdata`。
- 同一 Google 账号 + 同一 Cloud 项目内的平台客户端共享应用数据。Android/iOS 各自注册平台客户端并使用原生授权；桌面走系统浏览器 + PKCE S256 + 随机 state + `http://127.0.0.1:{port}/oauth/callback`。
- Drive v3 `files.list`：`spaces=appDataFolder`，`q=trashed = false and appProperties has { key='protocol' and value='lx-flow-sync' }`，请求 `nextPageToken,incompleteSearch,files(id,appProperties)`，读完全部分页。不得因某一页为空就结束分页。`incompleteSearch=true` 必须停止同步。
- 创建文件的 `parents` 必须为 `["appDataFolder"]`，`mimeType=application/json`，名称为 `lx-flow-sync-v1-{id}.json`。使用 resumable upload 上传完整快照。文件 ID 是 Drive 的物理 ID；`id` 是协议 UUID。不要把 Drive ID 当作父版本 ID。
- 不得覆盖已有文件或写入一个共享的“latest.json”指针。通过不可变版本图发现当前版本，防止两台设备同时写入时静默丢失修改。

## 2. 版本信封

完整可用于跨语言测试的例子见 [cloud-sync-v1.example.json](cloud-sync-v1.example.json)。字段如下：

| 字段 | 类型与约束 |
| --- | --- |
| `protocol` | 固定 `"lx-flow-sync"` |
| `version` | 整数 `1`，不支持的版本停止同步 |
| `id` | 新生成的小写 UUID v4；失败重试 MUST 复用该 UUID 和完整内容 |
| `parents` | 0–20 个不同的父版本 UUID；不得包含自己 |
| `deviceId` | 该次安装持久化的小写 UUID v4，不使用硬件身份标识 |
| `deviceName` | UTF-8 最多 60 字节的人类可读名称 |
| `createdAt` | UTC Unix 毫秒，非负安全整数；仅作展示排序 |
| `hash` | `data` 规范 JSON 的 UTF-8 SHA-256，64 位小写十六进制 |
| `data` | 下述同步数据 |

文件总大小最多 20 MiB。Drive `appProperties` 的**所有值是字符串**，包含 `protocol, version, id, hash, deviceId, deviceName, createdAt, parentCount`；父版本分别写为 `p0, p1, ...`。例如 `parentCount="2"`，`p0="...uuid..."`、`p1="...uuid..."`。不要把父版本数组合并进一个属性，避免超过 Google 的单属性键值合计 124 UTF-8 字节限制。

下载 `files/{fileId}?alt=media` 后 MUST 校验信封、数据、哈希，以及信封和 `appProperties` 的所有对应字段。不能只信任索引 metadata。相同协议 UUID 的多个文件只有在信封完全一致时才能去重；存在碰撞则停止同步。

## 3. 数据结构

```ts
type Data = {
  lists: {
    defaultList: Track[]
    loveList: Track[]
    userList: Array<{
      id: string
      name: string
      locationUpdateTime: null
      source?: 'kw' | 'kg' | 'tx' | 'wy' | 'mg' | 'bili'
      sourceListId?: string
      list: Track[]
    }>
  }
  dislike: string
}
```

- 数组顺序是歌单或歌曲的显示顺序；不得排序。歌单 ID 稳定，重命名时保留 ID。`default/love/temp` 是保留歌单 ID；用户歌单 ID 不可使用它们，也不可使用 `__proto__/prototype/constructor`。歌单 ID 唯一，最大 300 个 UTF-16 code units；名称最多 2000。最多 2000 个用户歌单，每个歌曲数组最多 100000 条。
- `locationUpdateTime` 固定 `null`；平台歌单的刷新时间不作为跨设备修改依据。
- 不喜欢规则：`歌曲名@歌手`、单独 `歌曲名`、或 `@歌手`；逐行，以第一个 `@` 分割，仅使用前两个片段，两个片段分别去首尾空白、Unicode 小写化，空歌手移除尾部 `@`，空行删除，去重后按 UTF-16 顺序排序，以 LF 连接，无结尾 LF。整串最多 500000 个 UTF-16 code units。歌词、收听记录和偏好设置不属于 v1。

`Track` 必须只有以下字段：

```ts
type Track = {
  id: string
  source: 'kw' | 'kg' | 'tx' | 'wy' | 'mg' | 'bili'
  name: string
  singer: string
  interval: string | null
  meta: {
    songId: string | number
    albumName: string
    qualitys: Array<{ type: Quality, size: string | null, hash?: string }>
    _qualitys: Partial<Record<Quality, { size: string | null, hash?: string }>>
    albumId?: string | number
    id?: string | number
    albumMid?: string | number
    strMediaMid?: string | number
    hash?: string | number
    copyrightId?: string | number
  }
}
type Quality = '128k' | '192k' | '320k' | 'flac' | 'flac24bit' | 'ape' | 'wav'
```

歌曲 ID 在一个列表内唯一，最大 300 个 UTF-16 code units，同样禁止上述三个原型键名称。名字、歌手、专辑最多 2000；时长字符串最多 40；身份字段字符串最多 500，数字只能是 JavaScript 范围内的安全整数；音质最多 20 项，size 字符串最多 100，音质 hash 最多 200。所有字符串禁止 NUL。可选字段缺省时省略，不能写 null。`qualitys` 必须存在；`_qualitys` MUST 根据 `qualitys` 按顺序构造，重复音质以最后一项为准。发送者保留各音源播放所需的现有身份字段（如 tx 的 `strMediaMid`、kg 的 hash），不要用另一个平台的 ID 替换原 ID。

桌面先投影本机数据：移除 source=local 的歌曲以及所有非白名单字段，包括文件路径、播放 / 封面 / 歌词 URL、Cookie、token、换源及 Bilibili 匹配对象；保留空歌单。接收时重新规范化，规范化后的 JSON 必须与接收的 data 等价，否则拒绝，不能悄悄丢弃不认识的数据。

## 4. 规范 JSON 与哈希

1. 对象键以 UTF-16 code unit 字典顺序排序，逐层递归；数组顺序不变。
2. 无空白、无 BOM。字符串采用 ECMAScript `JSON.stringify` 的转义规则；Unicode 文本直接保留，控制字符转义。不得额外转义 `/` 或把所有非 ASCII 字符写成 `\uXXXX`。不做 NFC/NFD 归一化。
3. 仅 null、布尔、字符串、安全整数、数组和对象；不允许 undefined / NaN / Infinity。安全整数范围 ±9007199254740991，整数不带 `.0` 或指数记法；-0 写成 0。
4. 对**仅 data 对象**的规范结果做 UTF-8 编码，SHA-256，然后转小写 hex。

实现见 `canonicalCloudJSON`、`normalizeCloudData`、`cloudHash`。移动端应先用示例 JSON 校验哈希完全一致，再进行真实同步。不要对文件的 pretty-print 原文计算 hash。

## 5. 版本图与决策

每次完整列举后，按协议 UUID 去重；验证所有父版本存在且无环。未被任何其他版本引用为 parent 的版本就是 head。最多支持 20 个 head、2000 个 Drive 版本文件；超限或祖先缺失时停止，不静默截断列表。

设备持久化 `base={id,hash}`（上次确认的版本）、`pending`（不确定是否上传成功的完整版本）。确认过的 base 从云端消失或哈希变化时停止同步。

| 条件 | 动作 |
| --- | --- |
| 云端空、无 base | 上传首个版本，parents=[] |
| 云端空、已有 base | 错误，禁止重建并覆盖 |
| 多个 head | 冲突，等待选择 |
| 单 head 且本机 hash 相同 | 校验完整云端文件，确认此 base，无新上传 |
| 无 base、内容不同 | 冲突；新设备为空也需选择 |
| head.id=base.id、本机有修改 | 创建新版本，parent=head.id |
| 云端已更新、本机 hash=base.hash | 校验、备份、原子拉取，更新 base |
| 云端已更新、本机也修改 | 冲突，等待选择 |

冲突选择前 MUST 再读所有 head 和本机 hash，确认它们与用户看到的版本一致。桌面使用本机 hash + 排序后的 head `{id,hash}` 的摘要作为选择凭证。选择本机或一个云端 head 后，把选中 data 写为新版本，parents 包含所有当时 head。上传期间出现的新分支仍会保留，下次发现时再次要求选择。不要用设备时间戳自动选择胜者。

恢复某个历史版本也创建新版本，parent 指向当前 head，不能回退指针或删除中间历史。有未解决冲突时先解决冲突。

## 6. 事务、离线和重试

- 上传前把完整 pending 版本落盘；落盘失败不得上传。遇到不确定的网络结果，重试时先列举，存在同 ID 则下载校验；不存在则复用同一 ID、parents、内容重新上传。允许出现同一协议 UUID 的等价物理副本，读取时去重。不得为同一次重试生成新 UUID。
- 下载期间不锁定用户编辑。真正替换时在单个本地事务中比较读取时的 hash，再一起替换歌单与不喜欢规则；不一致则中止并保留新修改。
- 替换前写本地备份；失败则中止。只有成功应用 / 发布或确认一致后才更新 base。
- 桌面保留本地音频条目及临时播放列表。不向另一设备传文件路径。本地保护可能保留一个云端已删除的、仍含本地歌曲的歌单，下一轮会按普通本机变更发布其空在线列表。
- 401 最多刷新一次 token 并重试；网络错误、403、429 等保留本机数据和 pending，显示可操作错误。离线重试按周期执行，不密集循环。
- 当前保留所有云端祖先和本地备份。未来的历史压缩/清理必须设计新协议迁移，不能直接删除有后代引用的版本。

## 7. 必须覆盖的移动端兼容测试

示例规范哈希；空库首次接入；歌曲/歌单顺序；重命名、删除、收藏和不喜欢规则；两端同时离线修改；并发上传；上传成功但响应丢失；中途退出并恢复 pending；选择冲突期间继续编辑；下载期间编辑；数据库失败回滚；历史恢复；令牌失效；损坏/超限/未来版本文件；本地音频保留。桌面实现的这些测试在 `scripts/cloud-sync-tests.cjs`，可作为手机端测试设计依据。
