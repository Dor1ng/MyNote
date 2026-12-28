# 我的笔记

Windows 本地优先的每日学习复盘应用。应用采用“项目 → 日期 → 笔记类型”的结构，所有数据保存在本机。

## Windows 快速体验

[下载 Windows x64 安装包](https://github.com/Dor1ng/MyNote/releases/download/v1.1.01/MyNote-1.1.01-x64.exe) · [版本说明和 SHA-256](https://github.com/Dor1ng/MyNote/releases/tag/v1.1.01)

当前版本为 1.1.01（Windows 文件版本 1.1.1）。[查看更新日志](CHANGELOG.md)

安装版无需 Node.js 或 pnpm。已有数据请先在设置中备份。安装包未签名，Windows 可能提示未知发布者。在下载目录打开 PowerShell，核对下列命令的输出与发布页一致。若不一致，请勿运行。

```powershell
Get-FileHash .\MyNote-1.1.01-x64.exe -Algorithm SHA256
```

1. 双击安装包，按向导选择安装位置。安装后打开“我的笔记”。
2. 在左侧选择项目和日期，点击“新建”，选择“每日复盘”。
3. 输入标题和正文，按 `Ctrl+S`，确认出现“已保存”。在左侧列表重新打开这篇笔记，确认内容已保留。
4. 要快速记录一句话，使用“快捷小记”。需要迁移数据时，先用设置中的备份功能生成 ZIP 文件。

![我的笔记界面预览](quickstart.png)

## 功能

- 项目隔离：每个项目拥有独立的日期、标签、回收站、搜索和导出范围。
- 六类日常笔记：小记、每日复盘、学习 Tip、疑问、易错点、学习摘要。
- 可选周复盘：按周一至周日汇总学习天数、笔记数、待解决疑问和待复习易错点。
- 双栏布局：左侧合并项目、日期、筛选和笔记列表，右侧为 Word 式编辑页。
- 日历默认收起，点击“今天”区域展开；笔记列表支持单篇删除和批量删除。
- Word 式富文本编辑器：等线默认字体、带说明的行距、页面左右边距、字体字号、颜色、可换色荧光笔和更清晰的下划线。
- 表格支持自定义插入行列，并可在选中表格后增删行列、合并单元格或删除表格。
- 图片附件支持拖动位置和右下角缩放，作为独立块与正文自动分隔；不提供超链接和引用按钮。
- 小记不显示标题，编辑内容和快捷输入最多 50 字。
- 快捷小记通过居中弹窗输入，新建笔记通过类型选择弹窗创建。
- 自动保存可设置延迟时间，也可切换为仅手动保存；支持 `Ctrl+S` 立即保存。
- 全文搜索、类型与标签筛选、日期移动、项目移动和跨项目移动笔记。
- 30 天可调回收站、Markdown/TXT 导出、手动 ZIP 备份。
- 存储管理：容量统计、项目占用、容量上限、80%/95% 预警和附件写入限制。
- 删除笔记时，标签筛选会自动隐藏只属于回收站内容的标签。
- 设置中包含版本更新日志，并与仓库根目录的 `CHANGELOG.md` 保持同步。

## 从源码运行

在 Windows x64 使用 Node.js 24 和 pnpm 12（实测 24.21.0 和 12.5.1）。首次安装需联网。已下载源码时直接在项目根目录执行依赖安装命令。

```powershell
git clone https://github.com/Dor1ng/MyNote.git
cd MyNote
pnpm install --frozen-lockfile
node .\node_modules\electron\install.js
$env:MY_NOTES_DATA_DIR = Join-Path $env:TEMP 'MyNote-dev'
pnpm dev
```

开发时使用独立数据目录，以免影响日常笔记。终端中按 Ctrl+C 结束。若提示找不到 electronDist，请在项目根目录重跑上面的 Electron 下载命令，确认 `node_modules/electron/dist/electron.exe` 存在后再启动或打包。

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
pnpm build
pnpm preview
```
