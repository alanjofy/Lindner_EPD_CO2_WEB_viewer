@echo off
setlocal
cd /d "%~dp0"

echo === Baue Frontend (dist/index.html) ===
python build.py
if errorlevel 1 (
    echo Build fehlgeschlagen.
    pause
    exit /b 1
)

if not exist "backend\data\app.db" (
    echo === Erstimport der Leistungsdaten in die Datenbank ===
    python -m backend.migrate_data
    if errorlevel 1 (
        echo Datenimport fehlgeschlagen.
        pause
        exit /b 1
    )
)

if not defined ADMIN_PASSWORD (
    echo Hinweis: ADMIN_PASSWORD nicht gesetzt - nutze Default-Zugangsdaten admin/admin ^(nur lokale Entwicklung^!^)
    set APP_DEBUG=1
)

echo === Starte Server auf http://localhost:8080 ===
echo Admin-Interface: http://localhost:8080/admin
echo Zum Beenden: Strg+C
python -m backend.server

pause
