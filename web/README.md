# 表格转 Lua 工具（网页版）

Python 版（仓库根目录 `main.py` / `gui.py`）的网页重构，可部署到 Vercel。
把 CSV / Excel / 飞书在线表格转换为 Lua 数据表（Roblox 游戏配置）。

## 功能

- **数据源**：上传 CSV（自动检测 UTF-8 / GBK 编码）、Excel（.xlsx/.xls，支持多工作表）、粘贴 CSV 文本、飞书在线表格 URL
- **输出格式**：键值对（列名作键）、紧凑数组、数字索引，三种格式与 Python 版逐字符一致
- **嵌套结构模式**：自动识别多级表头（主字段 + 子表），规则与 Python 版一致
- **实时预览**：选项变更即时重算，一键复制 / 下载 .lua
- **配置管理**：多套飞书配置（App ID / Secret）+ 转换选项，保存在浏览器 localStorage，支持导出 / 导入 JSON
  - 「仅导出飞书配置」产出的 JSON 与 Python 版 `feishu_configs.json` 格式一致，可直接给 CLI 用（`python main.py list-configs --config-file xxx.json`）
  - 导入同时兼容完整导出格式和裸 `feishu_configs.json`

## 飞书代理

浏览器无法直接请求飞书 API（跨域），由三个 Next.js API 路由代理：

```
POST /api/feishu/validate   测试连接
POST /api/feishu/sheets     获取工作表列表
POST /api/feishu/data       读取表格数据
```

凭据随每次请求由前端传入，服务端**不存储、不打日志**；token 仅做热实例内存缓存。

## 本地开发

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # vitest：与 Python 版输出逐字符对照（tests/baselines/）
npm run build      # 生产构建
```

基准文件 `tests/baselines/*.lua` 由 Python 版生成（保证两版输出一致）：

```bash
cd .. && uv run python -c "
from main import TableToLuaConverter
c = TableToLuaConverter()
df = c.read_table('example_data.csv')
print(c.dataframe_to_lua_table(df, 'data', True, False, False))
"
```

## 部署到 Vercel

1. 把仓库推到 GitHub
2. Vercel 新建项目，导入该仓库
3. **Root Directory 设为 `web`**（Settings → General → Root Directory）
4. 其余保持默认（框架自动识别 Next.js），Deploy

无需任何环境变量。

## 与 Python 版的已知差异

- 列名为 Lua 保留字（如 `end`、`then`）时，网页版输出 `["end"] = ...`（合法 Lua）；Python 版会输出 `end = ...`（非法 Lua）
- CSV 中 `1.0` 这类值：Python 经 pandas 数值列推断输出 `1`，网页版按字符串裸输出 `1.0`（现有示例数据均不受影响）
- Excel 中字符串 `"None"`：Python pandas 默认转为 NaN→nil，网页版保留为字符串
