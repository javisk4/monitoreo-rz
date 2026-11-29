@echo off
title Simulador de sensores - Refrigeracion RZ
cd /d "%~dp0.."
node herramientas\servidor-simulador.mjs
if errorlevel 1 (
  echo.
  echo No se pudo iniciar el simulador. Revise que Node.js este instalado.
  pause
)
