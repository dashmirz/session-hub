@echo off
rem Opens Session Hub (run "npm run build" first after code changes).
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
