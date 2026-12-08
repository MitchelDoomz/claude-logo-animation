@echo off
REM Windows: double-click this file to start the Video Review Player.
cd /d "%~dp0"
where py >nul 2>nul && (py -3 server.py & goto :eof)
where python >nul 2>nul && (python server.py & goto :eof)
echo Python 3 is needed. Install it from https://www.python.org/downloads/ (tick "Add python.exe to PATH") and run this again.
pause
