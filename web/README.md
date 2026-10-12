# 表格转 Lua 工具（网页版）

Python 版（仓库根目录 `main.py` / `gui.py`）的网页重构，可部署到 Vercel。
把 CSV / Excel / 飞书在线表格转换为 Lua 数据表（Roblox 游戏配置）。

## 功能

- **数据源**：上传 CSV（自动检测 UTF-8 / GBK 编码）、Excel（.xlsx/.xls，支持多工作表）、粘贴 CSV 文本、飞书在线表格 URL
- **飞书历史记录**：读取过的表格自动记入「最近使用」（文件名 + 工作表列表 + 上次选的工作表 + 所用配置），下次直接选，不必重新获取；「刷新工作表」可手动更新列表。固定 10 个槽位，满了淘汰最久未使用的那条。刷新页面 / 切换数据源 tab 后自动恢复上次的表格
- **飞书数据范围**：留空读取整张工作表（旧版默认 `A:Z` 会静默截断第 27 列以后的数据），也可填 `A:Z` 这类范围
- **工作表名作表名**：可选开关，读取飞书 / Excel 工作表时自动把工作表名（清洗为字母数字下划线）填入 Lua 表名
- **输出格式**：键值对（列名作键）、紧凑数组、数字索引，三种格式与 Python 版逐字符一致
- **嵌套结构模式**：自动识别多级表头（主字段 + 子表），规则与 Python 版一致
- **Roblox 数据类型**（仅 Lua 导出）：单元格写 `Vector3(2,2,2)` 输出 `Vector3.new(2,2,2)`，`Color3(102,101,100)` 输出 `Color3.fromRGB(102,101,100)`；另支持 `Vector2(x,y)`、`UDim(s,o)`、`UDim2(xs,xo,ys,yo)`、`CFrame(x,y,z)` / 12 参数 `CFrame(...)` → `.new(...)`。类型名区分大小写，参数须为数字且个数正确，否则仍按字符串输出；TypeScript / JSON 导出不受影响
- **数据预览**：导入后表格显示前 50 行；嵌套模式下高亮主字段（绿）/ 嵌套字段（蓝）及子表头，重复表头行淡化标注
- **格式化选项**：缩进宽度（2 / 4 空格）、头部注释开关（默认值与 Python 版输出一致）
- **实时预览**：选项变更即时重算，Lua / TypeScript / JSON 三种预览切换，一键复制 / 下载 .lua / .ts / .json
  - JSON 与 Lua 同源：键值对 / 嵌套模式输出对象数组，数组 / 数字索引输出二维数组（空值为 `null`）；键名同样做空格、连字符 → 下划线清洗；JSON 不支持注释，「头部注释」选项对它无效
- **写回飞书**：预览区下方「写回飞书表格」，把 Lua / JSON / TypeScript 导出结果写入飞书。目标可选「当前读取的表格」或「指定表格」（填 URL 或从最近使用中选），可选工作表和起始单元格（`A1`，或 `sheetId!B3`）
  - 逐行写入：每行文本占一个单元格，从起始单元格向下写；超过 5000 行自动分块
  - 整段写入：全部内容写进起始单元格（飞书单格上限 50000 字符，超出时提示改用逐行）
  - 写入前弹窗确认覆盖范围；只覆盖写入范围，新内容比上次短时下方旧行不会自动清除。应用需对目标表格有编辑权限
- **配置管理**：多套飞书配置（App ID / Secret）+ 转换选项 + 飞书历史记录，保存在浏览器 localStorage，支持导出 / 导入 JSON
  - 「仅导出飞书配置」产出的 JSON 与 Python 版 `feishu_configs.json` 格式一致，可直接给 CLI 用（`python main.py list-configs --config-file xxx.json`）
  - 导入同时兼容完整导出格式和裸 `feishu_configs.json`

## 飞书代理

浏览器无法直接请求飞书 API（跨域），由四个 Next.js API 路由代理：

```
POST /api/feishu/validate   测试连接
POST /api/feishu/sheets     获取工作表列表（顺带返回表格文件名）
POST /api/feishu/data       读取表格数据
POST /api/feishu/write      写入文本（逐行 / 整段）到指定起始单元格
```

凭据随每次请求由前端传入，服务端**不存储、不打日志**；token 仅做热实例内存缓存（缓存键绑定 App ID + Secret 哈希，换 Secret 不会复用旧 token）。

## 本地开发

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # vitest：与 Python 版输出逐字符对照（tests/baselines/）
npm run build      # 生产构建
```

基准文件 `tests/baselines/*.lua` 由 Python 版生成（保证两版输出一致）。
修改转换逻辑后在**仓库根目录**重新生成：

```bash
uv run python web/tests/generate-baselines.py
```

注意基准文件无尾随换行（脚本用 `write_text` 而非 `print`）。

## 嵌套结构模式的格式约定

- **首行（第 0 行数据）必须是子表头行**：嵌套字段的子表头在首行一次性确定，全表生效
- 后续行只有当嵌套区**与首行子表头逐位精确匹配**（第一格必须相等，其余非空格逐位相等）才被视为重复表头行并跳过，其余一律当数据——不再依赖词表/启发式猜测
- **不支持记录间动态变更子表头**（旧版的启发式行为已移除，因其与数据行本质上不可区分）
- 嵌套字段统一输出为数组：单元素也包一层 `{ { ... } }`，保证同字段类型一致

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
