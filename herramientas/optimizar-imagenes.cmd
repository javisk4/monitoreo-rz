@echo off
title Optimizar fotos del sitio - Refrigeracion RZ
cd /d "%~dp0.."
echo Preparando las fotos de la pagina...
echo.
node herramientas\optimizar-imagenes.mjs
echo.
if errorlevel 1 (
  echo Algo fallo. Copie este mensaje y enviaselo a Claude.
) else (
  echo Listo. Ya puede cerrar esta ventana.
)
pause
