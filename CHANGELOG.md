# Changelog

本项目遵循 [Semantic Versioning](https://semver.org/)。

## [0.2.0] - 2026-12-26

### Added

- `music_apply_plan`：一次确认后执行整个计划，可按 `action_ids` / `operations` 缩小范围，单个 action 失败不影响其他独立 action。
- `music_list_backups`：分页查看历史备份，支持按音频及其 `.lrc` 过滤，并报告不可读的备份目录。
- 工具结果测试，直接验证模型可见的 `render()` 文本。

### Changed

- 模型可见文本完整展示标签、内嵌歌词、候选与译文；预览不再整体截断。
- 长歌词自动分块翻译，并按原始行序与时间戳合并。
- 批量执行结果拆分为本次调用计数与整计划状态，并针对失败、不支持和筛选待办给出不同下一步。
- 写入与回滚在同一插件实例内串行执行。
- 移除翻译工具中只能为 `true` 的 `preserveTimestamps` / `preserveLineStructure` 参数。

### Fixed

- 修复 `metadata.fields` 子集写入后剩余字段无法继续应用的问题。
- 修复并行调用同一计划可能重复执行的问题。
- 修复分块超限响应被误报为 `INVALID_ARGUMENT` 的问题。
- 修复不可读备份目录被静默跳过的问题。
- 扫描结果补充每文件警告与完整分页信息。

## [0.1.0] - 2026-11-14

### Added

- 首个版本：扫描、读取、MusicBrainz / LRCLIB 匹配、Harness 模型翻译、预览、备份、写入标签 / 歌词 / 封面、回滚。
