#!/usr/bin/env python3
"""
飞书API功能测试脚本
用于测试飞书在线表格的读取功能
"""

import sys
import os
from feishu_api import FeishuAPI, FeishuConfig, parse_spreadsheet_url, validate_feishu_config

def test_config_validation():
    """测试配置验证功能"""
    print("=== 测试配置验证 ===")
    
    # 测试空配置
    empty_config = FeishuConfig("", "")
    print(f"空配置验证: {validate_feishu_config(empty_config)}")
    
    # 测试部分配置
    partial_config = FeishuConfig("test_app_id", "")
    print(f"部分配置验证: {validate_feishu_config(partial_config)}")
    
    # 测试完整配置
    full_config = FeishuConfig("test_app_id", "test_secret")
    print(f"完整配置验证: {validate_feishu_config(full_config)}")
    print()

def test_url_parsing():
    """测试URL解析功能"""
    print("=== 测试URL解析 ===")
    
    test_urls = [
        "https://example.feishu.cn/sheets/shtcnxxxxxx",
        "https://example.feishu.cn/base/bascnxxxxxx",
        "https://invalid-url.com/test",
        "not-a-url-at-all"
    ]
    
    for url in test_urls:
        try:
            token = parse_spreadsheet_url(url)
            print(f"URL: {url} -> Token: {token}")
        except ValueError as e:
            print(f"URL: {url} -> 错误: {e}")
    print()

def test_api_initialization():
    """测试API初始化"""
    print("=== 测试API初始化 ===")
    
    try:
        config = FeishuConfig("test_app_id", "test_secret")
        api = FeishuAPI(config)
        print(f"API初始化成功: {api.config.app_id}")
        print(f"Base URL: {api.config.base_url}")
    except Exception as e:
        print(f"API初始化失败: {e}")
    print()

def test_with_real_credentials():
    """使用真实凭据测试（如果提供）"""
    print("=== 真实凭据测试 ===")
    
    app_id = input("请输入飞书App ID (回车跳过): ").strip()
    if not app_id:
        print("跳过真实凭据测试")
        return
    
    app_secret = input("请输入飞书App Secret: ").strip()
    if not app_secret:
        print("App Secret不能为空，跳过测试")
        return
    
    spreadsheet_url = input("请输入飞书表格URL (回车跳过): ").strip()
    
    try:
        config = FeishuConfig(app_id, app_secret)
        api = FeishuAPI(config)
        
        # 测试获取访问令牌
        print("正在获取访问令牌...")
        token = api._get_tenant_access_token()
        print(f"访问令牌获取成功: {token[:20]}...")
        
        if spreadsheet_url:
            # 测试获取表格信息
            print("正在获取表格信息...")
            spreadsheet_token = parse_spreadsheet_url(spreadsheet_url)
            info = api.get_spreadsheet_info(spreadsheet_token)
            print(f"表格标题: {info.get('title', 'N/A')}")
            
            # 测试获取工作表列表
            print("正在获取工作表列表...")
            sheets = api.get_sheets(spreadsheet_token)
            print(f"工作表数量: {len(sheets)}")
            for sheet in sheets[:3]:  # 只显示前3个
                print(f"  - {sheet.get('title', 'N/A')} (ID: {sheet.get('sheet_id', 'N/A')})")
            
            if sheets:
                # 测试读取数据
                sheet_id = sheets[0].get('sheet_id')
                print(f"正在读取工作表数据 (ID: {sheet_id})...")
                # 构建正确的range_spec格式：sheet_id!A1:C10
                range_spec = f"{sheet_id}!A1:C10"
                data = api.read_range(spreadsheet_token, range_spec)
                print(f"读取到 {len(data)} 行数据")
                if data:
                    print("前几行数据:")
                    for i, row in enumerate(data[:3]):
                        print(f"  行 {i+1}: {row}")
        
    except Exception as e:
        print(f"测试失败: {e}")
        import traceback
        traceback.print_exc()

def main():
    """主测试函数"""
    print("飞书API功能测试")
    print("=" * 50)
    
    test_config_validation()
    test_url_parsing()
    test_api_initialization()
    test_with_real_credentials()
    
    print("测试完成!")

if __name__ == "__main__":
    main()