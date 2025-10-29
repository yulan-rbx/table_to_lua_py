#!/usr/bin/env python3
"""
飞书在线表格功能使用示例
演示如何使用本工具读取飞书在线表格并转换为Lua格式
"""

from main import TableToLuaConverter
from feishu_api import FeishuConfig

def example_command_line_usage():
    """命令行使用示例"""
    print("=== 命令行使用示例 ===")
    print("1. 基本用法:")
    print('python main.py "https://example.feishu.cn/sheets/shtcnxxxxxx" output.lua \\')
    print('  --feishu-app-id your_app_id \\')
    print('  --feishu-app-secret your_app_secret \\')
    print('  --table-name my_data')
    print()
    
    print("2. 指定工作表:")
    print('python main.py "https://example.feishu.cn/sheets/shtcnxxxxxx" output.lua \\')
    print('  --feishu-app-id your_app_id \\')
    print('  --feishu-app-secret your_app_secret \\')
    print('  --sheet "工作表1" \\')
    print('  --table-name sheet1_data')
    print()

def example_programmatic_usage():
    """编程方式使用示例"""
    print("=== 编程方式使用示例 ===")
    
    # 配置飞书API
    feishu_config = FeishuConfig(
        app_id="your_app_id_here",
        app_secret="your_app_secret_here"
    )
    
    # 创建转换器
    converter = TableToLuaConverter(feishu_config=feishu_config)
    
    # 飞书表格URL
    feishu_url = "https://example.feishu.cn/sheets/shtcnxxxxxx"
    
    try:
        # 读取数据
        print("正在读取飞书表格数据...")
        df = converter.read_table(feishu_url)
        print(f"读取到 {len(df)} 行，{len(df.columns)} 列数据")
        
        # 转换为Lua格式
        lua_content = converter.dataframe_to_lua_table(
            df, 
            table_name="feishu_data",
            use_keys=True,  # 使用列名作为键
            index_based=False
        )
        
        # 保存到文件
        with open("feishu_output.lua", "w", encoding="utf-8") as f:
            f.write(lua_content)
        
        print("转换完成！输出文件: feishu_output.lua")
        
    except Exception as e:
        print(f"转换失败: {e}")

def example_gui_usage():
    """GUI使用示例说明"""
    print("=== GUI使用示例 ===")
    print("1. 运行GUI: python gui.py")
    print("2. 选择数据源: 飞书在线表格")
    print("3. 填写飞书配置:")
    print("   - App ID: 你的应用ID")
    print("   - App Secret: 你的应用密钥")
    print("   - 表格URL: https://example.feishu.cn/sheets/shtcnxxxxxx")
    print("4. 点击'测试连接'验证配置")
    print("5. 设置输出选项并预览")
    print("6. 点击'转换'完成操作")
    print()

def main():
    """主函数"""
    print("飞书在线表格功能使用示例")
    print("=" * 50)
    
    example_command_line_usage()
    example_gui_usage()
    
    print("注意事项:")
    print("1. 需要在飞书开放平台创建应用并获取App ID和App Secret")
    print("2. 确保应用有读取表格的权限")
    print("3. 表格URL支持sheets和base两种格式")
    print("4. 建议先使用测试功能验证配置是否正确")
    
    # 如果用户想要运行编程示例，取消下面的注释
    # example_programmatic_usage()

if __name__ == "__main__":
    main()