@echo off
setlocal
powershell.exe -NoProfile -File "%~dp0Tools\Package-Windows.ps1" %*
if errorlevel 1 (
  echo Build konnte nicht abgeschlossen werden.
  pause
  exit /b 1
)
pause
