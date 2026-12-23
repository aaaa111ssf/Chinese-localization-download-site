@echo off
setlocal
cd /d "%~dp0.."
set "D1_ID="
for /f "tokens=3" %%D in ('findstr /b database_id wrangler.toml') do set "D1_ID=%%~D"
if not defined D1_ID exit /b 1
set "STATE=.wrangler/forum-preview"
call wrangler.cmd d1 execute sfs-db --local --persist-to "%STATE%" --file=./migrations/0001_init.sql
if errorlevel 1 exit /b 1
call wrangler.cmd pages dev . --d1 SFS_DB=%D1_ID% --kv SFS --persist-to "%STATE%" --compatibility-date 2026-07-12 --ip 127.0.0.1 --port 8788
