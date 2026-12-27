@echo off
setlocal
echo Erstellt ein lokales Textformular mit Spielversion, Windows-Version und Prozessorarchitektur.
echo Kein Versand. Vor dem Teilen bitte selbst lesen.
"%SystemRoot%\System32\choice.exe" /C JN /N /M "Bericht jetzt erstellen? (J/N) "
if not "%errorlevel%"=="1" exit /b
set "NODE_OPTIONS="
set "NODE_PATH="
"%~dp0ClawtilleryUE\runtime\node\node.exe" --no-addons "%~dp0ClawtilleryUE\runtime\Report77.cjs"
pause
