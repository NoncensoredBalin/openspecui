@echo off
setlocal
cd /d "%~dp0"
set "OPENSPEC_TELEMETRY=0"
set "PATH=%CD%\node_modules\node\bin;%PATH%"
if not exist node_modules\node\bin\node.exe (
  call npm ci --registry=https://registry.npmjs.org
  if errorlevel 1 goto failed
)
if not exist node_modules\electron\dist\electron.exe node node_modules\electron\install.js
if errorlevel 1 goto failed
call npm run build
if errorlevel 1 goto failed
call npm run portable
if errorlevel 1 goto failed
exit /b 0
:failed
echo Build failed. See log above.
pause
exit /b 1
