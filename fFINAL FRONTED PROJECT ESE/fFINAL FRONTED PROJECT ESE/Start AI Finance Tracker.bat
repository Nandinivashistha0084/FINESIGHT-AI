@echo off
setlocal
title FinSight AI - Smart Budget Tracker & Financial Analyser
set "PGBIN=C:\Program Files\PostgreSQL\18\bin"
set "PGDATA=%USERPROFILE%\PocketwiseDB2"
set "PGPORT=5545"
set "PGPASSWORD=pw_local_2026"
set "PGCONNECT_TIMEOUT=5"

echo ============================================
echo   FinSight AI - Smart Budget Tracker
echo ============================================
echo.

if not exist "%PGBIN%\pg_ctl.exe" (
  echo [ERROR] PostgreSQL 18 not found at %PGBIN%
  echo Install PostgreSQL 18 first, then run this file again.
  pause
  exit /b 1
)

if not exist "%PGDATA%\PG_VERSION" (
  echo [1/3] First run - initializing FinSight AI database...
  echo pw_local_2026> "%TEMP%\pgpw.txt"
  "%PGBIN%\initdb.exe" -D "%PGDATA%" -U postgres --pwfile="%TEMP%\pgpw.txt" --auth=scram-sha-256 -E UTF8 >nul
  del "%TEMP%\pgpw.txt" 2>nul
) else (
  echo [1/3] Database folder found.
)

"%PGBIN%\pg_ctl.exe" -D "%PGDATA%" -l "%PGDATA%\server.log" -o "-p %PGPORT% -c listen_addresses=127.0.0.1" start >nul 2>&1
if errorlevel 1 (
  echo [2/3] Database already running - reusing it.
) else (
  echo [2/3] Database started on port %PGPORT%.
)

"%PGBIN%\psql.exe" -U postgres -h 127.0.0.1 -p %PGPORT% -tAc "SELECT 1 FROM pg_database WHERE datname='pocketwise'" 2>nul | findstr "1" >nul
if errorlevel 1 (
  echo      Creating pocketwise database...
  "%PGBIN%\createdb.exe" -U postgres -h 127.0.0.1 -p %PGPORT% pocketwise
)

echo [3/3] Starting FinSight AI at http://localhost:3000
echo       (leave this window open; press Ctrl+C to stop)
echo.
cd /d "%~dp0"
call npm run dev
pause
