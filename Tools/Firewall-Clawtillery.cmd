@echo off
setlocal
echo Clawtillery - Windows-Firewall fuer diesen Spielrechner
echo Direkten Netzwerkzugriff von aussen auf die feste Spielversion in Dist\Aktuell sperren.
echo Das Onlinespiel laeuft ueber Tailscale Funnel und den lokalen Spielserver.
echo Windows verlangt dafuer einmal Administratorrechte.
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -File "%~dp0Firewall-Clawtillery.ps1"
if errorlevel 1 (
 echo Nicht eingerichtet. Abgebrochen, fehlende Spieldatei oder Konflikt mit einer bestehenden Regel.
 pause
 exit /b 1
)
echo Die Programmregel fuer Dist\Aktuell ist aktiv.
pause
