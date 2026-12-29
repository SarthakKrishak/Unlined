@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Unlined needs Node.js 22.18 or newer from https://nodejs.org & pause & exit /b 1)
node scripts\launch.mjs %* || pause
