#!/usr/bin/env python3
"""
表格到Lua转换工具
支持CSV和Excel文件转换为Lua表格式
"""

import os
import sys
import json
import pandas as pd
import click
from pathlib import Path
from typing import Any, Dict, List, Union
from feishu_api import FeishuAPI, FeishuConfig, FeishuAPIError, parse_spreadsheet_url


class TableToLuaConverter:
    """表格到Lua转换器"""
    
    def __init__(self, feishu_config: FeishuConfig = None):
        self.supported_formats = ['.csv', '.xlsx', '.xls']
        self.feishu_config = feishu_config
        self.feishu_api = FeishuAPI(feishu_config) if feishu_config else None
    
    def _is_valid_value(self, val) -> bool:
        """安全检查值是否有效（非空非NaN）"""
        try:
            if val is None:
                return False
            if isinstance(val, pd.Series):
                return False  # Series 不是有效的单个值
            return bool(pd.notna(val))
        except (ValueError, TypeError):
            return False
    
    def _looks_like_column_name(self, value: str) -> bool:
        """检查一个字符串是否看起来像列名
        
        列名的特征：
        1. 包含下划线（如 reward_type, item_id）
        2. 或者是全小写的蛇形命名
        3. 排除常见的单词数据值
        """
        if not value:
            return False
        
        # 常见的数据值，不应该被认为是列名
        common_data_values = {
            'none', 'null', 'true', 'false', 'yes', 'no',
            'gold', 'silver', 'item', 'equip', 'material', 'eco',
            'special', 'normal', 'rare', 'epic', 'legendary',
            'kill', 'collect', 'talk', 'visit', 'buy', 'sell',
            'success', 'failed', 'pending', 'active', 'inactive',
        }
        
        if value.lower() in common_data_values:
            return False
        
        # 如果包含下划线，很可能是列名（如 reward_type）
        if '_' in value:
            cleaned = value.replace('_', '')
            if cleaned.isalnum():
                return True
        
        # 如果是纯字母且长度较短，不太可能是列名
        # 除非包含下划线
        cleaned = value.replace('_', '').replace('-', '')
        if cleaned.isalpha() and len(value) <= 6:
            return False
            
        # 其他情况：字母数字下划线组合且不以数字开头
        if cleaned.isalnum() and not value[0].isdigit():
            return '_' in value  # 只有包含下划线才认为是列名
        
        return False
    
    def detect_nested_structure(self, df: pd.DataFrame) -> Dict[str, Any]:
        """
        检测表格中的嵌套结构
        
        嵌套结构的特征:
        - 第一行可能包含主字段名和嵌套表名
        - 嵌套表名下方的行包含子表的列名
        - 数据行中，主字段只在第一行有值，嵌套表的数据在多行中
        
        返回结构信息字典
        """
        if df.empty or len(df) < 2:
            return {'is_nested': False}
        
        columns = df.columns.tolist()
        
        # 检查第一行是否有子表头（即某些列的第一行是列名）
        first_row = df.iloc[0]
        
        # 寻找可能的嵌套区域
        nested_groups = {}
        current_group = None
        group_start_col = None
        
        for i, col in enumerate(columns):
            col_str = str(col).strip()
            first_val = first_row.iloc[i] if i < len(first_row) else None
            
            # 检查是否为嵌套表的开始（列名看起来像是一个组名）
            # 判断条件：第一行的值看起来像是列名（非空字符串，不是数字）
            if not isinstance(first_val, pd.Series) and pd.notna(first_val) and isinstance(first_val, str) and first_val.strip():
                first_val_str = first_val.strip()
                # 检查是否像是一个子列名
                if first_val_str.replace('_', '').isalpha() or first_val_str.replace('_', '').isalnum():
                    if current_group is None:
                        current_group = col_str
                        group_start_col = i
                        nested_groups[current_group] = {
                            'start_col': i,
                            'end_col': i,
                            'sub_columns': [first_val_str]
                        }
                    elif current_group == col_str or (col_str == '' and current_group):
                        # 继续当前嵌套组
                        nested_groups[current_group]['end_col'] = i
                        nested_groups[current_group]['sub_columns'].append(first_val_str)
                else:
                    current_group = None
            elif current_group and (col_str == '' or col_str == current_group):
                # 空列名，可能是嵌套组的延续
                if not isinstance(first_val, pd.Series) and pd.notna(first_val) and isinstance(first_val, str) and first_val.strip():
                    first_val_str = first_val.strip()
                    nested_groups[current_group]['end_col'] = i
                    nested_groups[current_group]['sub_columns'].append(first_val_str)
                else:
                    current_group = None
            else:
                current_group = None
        
        if nested_groups:
            return {'is_nested': True, 'nested_groups': nested_groups}
        
        return {'is_nested': False}
    
    def parse_nested_dataframe(self, df: pd.DataFrame) -> List[Dict[str, Any]]:
        """
        解析包含嵌套结构的DataFrame
        
        表格格式示例:
        | id   | group_items |        |        |     |
        | 1001 | item_type   | id     | weight | num |
        |      | Equip       | 1      | 100    | 1   |
        |      | Equip       | 2      | 100    | 1   |
        
        返回解析后的嵌套数据列表
        """
        if df.empty:
            return []
        
        result = []
        columns = df.columns.tolist()
        
        # 分析表头结构
        # 查找主字段和嵌套字段
        main_fields = []  # 主字段索引列表 [(字段名, 列索引)]
        nested_fields = {}  # 嵌套字段 {字段名: {'cols': [列索引], 'sub_headers': [子列名]}}
        
        # 第一行包含子表头信息
        first_row = df.iloc[0] if len(df) > 0 else None
        
        # 辅助函数：检查列名是否为空
        def is_empty_column_name(col_raw):
            if col_raw is None:
                return True
            col = str(col_raw).strip()
            return (
                col == '' or 
                col == 'None' or 
                col.startswith('Unnamed:') or
                col.startswith('None.')  # 处理 pandas 自动重命名的 None.1, None.2 等
            )
        
        # 检测嵌套字段的逻辑:
        # 1. 如果列名不为空且后面紧跟着空列名列（Unnamed:...），则这是嵌套字段的开始
        # 2. 嵌套字段的第一行值应该看起来像列名（字符串且符合标识符格式）
        # 3. 后续的空列名列如果第一行有值，则属于同一个嵌套字段
        
        i = 0
        current_nested_name = None
        
        while i < len(columns):
            col_raw = columns[i]
            col = str(col_raw).strip() if col_raw is not None else ''
            first_val = first_row.iloc[i] if first_row is not None and i < len(first_row) else None
            
            is_empty_col = is_empty_column_name(col_raw)
            
            if is_empty_col:
                # 这是一个空列名，检查是否属于前一个嵌套字段
                if current_nested_name and self._is_valid_value(first_val):
                    first_val_str = str(first_val).strip()
                    if first_val_str:
                        # 属于当前嵌套字段
                        nested_fields[current_nested_name]['cols'].append(i)
                        nested_fields[current_nested_name]['sub_headers'].append(first_val_str)
                else:
                    # 空列名但不属于嵌套字段，重置当前嵌套
                    current_nested_name = None
                i += 1
                continue
            
            # 非空列名
            # 关键改进：只有当后面紧跟着空列名列时，才判断为嵌套字段的开始
            # 先向前看检查下一列是否为空列名
            next_col_is_empty = False
            if i + 1 < len(columns):
                next_col_is_empty = is_empty_column_name(columns[i + 1])
            
            # 检查第一行的值是否像列名（表示这是嵌套字段的开始）
            # 必须同时满足：1. 第一行值像列名  2. 下一列是空列名
            if (next_col_is_empty and 
                not isinstance(first_val, pd.Series) and 
                self._is_valid_value(first_val) and 
                isinstance(first_val, str) and first_val.strip()):
                first_val_str = first_val.strip()
                # 检查是否像一个列名（字母数字下划线组合）
                if self._looks_like_column_name(first_val_str):
                    # 这是一个嵌套字段
                    current_nested_name = col
                    nested_fields[col] = {
                        'cols': [i],
                        'sub_headers': [first_val_str],
                        'start_col': i
                    }
                    i += 1
                    continue
            
            # 这是一个主字段
            current_nested_name = None
            main_fields.append((col, i))
            i += 1
        
        # 如果没有嵌套字段，返回空（使用普通解析）
        if not nested_fields:
            return None
        
        # 解析数据行
        # 逻辑：
        # - 第一行（索引0）包含嵌套字段的子表头，这些已经在上面解析了
        # - 从第一行开始遍历，找到主字段有值的行作为新记录的开始
        # - 如果主字段有值的行，嵌套列的值是子表头（第一个记录）或数据（后续记录）
        # - 需要检测每个记录的第一行是否是子表头行
        
        current_record = None
        current_sub_headers = {}  # 当前记录的嵌套字段子表头
        
        for row_idx in range(len(df)):
            row = df.iloc[row_idx]
            
            # 检查是否是新记录（主字段有值）
            is_new_record = False
            main_values = {}
            for field_name, col_idx in main_fields:
                val = row.iloc[col_idx]
                if self._is_valid_value(val) and str(val).strip():
                    is_new_record = True
                    main_values[field_name] = val
            
            if is_new_record:
                # 保存之前的记录
                if current_record is not None:
                    result.append(current_record)
                
                # 创建新记录
                current_record = main_values.copy()
                
                # 初始化嵌套字段
                for nested_name in nested_fields:
                    current_record[nested_name] = []
                
                # 检查这一行的嵌套列是子表头还是数据
                # 如果是子表头（看起来像列名），则更新当前记录的子表头
                # 否则作为数据处理
                for nested_name, nested_info in nested_fields.items():
                    first_nested_val = row.iloc[nested_info['cols'][0]]
                    if not isinstance(first_nested_val, pd.Series) and self._is_valid_value(first_nested_val) and isinstance(first_nested_val, str):
                        if self._looks_like_column_name(first_nested_val.strip()):
                            # 这是子表头行，更新子表头
                            new_sub_headers = []
                            for col_idx in nested_info['cols']:
                                val = row.iloc[col_idx]
                                if self._is_valid_value(val):
                                    new_sub_headers.append(str(val).strip())
                                else:
                                    new_sub_headers.append(nested_info['sub_headers'][len(new_sub_headers)] if len(new_sub_headers) < len(nested_info['sub_headers']) else '')
                            current_sub_headers[nested_name] = new_sub_headers
                        else:
                            # 这是数据行
                            current_sub_headers[nested_name] = nested_info['sub_headers']
                            # 添加数据
                            nested_item = {}
                            has_data = False
                            sub_headers = current_sub_headers.get(nested_name, nested_info['sub_headers'])
                            for idx, col_idx in enumerate(nested_info['cols']):
                                sub_header = sub_headers[idx] if idx < len(sub_headers) else f'field_{idx}'
                                val = row.iloc[col_idx]
                                if self._is_valid_value(val):
                                    nested_item[sub_header] = val
                                    has_data = True
                            if has_data:
                                current_record[nested_name].append(nested_item)
                    else:
                        current_sub_headers[nested_name] = nested_info['sub_headers']
            else:
                # 继续添加嵌套数据到当前记录
                if current_record is not None:
                    for nested_name, nested_info in nested_fields.items():
                        nested_item = {}
                        has_data = False
                        sub_headers = current_sub_headers.get(nested_name, nested_info['sub_headers'])
                        
                        for idx, col_idx in enumerate(nested_info['cols']):
                            sub_header = sub_headers[idx] if idx < len(sub_headers) else f'field_{idx}'
                            val = row.iloc[col_idx]
                            if self._is_valid_value(val):
                                nested_item[sub_header] = val
                                has_data = True
                        
                        if has_data:
                            current_record[nested_name].append(nested_item)
        
        # 保存最后一条记录
        if current_record is not None:
            result.append(current_record)
        
        return result
    
    def nested_data_to_lua_table(self, data: List[Dict[str, Any]], table_name: str = "data", 
                                  indent: int = 0) -> str:
        """将嵌套数据结构转换为Lua表格式"""
        lua_lines = []
        base_indent = "    " * indent
        
        if indent == 0:
            lua_lines.append(f"-- 自动生成的Lua表，共 {len(data)} 行数据")
            lua_lines.append(f"local {table_name} = {{")
        
        for item in data:
            lua_lines.append(f"{base_indent}    {{")
            for key, value in item.items():
                clean_key = str(key).replace(' ', '_').replace('-', '_')
                
                if isinstance(value, list):
                    # 嵌套数组
                    if len(value) == 0:
                        lua_lines.append(f"{base_indent}        {clean_key} = {{}},")
                    elif len(value) == 1:
                        # 单个元素，直接作为对象
                        lua_lines.append(f"{base_indent}        {clean_key} = {{")
                        for sub_key, sub_val in value[0].items():
                            sub_clean_key = str(sub_key).replace(' ', '_').replace('-', '_')
                            lua_value = self.convert_value_to_lua(sub_val)
                            lua_lines.append(f"{base_indent}            {sub_clean_key} = {lua_value},")
                        lua_lines.append(f"{base_indent}        }},")
                    else:
                        # 多个元素，作为数组
                        lua_lines.append(f"{base_indent}        {clean_key} = {{")
                        for sub_item in value:
                            lua_lines.append(f"{base_indent}            {{")
                            for sub_key, sub_val in sub_item.items():
                                sub_clean_key = str(sub_key).replace(' ', '_').replace('-', '_')
                                lua_value = self.convert_value_to_lua(sub_val)
                                lua_lines.append(f"{base_indent}                {sub_clean_key} = {lua_value},")
                            lua_lines.append(f"{base_indent}            }},")
                        lua_lines.append(f"{base_indent}        }},")
                else:
                    lua_value = self.convert_value_to_lua(value)
                    if clean_key.isidentifier() and not clean_key[0].isdigit():
                        lua_lines.append(f"{base_indent}        {clean_key} = {lua_value},")
                    else:
                        lua_lines.append(f'{base_indent}        ["{clean_key}"] = {lua_value},')
            
            lua_lines.append(f"{base_indent}    }},")
        
        if indent == 0:
            lua_lines.append("}")
            lua_lines.append("")
            lua_lines.append(f"return {table_name}")
        
        return '\n'.join(lua_lines)
    
    def read_table(self, file_path: str, sheet_name: str = None) -> pd.DataFrame:
        """读取表格文件或飞书在线表格"""
        # 检查是否为飞书表格URL
        if file_path.startswith('http') and 'feishu.cn' in file_path:
            return self.read_feishu_table(file_path, sheet_name)
        
        file_path = Path(file_path)
        
        if not file_path.exists():
            raise FileNotFoundError(f"文件不存在: {file_path}")
        
        file_ext = file_path.suffix.lower()
        
        if file_ext not in self.supported_formats:
            raise ValueError(f"不支持的文件格式: {file_ext}. 支持的格式: {', '.join(self.supported_formats)}")
        
        try:
            if file_ext == '.csv':
                # 尝试不同的编码
                # 使用 keep_default_na=False 保留 "None" 等字符串值不被解析为 NaN
                # 只把空字符串视为 NaN
                for encoding in ['utf-8', 'gbk', 'gb2312', 'utf-8-sig']:
                    try:
                        df = pd.read_csv(file_path, encoding=encoding, keep_default_na=False, na_values=[''])
                        break
                    except UnicodeDecodeError:
                        continue
                else:
                    raise ValueError("无法读取CSV文件，请检查文件编码")
            else:
                # Excel文件
                if sheet_name:
                    df = pd.read_excel(file_path, sheet_name=sheet_name)
                else:
                    df = pd.read_excel(file_path)
            
            return df
        except Exception as e:
            raise ValueError(f"读取文件失败: {str(e)}")
    
    def read_feishu_table(self, url_or_token: str, sheet_id: str = None, range_spec: str = None) -> pd.DataFrame:
        """读取飞书在线表格"""
        if not self.feishu_api:
            raise ValueError("未配置飞书API，无法读取飞书表格")
        
        # 从URL中提取token
        if url_or_token.startswith('http'):
            spreadsheet_token = parse_spreadsheet_url(url_or_token)
            if not spreadsheet_token:
                raise ValueError("无法从URL中提取表格token")
        else:
            spreadsheet_token = url_or_token
        
        try:
            return self.feishu_api.get_sheet_data_as_dataframe(spreadsheet_token, sheet_id, range_spec)
        except FeishuAPIError as e:
            raise ValueError(f"读取飞书表格失败: {str(e)}")
    
    def convert_value_to_lua(self, value: Any) -> str:
        """将Python值转换为Lua格式"""
        if pd.isna(value):
            return "nil"
        elif isinstance(value, bool):
            return "true" if value else "false"
        elif isinstance(value, (int, float)):
            if isinstance(value, float):
                s = str(value)
                if 'e' in s or 'E' in s:
                    return s
                if value.is_integer():
                    return str(int(value))
            return str(value)
        elif isinstance(value, str):
            import re
            s = value.strip()
            if re.fullmatch(r"[+-]?(?:\d+\.?\d*|\.?\d+)(?:[eE][+-]?\d+)?", s):
                return s
            # 转义特殊字符
            escaped = value.replace('\\', '\\\\').replace('"', '\\"').replace('\n', '\\n').replace('\r', '\\r')
            return f'"{escaped}"'
        else:
            # 其他类型转为字符串
            escaped = str(value).replace('\\', '\\\\').replace('"', '\\"').replace('\n', '\\n').replace('\r', '\\r')
            return f'"{escaped}"'
    
    def dataframe_to_lua_table(self, df: pd.DataFrame, table_name: str = "data", 
                              use_first_row_as_keys: bool = True, 
                              index_based: bool = False,
                              nested_mode: bool = False) -> str:
        """将DataFrame转换为Lua表格式"""
        
        # 如果启用嵌套模式，尝试解析嵌套结构
        if nested_mode:
            nested_data = self.parse_nested_dataframe(df)
            if nested_data is not None:
                return self.nested_data_to_lua_table(nested_data, table_name)
        
        lua_lines = []
        
        # 表头注释
        lua_lines.append(f"-- 自动生成的Lua表，共 {len(df)} 行数据")
        lua_lines.append(f"local {table_name} = {{")
        
        if index_based:
            # 基于索引的数组格式
            for idx, row in df.iterrows():
                row_values = []
                for col in df.columns:
                    lua_value = self.convert_value_to_lua(row[col])
                    row_values.append(lua_value)
                
                lua_lines.append(f"    {{{', '.join(row_values)}}},")
        
        elif use_first_row_as_keys:
            # 使用列名作为键的对象格式
            for idx, row in df.iterrows():
                lua_lines.append("    {")
                for col in df.columns:
                    lua_value = self.convert_value_to_lua(row[col])
                    # 清理列名作为Lua键
                    clean_key = str(col).replace(' ', '_').replace('-', '_')
                    if clean_key.isidentifier() and not clean_key[0].isdigit():
                        lua_lines.append(f"        {clean_key} = {lua_value},")
                    else:
                        lua_lines.append(f'        ["{clean_key}"] = {lua_value},')
                lua_lines.append("    },")
        else:
            # 数字索引格式，但保留列结构
            for idx, row in df.iterrows():
                lua_lines.append("    {")
                for i, col in enumerate(df.columns, 1):
                    lua_value = self.convert_value_to_lua(row[col])
                    lua_lines.append(f"        [{i}] = {lua_value},")
                lua_lines.append("    },")
        
        lua_lines.append("}")
        lua_lines.append("")
        lua_lines.append(f"return {table_name}")
        
        return '\n'.join(lua_lines)
    
    def convert_file(self, input_file: str, output_file: str = None, 
                    table_name: str = "data", sheet_name: str = None,
                    use_first_row_as_keys: bool = True, 
                    index_based: bool = False,
                    nested_mode: bool = False) -> str:
        """转换文件"""
        # 读取表格
        df = self.read_table(input_file, sheet_name)
        
        # 转换为Lua
        lua_content = self.dataframe_to_lua_table(
            df, table_name, use_first_row_as_keys, index_based, nested_mode
        )
        
        # 输出文件路径
        if not output_file:
            input_path = Path(input_file)
            output_file = input_path.with_suffix('.lua')
        
        # 写入文件
        with open(output_file, 'w', encoding='utf-8') as f:
            f.write(lua_content)
        
        return output_file


def load_feishu_config(config_file: str = "feishu_configs.json", config_name: str = "default") -> Dict[str, str]:
    """从JSON配置文件加载飞书应用配置"""
    config_path = Path(config_file)
    if not config_path.exists():
        return {}
    
    try:
        with open(config_path, 'r', encoding='utf-8') as f:
            configs = json.load(f)
        
        if config_name in configs:
            config = configs[config_name]
            return {
                'app_id': config.get('app_id', ''),
                'app_secret': config.get('app_secret', '')
            }
        else:
            available_configs = list(configs.keys())
            click.echo(f"⚠️  配置 '{config_name}' 不存在。可用配置: {', '.join(available_configs)}")
            return {}
    except json.JSONDecodeError as e:
        click.echo(f"❌ 配置文件格式错误: {e}")
        return {}
    except Exception as e:
        click.echo(f"❌ 读取配置文件失败: {e}")
        return {}


def list_feishu_configs(config_file: str = "feishu_configs.json"):
    """列出所有可用的飞书配置"""
    config_path = Path(config_file)
    if not config_path.exists():
        click.echo(f"❌ 配置文件 {config_file} 不存在")
        return
    
    try:
        with open(config_path, 'r', encoding='utf-8') as f:
            configs = json.load(f)
        
        click.echo("📋 可用的飞书配置:")
        click.echo("-" * 50)
        for name, config in configs.items():
            app_id_masked = config.get('app_id', '')[:8] + '***' if config.get('app_id') else '未设置'
            click.echo(f"  {name}: {config.get('name', name)} - App ID: {app_id_masked}")
            if config.get('description'):
                click.echo(f"    描述: {config['description']}")
        click.echo("-" * 50)
    except Exception as e:
        click.echo(f"❌ 读取配置文件失败: {e}")


@click.group()
def cli():
    """表格到Lua转换工具"""
    pass


@cli.command()
@click.option('--config-file', default='feishu_configs.json', help='飞书配置文件路径 (默认: feishu_configs.json)')
def list_configs(config_file):
    """列出所有可用的飞书配置"""
    list_feishu_configs(config_file)


@cli.command()
@click.argument('input_file')
@click.option('-o', '--output', help='输出文件路径 (默认: 输入文件名.lua)')
@click.option('-t', '--table-name', default='data', help='Lua表名 (默认: data)')
@click.option('-s', '--sheet', help='Excel工作表名称或飞书工作表ID')
@click.option('-r', '--range', default='A:Z', help='数据范围 (默认: A:Z, 例如: A:Z 或 A1:C100)')
@click.option('--no-keys', is_flag=True, help='不使用列名作为键，使用数字索引')
@click.option('--index-based', is_flag=True, help='生成基于索引的数组格式')
@click.option('--nested', is_flag=True, help='启用嵌套结构解析模式')
@click.option('--preview', is_flag=True, help='预览转换结果而不保存文件')
@click.option('--feishu-app-id', help='飞书应用ID (用于读取飞书表格)')
@click.option('--feishu-app-secret', help='飞书应用密钥 (用于读取飞书表格)')
@click.option('--config-file', default='feishu_configs.json', help='飞书配置文件路径 (默认: feishu_configs.json)')
@click.option('--config-name', default='default', help='使用的配置名称 (默认: default)')
def convert(input_file, output, table_name, sheet, range, no_keys, index_based, nested, preview, feishu_app_id, feishu_app_secret, config_file, config_name):
    """
    表格到Lua转换工具
    
    支持的格式: CSV, Excel (.xlsx, .xls), 飞书在线表格
    
    示例:
    \b
        # 本地文件
        python main.py convert data.csv
        python main.py convert data.xlsx -s Sheet1 -t config
        
        # 嵌套结构模式
        python main.py convert nested_data.csv --nested
        
        # 飞书表格
        python main.py convert "https://sample.feishu.cn/sheets/shtcngNygNfuqhxTBf588jabcef" \\
            --feishu-app-id your_app_id --feishu-app-secret your_app_secret
            
        # 使用配置文件
        python main.py convert "https://sample.feishu.cn/sheets/shtcngNygNfuqhxTBf588jabcef" \\
            --config-name production
            
        # 列出配置
        python main.py list-configs
    """
    try:
        # 配置飞书API（优先使用命令行参数，然后使用配置文件）
        feishu_config = None
        
        # 如果命令行提供了凭据，直接使用
        if feishu_app_id and feishu_app_secret:
            feishu_config = FeishuConfig(
                app_id=feishu_app_id,
                app_secret=feishu_app_secret
            )
        else:
            # 尝试从配置文件加载
            config_data = load_feishu_config(config_file, config_name)
            if config_data.get('app_id') and config_data.get('app_secret'):
                feishu_config = FeishuConfig(
                    app_id=config_data['app_id'],
                    app_secret=config_data['app_secret']
                )
                click.echo(f"📋 使用配置: {config_name}")
        
        converter = TableToLuaConverter(feishu_config)
        
        if preview:
            # 预览模式
            if input_file.startswith('http') or (feishu_app_id and feishu_app_secret):
                # 飞书表格
                df = converter.read_feishu_table(input_file, sheet, range)
            else:
                # 本地文件
                df = converter.read_table(input_file, sheet)
            lua_content = converter.dataframe_to_lua_table(
                df, table_name, not no_keys, index_based, nested
            )
            click.echo("预览转换结果:")
            click.echo("-" * 50)
            click.echo(lua_content[:1000] + ("..." if len(lua_content) > 1000 else ""))
        else:
            # 转换并保存
            if input_file.startswith('http') or (feishu_app_id and feishu_app_secret):
                # 飞书表格转换
                df = converter.read_feishu_table(input_file, sheet, range)
                if not output:
                    output = f"{table_name}.lua"
                lua_content = converter.dataframe_to_lua_table(
                    df, table_name, not no_keys, index_based, nested
                )
                with open(output, 'w', encoding='utf-8') as f:
                    f.write(lua_content)
                output_file = output
            else:
                # 本地文件转换
                output_file = converter.convert_file(
                    input_file, output, table_name, sheet, not no_keys, index_based, nested
                )
            click.echo(f"✅ 转换完成!")
            click.echo(f"📁 输入文件: {input_file}")
            click.echo(f"📄 输出文件: {output_file}")
            
            # 显示文件信息
            if input_file.startswith('http') or (feishu_app_id and feishu_app_secret):
                df = converter.read_feishu_table(input_file, sheet, range)
            else:
                df = converter.read_table(input_file, sheet)
            click.echo(f"📊 数据行数: {len(df)}")
            click.echo(f"📋 数据列数: {len(df.columns)}")
            click.echo(f"🏷️  列名: {', '.join(df.columns.astype(str))}")
    
    except Exception as e:
        click.echo(f"❌ 错误: {str(e)}", err=True)
        sys.exit(1)


if __name__ == "__main__":
    cli()
