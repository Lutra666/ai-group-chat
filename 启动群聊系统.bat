@echo off
chcp 65001 >nul
setlocal
title NEXUS AI Group Chat
cd /d "%~dp0"

where node >/dev/null 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Please install Node.js 22+ from https://nodejs.org
  pause
  exit /b 1
)

if not exist "node_modulesexpress" (
  echo Installing dependencies via npmmirror...
  call npm install --registry=https://registry.npmmirror.com --no-audit --no-fund
  if errorlevel 1 (
    echo Dependency installation failed. Check network and retry.
    pause
    exit /b 1
  )
)

if not exist "distindex.html" (
  echo Building frontend...
  call npm run build
  if errorlevel 1 (
    echo Frontend build failed.
    pause
    exit /b 1
  )
)

echo Starting NEXUS server on http://localhost:8787 ...
start "" "http://localhost:8787"
call npm run server
pause
