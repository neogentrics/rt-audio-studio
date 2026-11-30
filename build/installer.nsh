; Extra installer steps (electron-builder includes this file into the NSIS installer), as RT Markdown Reader's
; build/installer.nsh does it.
;
; The app writes installed\rt-audio-studio.json in the App Link folder each time it runs, so the other Recon Towers apps
; can find it (src/core/installed.js). Uninstalling takes it back. It's the only file removed here: the others in that
; folder belong to the other apps.
;
; Not when the uninstaller is run by a newer installer, to replace this copy: the app is still installed. electron-builder
; passes --updated then.

!include "LogicLib.nsh"

!macro customUnInstall
  ${IfNot} ${isUpdated}
    ; The folder of the person uninstalling, also when the app was installed for everyone.
    SetShellVarContext current
    Delete "$APPDATA\Recon Towers\app-link\installed\rt-audio-studio.json"
    ${If} $installMode == "all"
      SetShellVarContext all
    ${EndIf}
  ${EndIf}
!macroend
