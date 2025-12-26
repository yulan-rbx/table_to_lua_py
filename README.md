# 表格到Lua转换工具

一个用于将CSV、Excel和飞书在线表格转换为Lua表格式的Python工具，支持命令行和图形界面两种使用方式。

## 功能特性

- 📊 **多格式支持**: 支持CSV、Excel (.xlsx, .xls) 文件和飞书在线表格
- 🎯 **灵活输出**: 支持多种Lua表格式
  - 键值对格式 (使用列名作为键)
  - 数组格式 (数字索引)
  - 紧凑数组格式
  - **嵌套结构格式** (支持多级表头)
- 🖥️ **双界面**: 命令行工具 + 图形界面
- 🔍 **预览功能**: 转换前可预览结果
- 🌏 **中文支持**: 自动检测多种中文编码

## 安装依赖

```bash
# 使用uv安装依赖
uv sync

# 或使用pip
pip install pandas openpyxl click tkinter-tooltip pillow requests
```

## 使用方法

### 图形界面 (推荐)

```bash
uv run python run_gui.py
```

图形界面提供了直观的操作方式：
- 文件选择器选择输入/输出文件
- 飞书在线表格支持（需要配置App ID和App Secret）
- **配置管理功能**：
  - 支持从JSON配置文件加载飞书应用配置
  - 配置文件浏览和刷新功能
  - 下拉菜单选择不同的配置环境
  - 一键加载配置到输入框
  - 配置管理对话框查看所有可用配置
- 可视化配置转换选项
- 实时预览转换结果
- 一键转换功能

### 命令行工具

```bash
# 基本转换
uv run python main.py example_data.csv

# 指定表名和输出文件
uv run python main.py data.csv -t config -o output.lua

# Excel文件指定工作表
uv run python main.py data.xlsx -s Sheet1

# 预览转换结果
uv run python main.py data.csv --preview

# 生成数组格式
uv run python main.py data.csv --index-based

# 使用数字索引而非列名
uv run python main.py data.csv --no-keys

# 嵌套结构模式（支持多级表头）
uv run python main.py convert nested_data.csv --nested

# 使用飞书在线表格
uv run python main.py convert "https://example.feishu.cn/sheets/shtcnxxxxxx" -o output.lua \
  --feishu-app-id your_app_id \
  --feishu-app-secret your_app_secret \
  -t feishu_data

# 使用配置文件管理飞书应用
uv run python main.py convert "https://example.feishu.cn/sheets/shtcnxxxxxx" \
  --config-name myapp \
  -o output.lua

# 查看可用配置
uv run python main.py list-configs
```

## 飞书配置管理

### 配置文件格式

工具支持通过JSON配置文件管理多个飞书应用的配置。默认配置文件为 `feishu_configs.json`：

```json
{
  "default": {
    "name": "默认配置",
    "app_id": "",
    "app_secret": "",
    "description": "默认的飞书应用配置"
  },
  "test": {
    "name": "测试环境",
    "app_id": "your_test_app_id",
    "app_secret": "your_test_app_secret",
    "description": "测试环境的飞书应用配置"
  }
}
```

### 配置文件字段说明

- `name`: 配置的显示名称
- `app_id`: 飞书应用的App ID
- `app_secret`: 飞书应用的App Secret
- `description`: 配置的描述信息

### 使用配置文件

```bash
# 使用指定配置
uv run python main.py convert "feishu_url" --config-name company

# 使用自定义配置文件
uv run python main.py convert "feishu_url" --config-file my_configs.json --config-name prod

# 查看所有可用配置
uv run python main.py list-configs

# 查看指定配置文件中的配置
uv run python main.py list-configs --config-file my_configs.json
```

### 命令行参数

- `-o, --output`: 输出文件路径
- `-t, --table-name`: Lua表名 (默认: data)
- `-s, --sheet`: Excel工作表名称
- `--no-keys`: 不使用列名作为键，使用数字索引
- `--index-based`: 生成基于索引的数组格式
- `--nested`: 启用嵌套结构解析模式
- `--preview`: 预览转换结果而不保存文件

## 转换示例

### 输入 (CSV)
```csv
id,name,level,health,damage,type
1,火焰法师,25,1200,85,魔法师
2,钢铁战士,30,1800,120,战士
```

### 输出 (Lua - 键值对格式)
```lua
-- 自动生成的Lua表，共 2 行数据
local data = {
    {
        id = 1,
        name = "火焰法师",
        level = 25,
        health = 1200,
        damage = 85,
        type = "魔法师",
    },
    {
        id = 2,
        name = "钢铁战士",
        level = 30,
        health = 1800,
        damage = 120,
        type = "战士",
    },
}

return data
```

### 输出 (Lua - 数组格式)
```lua
-- 自动生成的Lua表，共 2 行数据
local data = {
    {1, "火焰法师", 25, 1200, 85, "魔法师"},
    {2, "钢铁战士", 30, 1800, 120, "战士"},
}

return data
```

### 嵌套结构示例

对于包含嵌套数据的表格，使用 `--nested` 选项：

#### 输入 (CSV - 嵌套结构)
```csv
id,group_items,,,
1001,item_type,id,weight,num
,Equip,1,100,1
,Equip,2,100,1
1002,item_type,id,weight,num
,Material,10,50,5
```

表格结构说明：
- 第一行是主列名 (`id`) 和嵌套字段名 (`group_items`)
- 每个主记录的第一行包含主字段值和嵌套子表的列名
- 后续行是嵌套数据（主字段列为空）

#### 输出 (Lua - 嵌套格式)
```lua
-- 自动生成的Lua表，共 2 行数据
local data = {
    {
        id = 1001,
        group_items = {
            {
                item_type = "Equip",
                id = 1,
                weight = 100,
                num = 1,
            },
            {
                item_type = "Equip",
                id = 2,
                weight = 100,
                num = 1,
            },
        },
    },
    {
        id = 1002,
        group_items = {
            item_type = "Material",
            id = 10,
            weight = 50,
            num = 5,
        },
    },
}

return data
```

注意：当嵌套字段只有一个元素时，会直接输出为对象而非数组。

## 项目结构

```
pytool1/
├── main.py              # 命令行工具主程序
├── gui.py               # GUI界面程序
├── run_gui.py           # GUI启动脚本
├── feishu_api.py        # 飞书API接口模块
├── feishu_configs.json  # 飞书应用配置文件
├── pyproject.toml       # 项目配置和依赖
├── example_data.csv     # 示例数据文件
├── example_data.lua     # 示例输出文件
└── README.md            # 项目说明
```

## 开发环境

- Python 3.13+
- 主要依赖:
  - pandas: 数据处理
  - openpyxl: Excel文件支持
  - click: 命令行界面
  - tkinter: GUI界面 (Python内置)

## 许可证

MIT License