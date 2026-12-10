!ifndef BUILD_UNINSTALLER
  !macro customInstall
    ; The native wizard creates a private receipt path for this run.
    Push $0
    Push $1
    ReadEnvStr $0 "MICHI_SETUP_RECEIPT"
    ${if} $0 != ""
      ClearErrors
      FileOpen $1 "$0" w
      ${ifnot} ${Errors}
        FileWriteUTF16LE $1 "$appExe"
        FileClose $1
      ${endif}
    ${endif}
    Pop $1
    Pop $0
  !macroend
!endif

!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"
    ClearErrors
  ${endIf}
!macroend
