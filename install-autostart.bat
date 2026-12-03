@echo off
REM Start the platform automatically (hidden) every time you log in to Windows,
REM and start it right now. Undo with uninstall-autostart.bat.
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
> "%STARTUP%\JobBidPlatform.vbs" echo CreateObject("WScript.Shell").Run """%~dp0run-hidden.vbs""", 0, False
echo Auto-start installed: "%STARTUP%\JobBidPlatform.vbs"
wscript "%~dp0run-hidden.vbs"
echo The platform is starting in the background. Open http://localhost:4000
pause
