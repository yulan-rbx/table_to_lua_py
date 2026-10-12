# 表格转 Lua / TypeScript 工具

将 CSV、Excel 和飞书在线表格转换为 Lua 数据表（Roblox 配置）或 TypeScript 结构配置的 Web 工具，基于 Next.js，转换在浏览器本地完成。

> 历史上本仓库是 Python 桌面客户端（CLI + Tkinter GUI），现已归档停止维护——代码保留在 git 历史中（commit `673dc77` 及之前）。Web 版的 Lua 输出与 Python 版逐字符一致，由 `web/tests/baselines/` 冻结快照回归保证。

> 📖 详细的使用方法与转换机制见 [docs/使用指南.md](docs/使用指南.md)。

## 功能特性

- 📊 **多数据源**: CSV / Excel (.xlsx, .xls) 文件、粘贴文本、飞书在线表格
- 🎯 **多种输出格式**:
  - 键值对格式（列名作为键）
  - 数组格式 / 数字索引格式
  - **嵌套结构格式**（多级表头自动解析，支持自定义嵌套规则）
- 📦 **双语言导出**: Lua 数据表 与 TypeScript 配置（自动推断 interface）
- 🔍 **实时预览**: Lua / TypeScript 预览可切换
- 🌏 **中文支持**: CSV 编码自动检测（UTF-8 / GBK）
- 🔐 **本地转换**: 数据不出浏览器；飞书凭据仅存于浏览器，经本站代理请求飞书 API

## 开发

```bash
cd web
npm install
npm run dev    # http://localhost:3000
npm test       # vitest 回归（含与 Python 版基准的逐字符对照）
```

## 目录结构

- `web/lib/converter.ts` — 核心转换逻辑（移植自原 Python 版 TableToLuaConverter）
- `web/lib/typescript.ts` — TypeScript 配置导出
- `web/tests/fixtures/` — 样例 CSV；`web/tests/baselines/` — Python 版生成的冻结基准
