!macro NSIS_HOOK_PREINSTALL
  !if "${MAINBINARYNAME}" != "OrbitStartPreview"
    !error "Expected the isolated OrbitStartPreview binary."
  !endif
  IfFileExists "$INSTDIR\orbitstart.exe" preview_refuse
  IfFileExists "$INSTDIR\OrbitStartPreview.exe" preview_ok
  IfFileExists "$INSTDIR\uninstall.exe" preview_refuse preview_ok
  preview_refuse:
    MessageBox MB_ICONSTOP|MB_OK "Choose a separate folder for OrbitStartPreview." /SD IDOK
    Abort
  preview_ok:
!macroend
