; electron-builder's installer keeps a copy of itself for updates, and its uninstaller leaves that behind.
; This app never updates itself, so the copy goes at once. The folder goes only when nothing else is in it.
!macro customInstall
  Delete "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
  RMDir "$LOCALAPPDATA\subherd-updater"
!macroend
