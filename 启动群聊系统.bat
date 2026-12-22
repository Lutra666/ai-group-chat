@echo off
chcp 65001 >nul
setlocal
title NEXUS AI 群聊系统
cd /d "%~dp0"

where node >/dev/null 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js，请先安装 Node.js 22 或更高版本：https://nodejs.org
  pause
  exit /b 1
)

if not exist "node_modulesexpress" (
  echo 正在安装依赖（首次运行约需 20-60 秒）...
  call npm install --registry=https://registry.npmmirror.com --no-audit --no-fund
  if errorlevel 1 (
    echo 依赖安装失败，请检查网络后重试。
    pause
    exit /b 1
  )
)

if not exist "distindex.html" (
  echo 正在构建前端界面...
  call npm run build
  if errorlevel 1 (
    echo 前端构建失败。
    pause
    exit /b 1
  )
)

echo 正在启动 NEXUS 群智中枢...
start "" "http://localhost:8787"
call npm run server
pause
exit /b %errorlevel%
