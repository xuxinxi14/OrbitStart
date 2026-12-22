!macro NSIS_HOOK_PREINSTALL
  !if "${MAINBINARYNAME}" != "OrbitStartStudio"
    !error "Expected the isolated OrbitStartStudio binary."
  !endif
  IfFileExists "$INSTDIR\orbitstart.exe" preview_refuse
  IfFileExists "$INSTDIR\OrbitStartPreview.exe" preview_refuse
  IfFileExists "$INSTDIR\OrbitStartStudio.exe" preview_ok
  IfFileExists "$INSTDIR\uninstall.exe" preview_refuse preview_ok
  preview_refuse:
    MessageBox MB_ICONSTOP|MB_OK "Choose a separate folder for OrbitStartStudio." /SD IDOK
    Abort
  preview_ok:
!macroend

