@echo off
title QlygoCAD - conversion des dossiers 2026
rem Double-cliquer ce fichier : conversion des dossiers 2026.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0convertir-dwg.ps1" -Annee 2026
echo.
pause
