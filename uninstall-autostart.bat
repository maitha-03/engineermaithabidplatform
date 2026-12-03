@echo off
REM Stop starting the platform at Windows log-in (does not stop a running server).
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\JobBidPlatform.vbs" 2>nul
echo Auto-start removed.
pause
