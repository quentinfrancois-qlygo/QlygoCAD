@echo off
title QlygoCAD - verification des DXF deja crees
rem Double-cliquer ce fichier : verification des DXF deja crees.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0convertir-dwg.ps1" -Verifier
echo.
pause
