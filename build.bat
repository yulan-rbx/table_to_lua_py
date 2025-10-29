@echo off
chcp 65001 >nul
echo 表格到Lua转换工具 - 打包脚本
echo ================================================

echo 正在检查Python环境...
python --version
if %errorlevel% neq 0 (
    echo 错误: 未找到Python环境
    pause
    exit /b 1
)

echo.
echo 正在安装依赖包...
pip install pyinstaller

echo.
echo 正在清理构建目录...
if exist build rmdir /s /q build
if exist dist rmdir /s /q dist
if exist release rmdir /s /q release

echo.
echo 开始构建GUI版本...
pyinstaller --onefile --windowed --name=TableToLuaConverter-GUI --add-data="example_data.csv;." --hidden-import=tkinter --hidden-import=tkinter.ttk --hidden-import=tkinter.filedialog --hidden-import=tkinter.messagebox --hidden-import=pandas --hidden-import=openpyxl run_gui.py

if %errorlevel% neq 0 (
    echo GUI版本构建失败
    goto :error
)

echo.
echo 开始构建命令行版本...
pyinstaller --onefile --console --name=TableToLuaConverter-CLI --add-data="example_data.csv;." --hidden-import=pandas --hidden-import=openpyxl --hidden-import=click main.py

if %errorlevel% neq 0 (
    echo 命令行版本构建失败
    goto :error
)

echo.
echo 创建发布包...
mkdir release
copy dist\*.exe release\
copy example_data.csv release\
copy README.md release\

echo.
echo 构建完成！
echo 可执行文件位于 'release' 目录中:
echo - TableToLuaConverter-GUI.exe (图形界面版本)
echo - TableToLuaConverter-CLI.exe (命令行版本)
echo.
pause
exit /b 0

:error
echo.
echo 构建失败！
pause
exit /b 1