@echo off
setlocal
cd /d "%~dp0"

if not defined CO2ADMIN_ADMIN_PASSWORD (
    echo Hinweis: CO2ADMIN_ADMIN_PASSWORD nicht gesetzt - nutze Default-Zugangsdaten admin/admin ^(nur lokale Entwicklung^!^)
    set CO2ADMIN_APP_DEBUG=1
)

echo === Starte co2-admin auf http://localhost:8090 ===
echo API: http://localhost:8090/api/health (Basic Auth)
echo Zum Beenden: Strg+C
python -m backend.server

pause
