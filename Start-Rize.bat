@echo off
cd /d "%~dp0"
echo Starting Rize...
node dist-electron\server.cjs
