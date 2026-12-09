@echo off
chcp 65001 > nul
echo ===================================================
echo   EJU 日本留学試験 历年真题在线模拟考试系统
echo ===================================================
echo.
echo 正在启动本地静态服务器 (http://localhost:8000) ...
echo 按 Ctrl+C 可随时停止服务器。
echo.
start "" http://localhost:8000
python -m http.server 8000 --directory "%~dp0"
pause
