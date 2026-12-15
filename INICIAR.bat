@echo off
title Provedor IA
cd /d "%~dp0"
echo.
echo  ==========================================
echo    Provedor IA - iniciando o sistema
echo  ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo  [ERRO] O Node.js nao esta instalado.
  echo  Baixe a versao LTS em https://nodejs.org , instale e
  echo  depois de dois cliques neste arquivo de novo.
  echo.
  start "" https://nodejs.org
  pause
  exit /b 1
)

for /f "tokens=1 delims=v." %%a in ('node -v') do set NODEMAJOR=%%a
if %NODEMAJOR% LSS 22 (
  echo  [ERRO] Seu Node.js e antigo. Instale a versao LTS mais nova em https://nodejs.org
  start "" https://nodejs.org
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo  Primeira vez: instalando componentes. Isso leva 1 ou 2 minutos...
  call npm install --no-fund --no-audit
  if errorlevel 1 (
    echo  [ERRO] Falha ao instalar. Verifique sua internet e tente de novo.
    pause
    exit /b 1
  )
)

echo.
echo  Abrindo o navegador em http://localhost:3000
echo  NAO FECHE ESTA JANELA enquanto estiver usando o sistema.
echo  Para desligar o sistema, feche esta janela.
echo.
start "" cmd /c "timeout /t 4 >nul & start http://localhost:3000"
call npm start
pause
