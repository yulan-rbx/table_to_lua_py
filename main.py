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
                for encoding in ['utf-8', 'gbk', 'gb2312', 'utf-8-sig']:
                    try:
                        df = pd.read_csv(file_path, encoding=encoding)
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
            # 如果Python表示形式为科学计数法，则直接使用该表示
            if isinstance(value, float):
                s = str(value)
                if 'e' in s or 'E' in s:
                    return s
                if value.is_integer():
                    return str(int(value))
            return str(value)
        elif isinstance(value, str):
            # 保留科学计数法形式的数字为Lua数值字面量（不加引号）
            import re
            s = value.strip()
            if re.fullmatch(r"[+-]?(?:\d+\.?\d*|\d*\.?\d+)[eE][+-]?\d+", s):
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
                              index_based: bool = False) -> str:
        """将DataFrame转换为Lua表格式"""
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
                    index_based: bool = False) -> str:
        """转换文件"""
        # 读取表格
        df = self.read_table(input_file, sheet_name)
        
        # 转换为Lua
        lua_content = self.dataframe_to_lua_table(
            df, table_name, use_first_row_as_keys, index_based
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
@click.option('--preview', is_flag=True, help='预览转换结果而不保存文件')
@click.option('--feishu-app-id', help='飞书应用ID (用于读取飞书表格)')
@click.option('--feishu-app-secret', help='飞书应用密钥 (用于读取飞书表格)')
@click.option('--config-file', default='feishu_configs.json', help='飞书配置文件路径 (默认: feishu_configs.json)')
@click.option('--config-name', default='default', help='使用的配置名称 (默认: default)')
def convert(input_file, output, table_name, sheet, range, no_keys, index_based, preview, feishu_app_id, feishu_app_secret, config_file, config_name):
    """
    表格到Lua转换工具
    
    支持的格式: CSV, Excel (.xlsx, .xls), 飞书在线表格
    
    示例:
    \b
        # 本地文件
        python main.py convert data.csv
        python main.py convert data.xlsx -s Sheet1 -t config
        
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
                df, table_name, not no_keys, index_based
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
                    df, table_name, not no_keys, index_based
                )
                with open(output, 'w', encoding='utf-8') as f:
                    f.write(lua_content)
                output_file = output
            else:
                # 本地文件转换
                output_file = converter.convert_file(
                    input_file, output, table_name, sheet, not no_keys, index_based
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
