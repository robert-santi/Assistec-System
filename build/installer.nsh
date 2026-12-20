# Assistec System — verificação de "programa aberto" do instalador.
#
# Substitui a verificação padrão do electron-builder, que procura qualquer
# processo cujo caminho COMEÇA com a pasta de instalação ($INSTDIR) via
# PowerShell. Na prática isso deu falso positivo em PC real (2026-12-20):
# o instalador travava em "Não é possível fechar o Assistec System" mesmo
# com o programa fechado, sem nenhum processo dele no Gerenciador de
# Tarefas, depois de reiniciar o PC e com a consulta do próprio instalador
# retornando vazia no PowerShell.
#
# Aqui a detecção é pelo nome exato do executável ("Assistec System.exe"),
# nunca por prefixo de pasta. Se não houver processo, a instalação segue
# em silêncio. Se houver (ex.: servidor interno órfão sem janela), ele é
# encerrado à força — exceto o próprio instalador — e só se continuar
# vivo depois disso é que aparece a mensagem de Repetir/Cancelar.
#
# A mesma macro é usada na instalação e na desinstalação
# (CHECK_APP_RUNNING em installSection.nsh e un.checkAppRunning).

# Com customCheckAppRunning definida, o template do electron-builder NÃO
# inclui getProcessInfo.nsh nem declara $pid (ele só faz isso quando a
# macro customizada não existe) — então trazemos os dois aqui.
!include "getProcessInfo.nsh"
Var pid

!macro customCheckAppRunning
  ${GetProcessInfo} 0 $pid $1 $2 $3 $4
  # Se o próprio instalador tiver o nome do executável do app, não mexe.
  StrCmp $3 "${APP_EXECUTABLE_FILENAME}" assistecCheckDone

  assistecCheckLoop:
    nsExec::Exec `"$SYSDIR\cmd.exe" /C tasklist /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${APP_EXECUTABLE_FILENAME}\""`
    Pop $R0
    # findstr retorna 0 só quando achou o processo; qualquer outro
    # resultado significa "não está rodando" e a instalação continua.
    StrCmp $R0 "0" 0 assistecCheckDone

    DetailPrint "$(appClosing)"
    nsExec::Exec `"$SYSDIR\cmd.exe" /C taskkill /F /IM "${APP_EXECUTABLE_FILENAME}" /FI "PID ne $pid"`
    Pop $R0
    Sleep 1000

    nsExec::Exec `"$SYSDIR\cmd.exe" /C tasklist /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${APP_EXECUTABLE_FILENAME}\""`
    Pop $R0
    StrCmp $R0 "0" 0 assistecCheckDone

    # Continuou vivo mesmo após o encerramento forçado (ex.: rodando
    # como administrador): aí sim pede para fechar manualmente.
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY assistecCheckLoop
    Quit

  assistecCheckDone:
!macroend
