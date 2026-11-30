# 我的笔记

Windows 本地优先的每日学习复盘应用。应用采用“项目 → 日期 → 笔记类型”的结构，所有数据保存在本机。

## 功能

- 项目隔离：每个项目拥有独立的日期、标签、回收站、搜索和导出范围。
- 六类日常笔记：小记、每日复盘、学习 Tip、疑问、易错点、学习摘要。
- 可选周复盘：按周一至周日汇总学习天数、笔记数、待解决疑问和待复习易错点。
- Word 式富文本编辑器：字体、字号、颜色、高亮、列表、待办、引用、表格、图片、链接和代码块。
- 自动保存、紧凑笔记列表、全文搜索、标签、日期移动、项目移动和跨项目移动笔记。
- 30 天可调回收站、Markdown/TXT 导出、手动 ZIP 备份。
- 存储管理：容量统计、项目占用、容量上限、80%/95% 预警和附件写入限制。

## 开发

```powershell
pnpm install
pnpm dev
```

如果 Electron 下载较慢，可以在安装前设置镜像：

```powershell
$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'
pnpm install
```

## 验证

```powershell
pnpm typecheck
pnpm test
pnpm build
```

## 打包

```powershell
pnpm package
```

安装包输出在 `release/`。

## 数据位置

默认数据目录为：

```text
%USERPROFILE%\Documents\我的笔记
```

目录中包含：

```text
notes.db
attachments/
```

开发或测试时可通过 `MY_NOTES_DATA_DIR` 指定其他目录：

```powershell
$env:MY_NOTES_DATA_DIR='C:\temp\my-notes-data'
pnpm preview
```
