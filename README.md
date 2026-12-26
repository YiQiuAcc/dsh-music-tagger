# Music Tagger (`dsh-music-tagger`)

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

`dsh-music-tagger` 是 DeepSeek Harness 的原生 Host 插件，用于扫描本地音乐库、读取标签/封面/内嵌歌词、匹配 MusicBrainz 元数据与 LRCLIB 歌词、调用 Harness 模型翻译歌词，并在预览与用户确认后安全写入标签、内嵌歌词、同名 `.lrc` 文件及封面，支持备份校验与回滚。

一次预览可覆盖多个文件；用户确认后既能用 `music_apply_plan` 一次执行整个计划，也能用单操作工具精细控制。历史备份可通过 `music_list_backups` 查找，不需要记住写入时返回的 `backupId`。

插件仅负责文件系统边界、在线数据源访问、计划生成、备份、校验写入与回滚；意图理解、候选选择及写入确认由 Agent 承担。

## 1. 运行要求

| 项目 | 要求 |
|---|---|
| DeepSeek Harness | `>= 0.2.2-rc.3`（当前已在 `0.4.0-alpha.2` 验证） |
| Node.js | `>= 24.9.0` |
| pnpm | `>= 11` |
| ffmpeg | 仅测试生成临时音频夹具需要；插件运行不依赖 |

构建产物位于 `dist/`，入口为 `dist/index.js`，导出 Cordis 函数插件契约（`name`、`inject = ['tools']`、`apply`）。

## 2. 构建、安装与发布

从源码构建：

```sh
git clone https://github.com/YiQiuAcc/dsh-music-tagger.git
cd dsh-music-tagger
pnpm install
pnpm build
```

本地开发安装：

```sh
dsh plugin add .
```

或通过 `plugin_manager` / Web UI 的 **Plugins -> Add plugin** 指向仓库目录，安装后启用 `music-tagger`。

公开发布到 npm 后，用户可直接运行：

```sh
dsh plugin add dsh-music-tagger
```

## 3. 配置

配置通过 profile 中 `music-tagger` 行的 `config` 传入，并在插件激活时校验；未知键或越界值会阻止激活。

```yaml
- id: music-tagger
  name: dsh-music-tagger
  config:
    allowedRoots:
      - 'D:\Music'
    backupDir: 'D:\MusicBackups\MusicTagger'
    cacheDir: 'D:\MusicBackups\MusicTaggerCache'
    planTtlMinutes: 30
    metadataProviders: ['musicbrainz']
    lyricsProviders: ['lrclib']
    coverProviders: ['cover-art-archive']
    translationProvider: harness
    # 可选：未配置时优先读取当前 Agent 选择的模型
    # llmProvider: deepseek
    # llmModel: deepseek-chat
```

| 键 | 默认值 | 说明 |
|---|---|---|
| `allowedRoots` | `[]` | 允许访问的音乐根目录（绝对路径）。为空时仅允许当前 Session 工作目录。 |
| `backupDir` | `~/.dsh-music-tagger/backups` | 备份根目录，必须为绝对路径。 |
| `cacheDir` | `~/.dsh-music-tagger/cache` | 封面缓存根目录，必须为绝对路径。 |
| `backupRetentionDays` | `14` | 备份保留天数（1–3650）。 |
| `maxBackups` | `200` | 最多保留备份数量（1–100000）。 |
| `planTtlMinutes` | `30` | 预览计划有效期（分钟，1–1440）。 |
| `maxScanFiles` | `5000` | 单次扫描收集的文件上限（1–200000）。 |
| `metadataProviders` | `['musicbrainz']` | 元数据源，可选 `musicbrainz`、`mock`。 |
| `lyricsProviders` | `['lrclib']` | 歌词源，可选 `lrclib`、`mock`。 |
| `coverProviders` | `['cover-art-archive']` | 封面源，可选 `cover-art-archive`、`mock`。 |
| `translationProvider` | `harness` | 翻译源，可选 `harness`、`mock`。 |
| `llmProvider` | 未设置 | 翻译模型路由回退项；未设置时使用当前 Agent 选择的 provider。 |
| `llmModel` | 未设置 | 翻译模型回退项；未设置时使用当前 Agent 选择的 model。 |
| `preferSyncedLyrics` | `true` | 获取歌词时是否优先选择带时间戳的版本。 |
| `requestTimeoutMs` | `15000` | 单次网络请求超时毫秒数（1000–120000）。 |
| `networkRetries` | `2` | 网络错误、408/425/429 及 5xx 的重试次数（0–5）。 |
| `maxImageBytes` | `8388608` | 本地及下载封面的字节上限（1024–67108864）。 |
| `coverCacheDays` | `30` | 封面缓存保留天数（1–3650）。 |
| `userAgent` | `dsh-music-tagger/0.2.0 (DeepSeek Harness plugin)` | 在线服务请求头 `User-Agent`。 |

插件不接收或存储外部 API Key；在线元数据、歌词与封面接口均无需密钥，翻译复用 Harness 的 `ctx.llm` 服务。

## 4. 工具列表

所有写操作必须先经 `music_preview_changes` 生成计划；写入工具只接受计划标识、操作范围与 `confirm: true`，不接受执行期覆盖内容。

推荐流程：`music_scan_files` / `music_read_track_info` 了解现状 → 搜索元数据并获取歌词 → 需要时翻译歌词 → `music_preview_changes` 生成计划并向用户展示 → 用户明确确认后调用 `music_apply_plan`（或指定 `action_ids` / `operations` 分批执行）→ 需要撤销时用 `music_list_backups` 找到 `backupId`，再次预览并回滚。

| 工具 | 作用 | 副作用 |
|---|---|---|
| `music_scan_files` | 分页扫描目录并汇总音频格式、标签、歌词与封面状态 | 只读 |
| `music_read_track_info` | 读取单曲标准化标签、封面摘要、内嵌歌词与同名 `.lrc` 状态 | 只读 |
| `music_search_metadata` | 搜索元数据候选并计算匹配度与状态 | 网络读取 |
| `music_fetch_lyrics` | 搜索歌词候选并在置信且无冲突时返回 `selected` | 网络读取 |
| `music_translate_lyrics` | 调用 Harness 模型翻译歌词并保留行序与时间戳 | 模型调用，不写文件 |
| `music_fetch_cover` | 按 release ID 下载并校验封面至缓存目录 | 写缓存，不改音频 |
| `music_preview_changes` | 生成包含差异、目标指纹、支持性与警告的短期变更计划 | 仅可能写封面缓存 |
| `music_apply_plan` | 一次确认后执行计划中剩余操作，可按 `action_ids` / `operations` 限定范围 | 备份 + 原子写 + 校验 |
| `music_apply_metadata` | 按计划写入标签（支持指定字段子集并继续应用剩余字段） | 备份 + 原子写 + 校验 |
| `music_embed_lyrics` | 按计划写入内嵌歌词和/或同名 `.lrc` | 备份 + 原子写 + 校验 |
| `music_embed_cover` | 按计划嵌入已缓存封面 | 备份 + 原子写 + 校验 |
| `music_list_backups` | 分页列出最近备份，可按音频及其 `.lrc` 过滤，返回可直接预览回滚的 `backupId` | 只读 |
| `music_rollback_changes` | 按回滚计划从备份恢复目标文件 | 备份当前文件 + 恢复 + 校验 |

### 4.1 `music_scan_files`

- `directory` 必填，需位于 `allowedRoots` 或当前 Session 工作目录内。
- `recursive` 默认 `true`；不跟随符号链接与目录环。
- `limit` 范围 1–200（默认 50），`offset` 从 0 开始，按相对路径排序分页。
- `includeMetadata` 默认 `true`；设为 `false` 时仅返回文件系统基础信息。

### 4.2 `music_read_track_info`

读取 `title`、`artist`、`artists`、`album`、`albumartist`、`albumartists`、`year`、`date`、`trackNo`/`trackTotal`、`diskNo`/`diskTotal`、`genre`、`composer`、`comment`、`copyright`、`label`、`isrc`、`bpm`、封面列表（不含原始图片字节）、内嵌歌词、已合并译文及同名 `.lrc` 状态。模型可见文本会列出全部标准化字段、全部内嵌歌词（含时间戳与已合并译文）和最多 10 张封面摘要（总数见 `count`）；同名 `.lrc` 仅展示格式、总行数与前 12 行摘要。

### 4.3 `music_search_metadata`

接受 `title`、`artist`、`album`、`filePath`、`providers`、`limit`（1–25，默认 10）。返回 `searchStatus`：

- `ok`：最高分达标且与次高分区分明显；
- `low_confidence`：最高分低于 `0.55`；
- `ambiguous`：前两名分差小于 `0.05` 且标题或艺术家存在差异；
- `no_match`：无候选结果。

`ambiguous` 与 `low_confidence` 不得视为自动匹配结果。

### 4.4 `music_fetch_lyrics`

接受 `filePath`、`title`、`artist`、`album`、`durationMs`、`providers`、`preferSynced`、`source`、`sourceId`。仅在匹配明确或显式指定 `source` + `sourceId` 时返回非空 `selected`；当 `selected` 为 `null` 时不得将候选文本当作目标歌词写入。模型可见文本包含 `selected` 的全部歌词行以及全部候选，不再固定截断在前 40/8 条。

### 4.5 `music_translate_lyrics`

- 严格保留每行 `timestampMs`、总行数与行序，空行保持为空。
- 默认跳过已有 `translation` 的行；传入 `retranslateExisting: true` 时重新翻译。
- 较长歌词会按行数和字符数自动分块调用模型，再按原始行号合并，不改变行序与时间戳。
- 返回的 `lines` 包含全部原始行与译文，模型可见文本也会完整列出，可直接传给 `music_preview_changes`。
- `provider: "mock"` 仅用于离线测试，输出附带 `MOCK TRANSLATION` 警告。

### 4.6 `music_fetch_cover`

仅接受 `{ source: { provider, releaseId } }`（例如 Cover Art Archive 的 MusicBrainz release MBID），不接受任意 URL；返回缓存路径、媒体类型、像素尺寸、字节数与 SHA-256。通常无需单独调用：`music_preview_changes` 的 `cover.source` 会直接完成封面获取、校验与缓存。

### 4.7 `music_preview_changes`

- 同一文件路径在单个计划中只能出现一次；同一文件的 `metadata`、`lyrics`、`cover` 须合并到同一项中。
- `metadata` 中省略字段保持原值，`null` 表示清除；`date` 与 `year` 不可同时提供。
- `lyrics.output` 支持 `embed`、`lrc`、`both`（默认 `both`）；`lyrics.layout` 支持 `original`、`translation`、`bilingual`、`merged`（默认 `original`）。
- `cover` 须且仅提供 `source` 或 `path` 其一。
- `rollback` 须单独作为一项，不可与其他操作合并。
- 计划保存在内存中，重启 Harness 后失效。
- 预览输出会列出全部 action、字段差异、警告与支持性摘要，不做整体截断；每个 action 只展示前若干行歌词并标明总行数（单文件最多 12 行，文件越多展示越短），避免长歌词挤占上下文。超长标签值在差异行中展示约 240 字符的窗口并标注长度；若差异在长公共前缀之后，会定位到首个差异附近。

### 4.8 写入与回滚工具

- `music_apply_plan`：默认依次执行计划内所有剩余操作；可用 `action_ids` 只处理部分 action，或用 `operations` 只执行 `metadata`、`lyrics`、`cover`、`rollback` 中的某几类。已是 no-op 的操作会标记完成但不写文件；某个 action 失败后会记录错误并继续处理其他独立 action。
  - 结果用 `scope` 标明本次选择范围，用 `counts` 分别报告本次调用与整计划状态：`appliedOperations`（实际写入的操作数，不含 no-op）、`noopOperations`、`failedActions`、`skippedOperations`（本次跳过或未支持的操作数），以及整计划的 `planPendingActions`、`planFailedActions`、`planUnsupportedOperations`。
  - 只有整计划没有待处理 action、没有失败 action、也没有不支持的 operation 时才返回 `completed`；否则返回 `partial`。因 `action_ids` / `operations` 筛选而故意未执行的部分保持 pending，并提示仅在用户批准剩余预览后再应用。
  - 失败 action 不再重试，需重新读取文件并创建新预览；不支持的 operation 需调整格式或输出方式后重新预览。
- `music_apply_metadata`：支持可选 `fields` 子集；只写入指定字段，未选字段保留为待应用状态，可继续用 `music_apply_plan` 或再次调用 `music_apply_metadata` 完成；重复提交已应用字段会返回 `INVALID_ARGUMENT`。写入后会校验已应用字段的累计状态。
- `music_embed_lyrics`：写入内嵌歌词和/或同名 `.lrc`；若目标 `.lrc` 原先不存在，会记录 `absent` 墓碑备份以便回滚删除。
- `music_embed_cover`：写入前校验缓存图片 SHA-256，写入后重新读取内嵌图片并核对 SHA-256。
- `music_list_backups`：按创建时间倒序列出备份（默认 20 条，最多 100 条，`offset` 可继续翻页），可按 `file` 过滤；传入音频路径时同时匹配同名 `.lrc`。`total` 为匹配数，`totalStored` 为备份目录中的清单总数，`hasMore` / `nextOffset` 用于取下一页。无法读取的备份目录会在 `warnings` 中报告数量，不会被误判为“从未备份”。只读取备份清单，不改动任何文件。
- `music_rollback_changes`：先通过 `music_preview_changes` 预览 `{ file, rollback: { backupId } }`，确认后恢复；恢复前校验备份清单、目标路径、Payload 大小与 SHA-256，并为当前状态保留回滚前备份。

## 5. 写入安全模型

1. **预览与执行绑定**：写入工具仅接收计划标识与操作范围，实际变更数据来自内存计划。
2. **过期与防重放**：计划超时返回 `PLAN_EXPIRED`；同一操作不可重复执行（`PLAN_STATE_MISMATCH`）。
3. **文件漂移检测**：预览与写入前均核对目标文件的存在性、大小与 SHA-256；外部修改会拒绝执行。
4. **先备份后写入**：任何写入前先完成备份与校验；备份失败返回 `BACKUP_FAILED` 且不改动原文件。
5. **原子替换与写后校验**：音频由 `music-metadata` 原子写入，`.lrc` 通过同目录临时文件 + `fsync` + `rename` 写入；写后均重读校验。
6. **路径边界**：所有路径解析真实路径后检查是否在允许根目录内，拒绝越界路径、非普通文件以及经过符号链接/Junction 的写入。
7. **串行执行**：同一插件实例内的写入与回滚互斥排队；并行提交同一计划/操作时只有一个会真正写入。后到的单操作请求返回 `PLAN_STATE_MISMATCH`，后到的整计划请求只报告 `skipped`，不会重复备份或并发覆盖。

## 6. 格式支持矩阵

| 容器 | 读标签 | 写标签 | 内嵌歌词 | 内嵌封面 | 同名 `.lrc` |
|---|---|---|---|---|---|
| MP3 | ✅ | ✅ | ✅ USLT + SYLT | ✅ APIC | ✅ |
| FLAC | ✅ | ✅ | ✅ Vorbis `LYRICS` | ✅ PICTURE | ✅ |
| OGG / Opus | ✅ | ✅ | ✅ Vorbis `LYRICS` | ✅ `METADATA_BLOCK_PICTURE` | ✅ |
| M4A / MP4 / M4B | ✅ | ✅ | ⚠️ `©lyr`（仅纯文本） | ✅ `covr` | ✅ |
| WAV | ✅ | ✅ | ✅ ID3v2 USLT/SYLT | ✅ APIC | ✅ |
| AAC (ADTS) | ✅ | ✅ | ✅ ID3v2 USLT/SYLT | ✅ APIC | ✅ |
| AIFF/AIF、APE、WMA、WavPack | ✅ | ❌ | ❌ | ❌ | ✅ |

注：MP4/M4A 内嵌歌词不支持逐行时间戳，预览阶段会拒绝 `embed`/`both` 下的同步歌词并提示改用 `output: "lrc"`。`.lrc` 始终以 UTF-8 和 `[mm:ss.mmm]` 格式输出。

## 7. 在线数据源

| 能力 | 实现 | 限速与约束 |
|---|---|---|
| 元数据 | MusicBrainz WS/2 | 1 req/s 实例级限速，需可识别 `User-Agent` |
| 歌词 | LRCLIB `/api/search` | 公开只读接口，存在冲突时仅返回候选 |
| 封面 | Cover Art Archive | 按 release MBID 获取 `front-500`；404/410 返回 `SOURCE_UNAVAILABLE` |
| 翻译 | Harness `ctx.llm` | 复用当前会话模型或配置回退路由 |

所有网络请求均受 `requestTimeoutMs`、有限重试、响应大小上限及图片格式/像素上限约束。

## 8. 错误码

| 错误码 | 含义 |
|---|---|
| `INVALID_ARGUMENT` | 参数、字段、行结构或配置无效 |
| `PATH_NOT_ALLOWED` | 路径越界、符号链接写入或根目录不可访问 |
| `FILE_NOT_FOUND` | 目标文件不存在 |
| `UNSUPPORTED_FORMAT` | 容器或图片格式不支持 |
| `PERMISSION_DENIED` | 权限不足 |
| `SOURCE_UNAVAILABLE` | 在线源或模型不可用、超时或响应无效 |
| `NO_MATCH` | 无可用候选 |
| `AMBIGUOUS_MATCH` | 多个高分候选存在冲突 |
| `PLAN_EXPIRED` | 计划不存在或已过期 |
| `CONFIRMATION_REQUIRED` | 缺少 `confirm: true` |
| `PLAN_STATE_MISMATCH` | 计划/操作状态不匹配或目标文件在预览后被修改 |
| `BACKUP_FAILED` | 备份创建或校验失败 |
| `WRITE_FAILED` | 写入或写后校验失败 |
| `ROLLBACK_FAILED` | 备份清单校验或恢复失败 |

## 9. 测试

```powershell
pnpm check
pnpm test
```

在线数据源测试默认跳过，可通过环境变量启用：

```powershell
$env:DSH_MUSIC_TAGGER_ONLINE = '1'
pnpm test:online
```

依赖音频夹具的集成测试需要本机安装 `ffmpeg`（未检测到时自动跳过）。

## 10. 许可证与图标

插件代码采用 MIT 许可证，见 [LICENSE](LICENSE)。图标基于 [Phosphor Icons](https://phosphoricons.com/) 的 `music-notes.svg`（MIT），见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
