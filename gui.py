#!/usr/bin/env python3
"""
表格到Lua转换工具 - GUI界面
提供图形化用户界面来简化工具使用
"""

import tkinter as tk
from tkinter import ttk, filedialog, messagebox, scrolledtext
import os
import sys
import json
import threading
from pathlib import Path
from main import TableToLuaConverter, load_feishu_config, parse_nested_rules
from feishu_api import FeishuConfig, FeishuAPIError, validate_feishu_config


class TableToLuaGUI:
    """表格到Lua转换工具GUI"""
    
    def __init__(self, root):
        self.root = root
        self.converter = TableToLuaConverter()
        self.input_file = tk.StringVar()
        self.output_file = tk.StringVar()
        self.table_name = tk.StringVar(value="data")
        self.sheet_name = tk.StringVar()
        self.use_keys = tk.BooleanVar(value=True)
        self.index_based = tk.BooleanVar(value=False)
        self.nested_mode = tk.BooleanVar(value=False)
        self.nested_rules = tk.StringVar()

        # 飞书相关变量
        self.input_type = tk.StringVar(value="file")  # "file" 或 "feishu"
        self.feishu_app_id = tk.StringVar()
        self.feishu_app_secret = tk.StringVar()
        self.feishu_url = tk.StringVar()
        self.feishu_sheet_id = tk.StringVar()  # 飞书工作表ID
        self.feishu_range = tk.StringVar(value="A:Z")  # 数据范围
        
        # 配置管理相关变量
        self.config_file = tk.StringVar(value="feishu_configs.json")
        self.config_name = tk.StringVar(value="default")
        self.available_configs = []
        
        self.setup_ui()
        
    def setup_ui(self):
        """设置用户界面"""
        self.root.title("表格到Lua转换工具")
        self.root.geometry("1200x700")  # 增加宽度以适应左右布局
        self.root.resizable(True, True)
        
        # 设置样式
        style = ttk.Style()
        style.theme_use('clam')
        
        # 主框架
        main_frame = ttk.Frame(self.root, padding="10")
        main_frame.grid(row=0, column=0, sticky=(tk.W, tk.E, tk.N, tk.S))
        
        # 配置网格权重
        self.root.columnconfigure(0, weight=1)
        self.root.rowconfigure(0, weight=1)
        main_frame.columnconfigure(0, weight=1)  # 左侧列
        main_frame.columnconfigure(1, weight=1)  # 右侧列
        main_frame.rowconfigure(1, weight=1)     # 主要内容行
        
        # 标题
        title_label = ttk.Label(main_frame, text="表格到Lua转换工具", 
                               font=('Arial', 16, 'bold'))
        title_label.grid(row=0, column=0, columnspan=2, pady=(0, 20))
        
        # 创建左右两个主要区域
        # 左侧区域 - 输入和配置
        left_frame = ttk.Frame(main_frame)
        left_frame.grid(row=1, column=0, sticky=(tk.W, tk.E, tk.N, tk.S), padx=(0, 10))
        left_frame.columnconfigure(0, weight=1)
        
        # 右侧区域 - 预览和操作
        right_frame = ttk.Frame(main_frame)
        right_frame.grid(row=1, column=1, sticky=(tk.W, tk.E, tk.N, tk.S))
        right_frame.columnconfigure(0, weight=1)
        right_frame.rowconfigure(1, weight=1)  # 预览区域可扩展
        
        # 左侧内容
        self.create_file_selection_area(left_frame, 0)
        self.create_options_area(left_frame, 1)
        
        # 右侧内容
        self.create_buttons_area(right_frame, 0)
        self.create_preview_area(right_frame, 1)
        
        # 状态栏跨越整个底部
        self.create_status_bar(main_frame, 2)
        
    def create_file_selection_area(self, parent, row):
        """创建文件选择区域"""
        # 文件选择框架
        file_frame = ttk.LabelFrame(parent, text="数据源选择", padding="10")
        file_frame.grid(row=row, column=0, columnspan=3, sticky=(tk.W, tk.E), pady=(0, 10))
        file_frame.columnconfigure(1, weight=1)
        
        # 数据源类型选择
        ttk.Label(file_frame, text="数据源类型:").grid(row=0, column=0, sticky=tk.W, pady=(0, 5))
        type_frame = ttk.Frame(file_frame)
        type_frame.grid(row=0, column=1, columnspan=2, sticky=(tk.W, tk.E), pady=(0, 5))
        
        ttk.Radiobutton(type_frame, text="本地文件", variable=self.input_type, 
                       value="file", command=self.on_input_type_change).pack(side=tk.LEFT, padx=(0, 20))
        ttk.Radiobutton(type_frame, text="飞书在线表格", variable=self.input_type, 
                       value="feishu", command=self.on_input_type_change).pack(side=tk.LEFT)
        
        # 本地文件选择区域
        self.file_area = ttk.Frame(file_frame)
        self.file_area.grid(row=1, column=0, columnspan=3, sticky=(tk.W, tk.E), pady=(5, 0))
        self.file_area.columnconfigure(1, weight=1)
        
        ttk.Label(self.file_area, text="输入文件:").grid(row=0, column=0, sticky=tk.W, pady=(0, 5))
        input_entry = ttk.Entry(self.file_area, textvariable=self.input_file, width=50)
        input_entry.grid(row=0, column=1, sticky=(tk.W, tk.E), padx=(10, 5), pady=(0, 5))
        ttk.Button(self.file_area, text="浏览...", 
                  command=self.browse_input_file).grid(row=0, column=2, pady=(0, 5))
        
        # 飞书表格配置区域
        self.feishu_area = ttk.Frame(file_frame)
        self.feishu_area.grid(row=2, column=0, columnspan=3, sticky=(tk.W, tk.E), pady=(5, 0))
        self.feishu_area.columnconfigure(1, weight=1)
        
        # 配置管理区域
        config_frame = ttk.LabelFrame(self.feishu_area, text="配置管理", padding="5")
        config_frame.grid(row=0, column=0, columnspan=3, sticky=(tk.W, tk.E), pady=(0, 10))
        config_frame.columnconfigure(1, weight=1)
        
        ttk.Label(config_frame, text="配置文件:").grid(row=0, column=0, sticky=tk.W, pady=(0, 5))
        config_file_frame = ttk.Frame(config_frame)
        config_file_frame.grid(row=0, column=1, columnspan=2, sticky=(tk.W, tk.E), pady=(0, 5))
        config_file_frame.columnconfigure(0, weight=1)
        
        ttk.Entry(config_file_frame, textvariable=self.config_file, width=30).grid(
            row=0, column=0, sticky=(tk.W, tk.E), padx=(0, 5))
        ttk.Button(config_file_frame, text="浏览", 
                  command=self.browse_config_file).grid(row=0, column=1, padx=(0, 5))
        ttk.Button(config_file_frame, text="刷新", 
                  command=self.refresh_configs).grid(row=0, column=2)
        
        ttk.Label(config_frame, text="选择配置:").grid(row=1, column=0, sticky=tk.W, pady=(0, 5))
        config_select_frame = ttk.Frame(config_frame)
        config_select_frame.grid(row=1, column=1, columnspan=2, sticky=(tk.W, tk.E), pady=(0, 5))
        config_select_frame.columnconfigure(0, weight=1)
        
        self.config_combo = ttk.Combobox(config_select_frame, textvariable=self.config_name, 
                                        state="readonly", width=25)
        self.config_combo.grid(row=0, column=0, sticky=(tk.W, tk.E), padx=(0, 5))
        self.config_combo.bind('<<ComboboxSelected>>', self.on_config_selected)
        
        ttk.Button(config_select_frame, text="加载配置", 
                  command=self.load_selected_config).grid(row=0, column=1, padx=(0, 5))
        ttk.Button(config_select_frame, text="管理配置", 
                  command=self.manage_configs).grid(row=0, column=2)
        
        # 飞书应用配置
        ttk.Label(self.feishu_area, text="应用ID:").grid(row=1, column=0, sticky=tk.W, pady=(0, 5))
        ttk.Entry(self.feishu_area, textvariable=self.feishu_app_id, width=30).grid(
            row=1, column=1, sticky=(tk.W, tk.E), padx=(10, 5), pady=(0, 5))
        
        ttk.Label(self.feishu_area, text="应用密钥:").grid(row=2, column=0, sticky=tk.W, pady=(0, 5))
        ttk.Entry(self.feishu_area, textvariable=self.feishu_app_secret, show="*", width=30).grid(
            row=2, column=1, sticky=(tk.W, tk.E), padx=(10, 5), pady=(0, 5))
        
        ttk.Label(self.feishu_area, text="表格URL:").grid(row=3, column=0, sticky=tk.W, pady=(0, 5))
        ttk.Entry(self.feishu_area, textvariable=self.feishu_url, width=50).grid(
            row=3, column=1, sticky=(tk.W, tk.E), padx=(10, 5), pady=(0, 5))
        ttk.Button(self.feishu_area, text="测试连接", 
                  command=self.test_feishu_connection).grid(row=3, column=2, pady=(0, 5))
        
        # 工作表选择
        ttk.Label(self.feishu_area, text="工作表ID:").grid(row=4, column=0, sticky=tk.W, pady=(0, 5))
        sheet_frame = ttk.Frame(self.feishu_area)
        sheet_frame.grid(row=4, column=1, columnspan=2, sticky=(tk.W, tk.E), padx=(10, 0), pady=(0, 5))
        sheet_frame.columnconfigure(0, weight=1)
        
        ttk.Entry(sheet_frame, textvariable=self.feishu_sheet_id, width=30).grid(
            row=0, column=0, sticky=(tk.W, tk.E), padx=(0, 5))
        ttk.Button(sheet_frame, text="获取工作表列表", 
                  command=self.get_sheet_list).grid(row=0, column=1)
        
        # 数据范围选择
        ttk.Label(self.feishu_area, text="数据范围:").grid(row=5, column=0, sticky=tk.W, pady=(0, 5))
        range_frame = ttk.Frame(self.feishu_area)
        range_frame.grid(row=5, column=1, columnspan=2, sticky=(tk.W, tk.E), padx=(10, 0), pady=(0, 5))
        
        ttk.Entry(range_frame, textvariable=self.feishu_range, width=20).grid(
            row=0, column=0, sticky=tk.W, padx=(0, 5))
        ttk.Label(range_frame, text="(例如: A:Z 或 A1:C100)", foreground="gray").grid(
            row=0, column=1, sticky=tk.W)
        
        # 输出文件
        ttk.Label(file_frame, text="输出文件:").grid(row=3, column=0, sticky=tk.W, pady=(10, 5))
        output_entry = ttk.Entry(file_frame, textvariable=self.output_file, width=50)
        output_entry.grid(row=3, column=1, sticky=(tk.W, tk.E), padx=(10, 5), pady=(10, 5))
        ttk.Button(file_frame, text="浏览...", 
                  command=self.browse_output_file).grid(row=3, column=2, pady=(10, 5))
        
        # 提示信息
        self.tip_label = ttk.Label(file_frame, text="支持格式: CSV, Excel (.xlsx, .xls)", 
                                  foreground="gray")
        self.tip_label.grid(row=4, column=0, columnspan=3, sticky=tk.W, pady=(5, 0))
        
        # 初始化显示状态
        self.on_input_type_change()
        
        # 初始化配置
        self.refresh_configs()
        
    def create_options_area(self, parent, row):
        """创建转换选项区域"""
        options_frame = ttk.LabelFrame(parent, text="转换选项", padding="10")
        options_frame.grid(row=row, column=0, columnspan=3, sticky=(tk.W, tk.E), pady=(0, 10))
        options_frame.columnconfigure(1, weight=1)
        
        # 表名
        ttk.Label(options_frame, text="Lua表名:").grid(row=0, column=0, sticky=tk.W, pady=(0, 5))
        ttk.Entry(options_frame, textvariable=self.table_name, width=20).grid(
            row=0, column=1, sticky=tk.W, padx=(10, 0), pady=(0, 5))
        
        # Excel工作表名
        ttk.Label(options_frame, text="Excel工作表:").grid(row=0, column=2, sticky=tk.W, padx=(20, 0), pady=(0, 5))
        ttk.Entry(options_frame, textvariable=self.sheet_name, width=20).grid(
            row=0, column=3, sticky=tk.W, padx=(10, 0), pady=(0, 5))
        
        # 格式选项
        format_frame = ttk.Frame(options_frame)
        format_frame.grid(row=1, column=0, columnspan=4, sticky=(tk.W, tk.E), pady=(10, 0))
        
        ttk.Checkbutton(format_frame, text="使用列名作为键", 
                       variable=self.use_keys).grid(row=0, column=0, sticky=tk.W, padx=(0, 20))
        
        ttk.Checkbutton(format_frame, text="生成数组格式", 
                       variable=self.index_based).grid(row=0, column=1, sticky=tk.W, padx=(0, 20))
        
        ttk.Checkbutton(format_frame, text="嵌套结构模式", 
                       variable=self.nested_mode).grid(row=0, column=2, sticky=tk.W)
        
        # 嵌套规则
        ttk.Label(format_frame, text="嵌套规则:").grid(row=1, column=0, sticky=tk.W, pady=(8, 0))
        ttk.Entry(format_frame, textvariable=self.nested_rules, width=50).grid(
            row=1, column=1, columnspan=2, sticky=(tk.W, tk.E), padx=(10, 0), pady=(8, 0))

        # 说明文本
        help_text = ("• 使用列名作为键: 生成 {name = \"值\"} 格式\n"
                    "• 生成数组格式: 生成 {\"值1\", \"值2\"} 格式\n"
                    "• 嵌套结构模式: 支持多级表头的嵌套表格结构\n"
                    "• 嵌套规则(分号分隔): 列名=强制嵌套; 列名:子头1,子头2=指定子表头(首行当数据); !列名=强制平铺")
        help_label = ttk.Label(format_frame, text=help_text, foreground="gray", font=('Arial', 9))
        help_label.grid(row=2, column=0, columnspan=4, sticky=tk.W, pady=(5, 0))
        
    def create_buttons_area(self, parent, row):
        """创建操作按钮区域"""
        button_frame = ttk.LabelFrame(parent, text="操作", padding="10")
        button_frame.grid(row=row, column=0, sticky=(tk.W, tk.E), pady=(0, 10))
        
        # 按钮样式
        button_style = {'width': 12, 'padding': (10, 5)}
        
        # 使用网格布局，2x2排列
        ttk.Button(button_frame, text="预览", command=self.preview_conversion, 
                  **button_style).grid(row=0, column=0, padx=(0, 5), pady=(0, 5))
        
        ttk.Button(button_frame, text="转换", command=self.convert_file, 
                  **button_style).grid(row=0, column=1, padx=(5, 0), pady=(0, 5))
        
        ttk.Button(button_frame, text="清空", command=self.clear_all, 
                  **button_style).grid(row=1, column=0, padx=(0, 5), pady=(5, 0))
        
        ttk.Button(button_frame, text="退出", command=self.root.quit, 
                  **button_style).grid(row=1, column=1, padx=(5, 0), pady=(5, 0))
        
    def create_preview_area(self, parent, row):
        """创建预览区域"""
        preview_frame = ttk.LabelFrame(parent, text="预览结果", padding="10")
        preview_frame.grid(row=row, column=0, sticky=(tk.W, tk.E, tk.N, tk.S), pady=(0, 10))
        preview_frame.columnconfigure(0, weight=1)
        preview_frame.rowconfigure(0, weight=1)
        
        # 预览文本框
        self.preview_text = scrolledtext.ScrolledText(
            preview_frame, 
            height=20,  # 增加高度以适应右侧布局
            font=('Consolas', 10),
            wrap=tk.NONE
        )
        self.preview_text.grid(row=0, column=0, sticky=(tk.W, tk.E, tk.N, tk.S))
        
    def create_status_bar(self, parent, row):
        """创建状态栏"""
        self.status_var = tk.StringVar(value="就绪")
        status_bar = ttk.Label(parent, textvariable=self.status_var, 
                              relief=tk.SUNKEN, anchor=tk.W)
        status_bar.grid(row=row, column=0, columnspan=2, sticky=(tk.W, tk.E), pady=(5, 0))
        
    def browse_input_file(self):
        """浏览输入文件"""
        filetypes = [
            ("所有支持的文件", "*.csv;*.xlsx;*.xls"),
            ("CSV文件", "*.csv"),
            ("Excel文件", "*.xlsx;*.xls"),
            ("所有文件", "*.*")
        ]
        
        filename = filedialog.askopenfilename(
            title="选择输入文件",
            filetypes=filetypes
        )
        
        if filename:
            self.input_file.set(filename)
            # 自动设置输出文件名
            if not self.output_file.get():
                output_path = Path(filename).with_suffix('.lua')
                self.output_file.set(str(output_path))
            self.update_status("已选择输入文件")
            
    def browse_output_file(self):
        """浏览输出文件"""
        filename = filedialog.asksaveasfilename(
            title="选择输出文件",
            defaultextension=".lua",
            filetypes=[("Lua文件", "*.lua"), ("所有文件", "*.*")]
        )
        
        if filename:
            self.output_file.set(filename)
            self.update_status("已选择输出文件")
            
    def update_status(self, message):
        """更新状态栏"""
        # 如果状态栏还没有创建，则忽略状态更新
        if hasattr(self, 'status_var'):
            self.status_var.set(message)
            self.root.update_idletasks()
    
    def on_input_type_change(self):
        """输入类型改变时的处理"""
        if self.input_type.get() == "file":
            # 显示文件选择区域，隐藏飞书区域
            for widget in self.file_area.winfo_children():
                widget.grid()
            for widget in self.feishu_area.winfo_children():
                widget.grid_remove()
            self.tip_label.config(text="支持格式: CSV, Excel (.xlsx, .xls)")
        else:
            # 显示飞书区域，隐藏文件选择区域
            for widget in self.file_area.winfo_children():
                widget.grid_remove()
            for widget in self.feishu_area.winfo_children():
                widget.grid()
            self.tip_label.config(text="请配置飞书应用信息并输入表格URL")
    
    def test_feishu_connection(self):
        """测试飞书连接"""
        app_id = self.feishu_app_id.get().strip()
        app_secret = self.feishu_app_secret.get().strip()
        
        if not app_id or not app_secret:
            messagebox.showerror("错误", "请输入飞书应用ID和密钥")
            return
        
        try:
            self.update_status("正在测试飞书连接...")
            config = FeishuConfig(app_id=app_id, app_secret=app_secret)
            
            if validate_feishu_config(config):
                messagebox.showinfo("成功", "飞书连接测试成功！")
                self.update_status("飞书连接测试成功")
            else:
                messagebox.showerror("错误", "飞书连接测试失败，请检查应用ID和密钥")
                self.update_status("飞书连接测试失败")
        except Exception as e:
            messagebox.showerror("错误", f"测试连接时发生错误: {str(e)}")
            self.update_status("飞书连接测试失败")
    
    def get_sheet_list(self):
        """获取飞书表格的工作表列表"""
        app_id = self.feishu_app_id.get().strip()
        app_secret = self.feishu_app_secret.get().strip()
        url = self.feishu_url.get().strip()
        
        if not app_id or not app_secret:
            messagebox.showerror("错误", "请先输入飞书应用ID和密钥")
            return
        
        if not url:
            messagebox.showerror("错误", "请先输入飞书表格URL")
            return
        
        try:
            self.update_status("正在获取工作表列表...")
            
            # 导入必要的模块
            from feishu_api import FeishuAPI, parse_spreadsheet_url
            
            # 创建API实例
            config = FeishuConfig(app_id=app_id, app_secret=app_secret)
            api = FeishuAPI(config)
            
            # 解析URL获取token
            spreadsheet_token = parse_spreadsheet_url(url)
            if not spreadsheet_token:
                messagebox.showerror("错误", "无法从URL中提取表格token")
                return
            
            # 获取工作表列表
            sheets = api.get_sheets(spreadsheet_token)
            
            if not sheets:
                messagebox.showwarning("警告", "该表格中没有工作表")
                return
            
            # 创建工作表选择对话框
            self.show_sheet_selection_dialog(sheets)
            
        except Exception as e:
            messagebox.showerror("错误", f"获取工作表列表失败: {str(e)}")
            self.update_status("获取工作表列表失败")
    
    def show_sheet_selection_dialog(self, sheets):
        """显示工作表选择对话框"""
        dialog = tk.Toplevel(self.root)
        dialog.title("选择工作表")
        dialog.geometry("400x300")
        dialog.transient(self.root)
        dialog.grab_set()
        
        # 创建列表框
        frame = ttk.Frame(dialog, padding="10")
        frame.pack(fill=tk.BOTH, expand=True)
        
        ttk.Label(frame, text="请选择要读取的工作表:").pack(anchor=tk.W, pady=(0, 5))
        
        listbox = tk.Listbox(frame, height=10)
        listbox.pack(fill=tk.BOTH, expand=True, pady=(0, 10))
        
        # 添加工作表到列表
        for sheet in sheets:
            title = sheet.get('title', 'N/A')
            sheet_id = sheet.get('sheet_id', 'N/A')
            listbox.insert(tk.END, f"{title} (ID: {sheet_id})")
        
        # 按钮框架
        button_frame = ttk.Frame(frame)
        button_frame.pack(fill=tk.X)
        
        def on_select():
            selection = listbox.curselection()
            if selection:
                selected_sheet = sheets[selection[0]]
                self.feishu_sheet_id.set(selected_sheet.get('sheet_id', ''))
                dialog.destroy()
                self.update_status(f"已选择工作表: {selected_sheet.get('title', 'N/A')}")
            else:
                messagebox.showwarning("警告", "请选择一个工作表")
        
        def on_cancel():
            dialog.destroy()
        
        ttk.Button(button_frame, text="确定", command=on_select).pack(side=tk.RIGHT, padx=(5, 0))
        ttk.Button(button_frame, text="取消", command=on_cancel).pack(side=tk.RIGHT)
    
    def get_converter(self):
        """获取配置好的转换器"""
        if self.input_type.get() == "feishu":
            app_id = self.feishu_app_id.get().strip()
            app_secret = self.feishu_app_secret.get().strip()
            
            # 如果没有直接输入的app_id和app_secret，尝试从配置文件加载
            if not app_id or not app_secret:
                try:
                    config_data = load_feishu_config(self.config_file.get(), self.config_name.get())
                    app_id = app_id or config_data.get('app_id', '')
                    app_secret = app_secret or config_data.get('app_secret', '')
                except Exception as e:
                    self.update_status(f"加载配置失败: {str(e)}")
            
            if app_id and app_secret:
                config = FeishuConfig(app_id=app_id, app_secret=app_secret)
                return TableToLuaConverter(config)
        
        return TableToLuaConverter()
    
    def get_input_source(self):
        """获取输入源"""
        if self.input_type.get() == "feishu":
            return self.feishu_url.get().strip()
        else:
            return self.input_file.get().strip()
        
    def validate_inputs(self):
        """验证输入"""
        input_source = self.get_input_source()
        
        if not input_source:
            if self.input_type.get() == "feishu":
                messagebox.showerror("错误", "请输入飞书表格URL")
            else:
                messagebox.showerror("错误", "请选择输入文件")
            return False
        
        if self.input_type.get() == "file":
            if not os.path.exists(input_source):
                messagebox.showerror("错误", "输入文件不存在")
                return False
        else:
            # 飞书表格验证
            app_id = self.feishu_app_id.get().strip()
            app_secret = self.feishu_app_secret.get().strip()
            
            if not app_id or not app_secret:
                messagebox.showerror("错误", "请输入飞书应用ID和密钥")
                return False
            
        if not self.table_name.get().strip():
            messagebox.showerror("错误", "请输入Lua表名")
            return False
            
        return True
        
    def preview_conversion(self):
        """预览转换结果"""
        if not self.validate_inputs():
            return
            
        try:
            self.update_status("正在生成预览...")
            
            # 获取配置好的转换器
            converter = self.get_converter()
            input_source = self.get_input_source()
            
            # 读取数据
            if self.input_type.get() == "feishu":
                # 飞书表格读取
                sheet_id = self.feishu_sheet_id.get().strip() if self.feishu_sheet_id.get().strip() else None
                range_spec = self.feishu_range.get().strip() if self.feishu_range.get().strip() else None
                df = converter.read_feishu_table(input_source, sheet_id, range_spec)
            else:
                # 本地文件读取
                sheet = self.sheet_name.get().strip() if self.sheet_name.get().strip() else None
                df = converter.read_table(input_source, sheet)
            
            # 转换为Lua
            lua_content = converter.dataframe_to_lua_table(
                df, 
                self.table_name.get().strip(),
                self.use_keys.get(),
                self.index_based.get(),
                self.nested_mode.get() or bool(self.nested_rules.get().strip()),
                parse_nested_rules(self.nested_rules.get())
            )

            # 显示预览
            self.preview_text.delete(1.0, tk.END)
            self.preview_text.insert(1.0, lua_content)
            
            # 显示统计信息
            stats = f"数据行数: {len(df)}, 列数: {len(df.columns)}"
            self.update_status(f"预览完成 - {stats}")
            
        except Exception as e:
            messagebox.showerror("预览错误", f"预览失败: {str(e)}")
            self.update_status("预览失败")
            
    def convert_file(self):
        """转换文件"""
        if not self.validate_inputs():
            return
            
        if not self.output_file.get():
            messagebox.showerror("错误", "请选择输出文件")
            return
            
        try:
            self.update_status("正在转换文件...")
            
            # 获取配置好的转换器
            converter = self.get_converter()
            input_source = self.get_input_source()
            
            # 执行转换
            # 读取数据
            if self.input_type.get() == "feishu":
                # 飞书表格读取
                sheet_id = self.feishu_sheet_id.get().strip() if self.feishu_sheet_id.get().strip() else None
                range_spec = self.feishu_range.get().strip() if self.feishu_range.get().strip() else None
                df = converter.read_feishu_table(input_source, sheet_id, range_spec)
            else:
                # 本地文件读取
                sheet = self.sheet_name.get().strip() if self.sheet_name.get().strip() else None
                df = converter.read_table(input_source, sheet)
            
            # 转换为Lua
            lua_content = converter.dataframe_to_lua_table(
                df, 
                self.table_name.get().strip(),
                self.use_keys.get(),
                self.index_based.get(),
                self.nested_mode.get() or bool(self.nested_rules.get().strip()),
                parse_nested_rules(self.nested_rules.get())
            )

            # 保存文件
            with open(self.output_file.get(), 'w', encoding='utf-8') as f:
                f.write(lua_content)
            
            # 显示成功消息
            messagebox.showinfo("转换完成", f"文件已成功转换!\n输出文件: {self.output_file.get()}")
            self.update_status("转换完成")
            
            # 自动预览结果
            self.preview_conversion()
            
        except Exception as e:
            messagebox.showerror("转换错误", f"转换失败: {str(e)}")
            self.update_status("转换失败")
            
    def clear_all(self):
        """清空所有输入"""
        self.input_file.set("")
        self.output_file.set("")
        self.table_name.set("data")
        self.sheet_name.set("")
        self.feishu_app_id.set("")
        self.feishu_app_secret.set("")
        self.feishu_url.set("")
        self.feishu_sheet_id.set("")
        self.feishu_range.set("A:Z")
        self.use_keys.set(True)
        self.index_based.set(False)
        self.nested_mode.set(False)
        self.nested_rules.set("")
        self.preview_text.delete(1.0, tk.END)
        self.update_status("已清空所有输入")
    
    def browse_config_file(self):
        """浏览配置文件"""
        filename = filedialog.askopenfilename(
            title="选择飞书配置文件",
            filetypes=[("JSON文件", "*.json"), ("所有文件", "*.*")]
        )
        if filename:
            self.config_file.set(filename)
            self.refresh_configs()
    
    def refresh_configs(self):
        """刷新配置列表"""
        try:
            config_path = Path(self.config_file.get())
            if not config_path.exists():
                self.available_configs = []
                self.config_combo['values'] = []
                self.update_status(f"配置文件不存在: {self.config_file.get()}")
                return
            
            with open(config_path, 'r', encoding='utf-8') as f:
                configs = json.load(f)
            
            self.available_configs = list(configs.keys())
            self.config_combo['values'] = self.available_configs
            
            # 如果当前选择的配置不在列表中，选择第一个
            if self.config_name.get() not in self.available_configs and self.available_configs:
                self.config_name.set(self.available_configs[0])
            
            self.update_status(f"已加载 {len(self.available_configs)} 个配置")
            
        except Exception as e:
            self.available_configs = []
            self.config_combo['values'] = []
            self.update_status(f"加载配置失败: {str(e)}")
    
    def on_config_selected(self, event=None):
        """配置选择改变时的处理"""
        # 可以在这里添加自动加载配置的逻辑
        pass
    
    def load_selected_config(self):
        """加载选中的配置"""
        try:
            config_name = self.config_name.get()
            if not config_name:
                messagebox.showwarning("警告", "请先选择一个配置")
                return
            
            config_data = load_feishu_config(self.config_file.get(), config_name)
            if config_data.get('app_id') and config_data.get('app_secret'):
                self.feishu_app_id.set(config_data['app_id'])
                self.feishu_app_secret.set(config_data['app_secret'])
                messagebox.showinfo("成功", f"已加载配置: {config_name}")
                self.update_status(f"已加载配置: {config_name}")
            else:
                messagebox.showwarning("警告", f"配置 '{config_name}' 中缺少必要的应用ID或密钥")
                
        except Exception as e:
            messagebox.showerror("错误", f"加载配置失败: {str(e)}")
    
    def manage_configs(self):
        """管理配置对话框"""
        self.show_config_manager()
    
    def show_config_manager(self):
        """显示配置管理对话框"""
        config_window = tk.Toplevel(self.root)
        config_window.title("配置管理")
        config_window.geometry("600x400")
        config_window.transient(self.root)
        config_window.grab_set()
        
        # 配置列表
        list_frame = ttk.Frame(config_window)
        list_frame.pack(fill=tk.BOTH, expand=True, padx=10, pady=10)
        
        ttk.Label(list_frame, text="可用配置:").pack(anchor=tk.W)
        
        # 创建Treeview显示配置
        columns = ('name', 'description', 'app_id')
        tree = ttk.Treeview(list_frame, columns=columns, show='headings', height=10)
        tree.heading('name', text='配置名称')
        tree.heading('description', text='描述')
        tree.heading('app_id', text='应用ID')
        tree.column('name', width=150)
        tree.column('description', width=250)
        tree.column('app_id', width=150)
        
        scrollbar = ttk.Scrollbar(list_frame, orient=tk.VERTICAL, command=tree.yview)
        tree.configure(yscrollcommand=scrollbar.set)
        
        tree.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)
        scrollbar.pack(side=tk.RIGHT, fill=tk.Y)
        
        # 按钮区域
        button_frame = ttk.Frame(config_window)
        button_frame.pack(fill=tk.X, padx=10, pady=(0, 10))
        
        ttk.Button(button_frame, text="刷新", 
                  command=lambda: self.refresh_config_tree(tree)).pack(side=tk.LEFT, padx=(0, 5))
        ttk.Button(button_frame, text="关闭", 
                  command=config_window.destroy).pack(side=tk.RIGHT)
        
        # 初始化配置树
        self.refresh_config_tree(tree)
    
    def refresh_config_tree(self, tree):
        """刷新配置树"""
        # 清空现有项目
        for item in tree.get_children():
            tree.delete(item)
        
        try:
            config_path = Path(self.config_file.get())
            if not config_path.exists():
                return
            
            with open(config_path, 'r', encoding='utf-8') as f:
                configs = json.load(f)
            
            for name, config in configs.items():
                app_id_display = config.get('app_id', '')[:8] + '***' if config.get('app_id') else '未设置'
                tree.insert('', tk.END, values=(
                    name,
                    config.get('description', ''),
                    app_id_display
                ))
                
        except Exception as e:
            messagebox.showerror("错误", f"读取配置失败: {str(e)}")


def main():
    """启动GUI应用"""
    root = tk.Tk()
    app = TableToLuaGUI(root)
    
    # 设置窗口图标（如果有的话）
    try:
        # 可以在这里设置窗口图标
        pass
    except:
        pass
    
    # 居中显示窗口
    root.update_idletasks()
    width = root.winfo_width()
    height = root.winfo_height()
    x = (root.winfo_screenwidth() // 2) - (width // 2)
    y = (root.winfo_screenheight() // 2) - (height // 2)
    root.geometry(f"{width}x{height}+{x}+{y}")
    
    root.mainloop()


if __name__ == "__main__":
    main()