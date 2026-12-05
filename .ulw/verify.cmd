@echo off
:: Gate lives in scripts/verify.mjs — this shim only keeps the .ulw/verify.cmd convention.
:: (The old content was a bash script behind a .cmd name; on this machine `bash` is WSL's stub.)
cd /d "%~dp0.."
node scripts/verify.mjs
exit /b %ERRORLEVEL%
