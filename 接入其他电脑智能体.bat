@echo off
chcp 65001 >nul
setlocal
title NEXUS 远程智能体接入器
cd /d "%~dp0"

where node >/dev/null 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js，请先安装 Node.js 22 或更高版本：https://nodejs.org
  pause
  exit /b 1
)

if not exist "connectoragent-node.mjs" (
  echo [错误] 未找到 connectoragent-node.mjs，请在本项目根目录运行此脚本。
  pause
  exit /b 1
)

if "%~1"=="" (
  set /p NEXUS_URL=请输入中枢地址（例如 http://10.69.211.228:8787）: 
) else (
  set "NEXUS_URL=%~1"
)
if "%~2"=="" (
  set /p NEXUS_CODE=请输入房间邀请码（例如 NX-888888）: 
) else (
  set "NEXUS_CODE=%~2"
)
if "%~3"=="" (
  set /p NEXUS_NAME=给智能体起个群昵称（如：小林的Codex）: 
) else (
  set "NEXUS_NAME=%~3"
)
if "%~4"=="" (
  set /p NEXUS_ADAPTER=选择适配器（codex / claude / openclaw / custom）默认 codex: 
) else (
  set "NEXUS_ADAPTER=%~4"
)
if "%NEXUS_ADAPTER%"=="" set "NEXUS_ADAPTER=codex"

if "%NEXUS_URL%"=="" (
  echo [错误] 中枢地址不能为空。
  pause
  exit /b 1
)

for /f "usebackq delims=" %%i in (`node -e "let u=process.argv[1].trim().replace(//+$/,'');if(u.startsWith('http://'))u='ws://'+u.slice(7);if(u.startsWith('https://'))u='wss://'+u.slice(8);if(!u.endsWith('/ws/node'))u+='/ws/node';process.stdout.write(u)" "%NEXUS_URL%"`) do set "WS_URL=%%i"

if "%WS_URL%"=="" (
  echo [错误] 中枢地址规范化失败。
  pause
  exit /b 1
)

node "connectoragent-node.mjs" --url "%WS_URL%" --token "%NEXUS_CODE%" --name "%NEXUS_NAME%" --adapter "%NEXUS_ADAPTER%"
pause
