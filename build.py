#!/usr/bin/env python3
"""
表格到Lua转换工具打包脚本
使用PyInstaller将Python应用程序打包为可执行文件
"""

import os
import sys
import subprocess
import shutil
from pathlib import Path

def install_pyinstaller():
    """安装PyInstaller"""
    print("正在安装PyInstaller...")
    try:
        subprocess.run([sys.executable, "-m", "pip", "install", "pyinstaller"], check=True)
        print("PyInstaller安装成功!")
    except subprocess.CalledProcessError as e:
        print(f"PyInstaller安装失败: {e}")
        return False
    return True

def clean_build_dirs():
    """清理构建目录"""
    dirs_to_clean = ["build", "dist", "__pycache__"]
    for dir_name in dirs_to_clean:
        if os.path.exists(dir_name):
            print(f"清理目录: {dir_name}")
            shutil.rmtree(dir_name)

def build_gui():
    """构建GUI版本"""
    print("\n开始构建GUI版本...")
    # PyInstaller 在不同平台的 --add-data 分隔符不同：Windows 使用 ';'，类Unix使用 ':'
    data_sep = ';' if os.name == 'nt' else ':'
    add_data_arg = f"--add-data=example_data.csv{data_sep}."
    cmd = [
        "pyinstaller",
        "--onefile",
        "--windowed",
        "--name=TableToLuaConverter-GUI",
        add_data_arg,
        "--hidden-import=tkinter",
        "--hidden-import=tkinter.ttk",
        "--hidden-import=tkinter.filedialog",
        "--hidden-import=tkinter.messagebox",
        "--hidden-import=pandas",
        "--hidden-import=openpyxl",
        "run_gui.py"
    ]
    
    try:
        subprocess.run(cmd, check=True)
        print("GUI版本构建成功!")
        return True
    except subprocess.CalledProcessError as e:
        print(f"GUI版本构建失败: {e}")
        return False

def build_cli():
    """构建命令行版本"""
    print("\n开始构建命令行版本...")
    # PyInstaller 在不同平台的 --add-data 分隔符不同：Windows 使用 ';'，类Unix使用 ':'
    data_sep = ';' if os.name == 'nt' else ':'
    add_data_arg = f"--add-data=example_data.csv{data_sep}."
    cmd = [
        "pyinstaller",
        "--onefile",
        "--console",
        "--name=TableToLuaConverter-CLI",
        add_data_arg,
        "--hidden-import=pandas",
        "--hidden-import=openpyxl",
        "--hidden-import=click",
        "main.py"
    ]
    
    try:
        subprocess.run(cmd, check=True)
        print("命令行版本构建成功!")
        return True
    except subprocess.CalledProcessError as e:
        print(f"命令行版本构建失败: {e}")
        return False

def create_release_package():
    """创建发布包"""
    print("\n创建发布包...")
    
    # 创建release目录
    release_dir = Path("release")
    if release_dir.exists():
        shutil.rmtree(release_dir)
    release_dir.mkdir()
    
    # 复制可执行文件
    dist_dir = Path("dist")
    if dist_dir.exists():
        for exe_file in dist_dir.glob("*.exe"):
            shutil.copy2(exe_file, release_dir)
            print(f"复制文件: {exe_file.name}")
    
    # 复制示例文件和文档
    files_to_copy = ["example_data.csv", "README.md"]
    for file_name in files_to_copy:
        if os.path.exists(file_name):
            shutil.copy2(file_name, release_dir)
            print(f"复制文件: {file_name}")
    
    print(f"发布包已创建在: {release_dir.absolute()}")

def main():
    """主函数"""
    print("表格到Lua转换工具 - 打包脚本")
    print("=" * 50)
    
    # 检查是否安装了PyInstaller
    try:
        subprocess.run(["pyinstaller", "--version"], check=True, capture_output=True)
    except (subprocess.CalledProcessError, FileNotFoundError):
        if not install_pyinstaller():
            sys.exit(1)
    
    # 清理构建目录
    clean_build_dirs()
    
    # 构建应用程序
    gui_success = build_gui()
    cli_success = build_cli()
    
    if gui_success or cli_success:
        create_release_package()
        print("\n构建完成!")
        print("可执行文件位于 'release' 目录中")
        
        if gui_success:
            print("- TableToLuaConverter-GUI.exe (图形界面版本)")
        if cli_success:
            print("- TableToLuaConverter-CLI.exe (命令行版本)")
    else:
        print("\n构建失败!")
        sys.exit(1)

if __name__ == "__main__":
    main()