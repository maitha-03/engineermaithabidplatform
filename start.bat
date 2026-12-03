@echo off
REM Double-click to start Job Bid Platform, then open http://localhost:4000
cd /d "%~dp0"
set "PATH=%LOCALAPPDATA%\Programs\node-v22.11.0-win-x64;%PATH%"
where node >nul 2>nul || (echo Node.js not found. Install it from https://nodejs.org & pause & exit /b 1)
if not exist node_modules call npm install
if not exist .env copy .env.example .env >nul
start "" http://localhost:4000
node server\index.js
pause
