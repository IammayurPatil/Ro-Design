@echo off
title RO Design
cd /d "%~dp0"
echo Starting RO Design. Your browser opens in a moment.
echo Leave this window open while you work. Close it to stop the program.
echo.
RO-Design.exe
if errorlevel 1 pause
