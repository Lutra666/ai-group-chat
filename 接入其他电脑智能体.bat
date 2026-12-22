@echo off
chcp 65001 >nul
setlocal
title NEXUS Remote Agent Connector
cd /d "%~dp0"

where node >/dev/null 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 22+ is required.
  pause
  exit /b 1
)

if not exist "connectoragent-node.mjs" (
  echo [ERROR] connectoragent-node.mjs not found. Run from project root.
  pause
  exit /b 1
)

if "%~1"=="" (set /p NEXUS_URL=Hub URL e.g. http://10.69.211.228:8787: ) else (set "NEXUS_URL=%~1")
if "%~2"=="" (set /p NEXUS_CODE=Invite code e.g. NX-888888: ) else (set "NEXUS_CODE=%~2")
if "%~3"=="" (set /p NEXUS_NAME=Agent nickname: ) else (set "NEXUS_NAME=%~3")
if "%~4"=="" (set /p NEXUS_ADAPTER=Adapter codex/claude/openclaw/echo [codex]: ) else (set "NEXUS_ADAPTER=%~4")
if "%NEXUS_ADAPTER%"=="" set "NEXUS_ADAPTER=codex"

node "connectoragent-node.mjs" --url "%NEXUS_URL%" --token "%NEXUS_CODE%" --name "%NEXUS_NAME%" --adapter "%NEXUS_ADAPTER%"
pause
