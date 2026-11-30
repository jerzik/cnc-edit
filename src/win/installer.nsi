; CNC Edit – instalátor pro Windows 7 až 11 (instalace pro aktuálního uživatele, bez práv správce)
; makensis -DVERSION=1.3.1 -DSRCDIR=/cesta/CNC Edit -DOUTFILE=/cesta/setup.exe installer.nsi
Unicode true
SetCompressor /SOLID lzma
!include "MUI2.nsh"
Name "CNC Edit ${VERSION}"
OutFile "${OUTFILE}"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\CNC Edit"
InstallDirRegKey HKCU "Software\CNC Edit" "InstallDir"
BrandingText "jerzik.cz"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1029 "ProductName" "CNC Edit"
VIAddVersionKey /LANG=1029 "FileDescription" "CNC Edit – instalátor"
VIAddVersionKey /LANG=1029 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1029 "CompanyName" "jerzik.cz"
VIAddVersionKey /LANG=1029 "LegalCopyright" "jerzik.cz"
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\CNC Edit.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Spustit CNC Edit"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Czech"

Section "CNC Edit" SecMain
  SetShellVarContext current
  ; běžící aplikaci zavřít
  nsExec::Exec 'taskkill /F /IM "CNC Edit.exe"'
  RMDir /r "$INSTDIR\resources"
  SetOutPath "$INSTDIR"
  File /r "${SRCDIR}\*.*"
  WriteUninstaller "$INSTDIR\Odinstalovat.exe"
  CreateDirectory "$SMPROGRAMS\CNC Edit"
  CreateShortcut "$SMPROGRAMS\CNC Edit\CNC Edit.lnk" "$INSTDIR\CNC Edit.exe"
  CreateShortcut "$SMPROGRAMS\CNC Edit\Odinstalovat CNC Edit.lnk" "$INSTDIR\Odinstalovat.exe"
  CreateShortcut "$DESKTOP\CNC Edit.lnk" "$INSTDIR\CNC Edit.exe"
  WriteRegStr HKCU "Software\CNC Edit" "InstallDir" "$INSTDIR"
  !define UK "Software\Microsoft\Windows\CurrentVersion\Uninstall\CNC Edit"
  WriteRegStr HKCU "${UK}" "DisplayName" "CNC Edit"
  WriteRegStr HKCU "${UK}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UK}" "Publisher" "jerzik.cz"
  WriteRegStr HKCU "${UK}" "URLInfoAbout" "https://jerzik.cz/cnc/nc-editor/"
  WriteRegStr HKCU "${UK}" "DisplayIcon" "$INSTDIR\CNC Edit.exe"
  WriteRegStr HKCU "${UK}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UK}" "UninstallString" '"$INSTDIR\Odinstalovat.exe"'
  WriteRegDWORD HKCU "${UK}" "NoModify" 1
  WriteRegDWORD HKCU "${UK}" "NoRepair" 1
  ; „Otevřít v programu“ pro NC programy
  WriteRegStr HKCU "Software\Classes\Applications\CNC Edit.exe\shell\open\command" "" '"$INSTDIR\CNC Edit.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\Applications\CNC Edit.exe" "FriendlyAppName" "CNC Edit"
  WriteRegStr HKCU "Software\Classes\.h\OpenWithList\CNC Edit.exe" "" ""
  WriteRegStr HKCU "Software\Classes\.nc\OpenWithList\CNC Edit.exe" "" ""
  WriteRegStr HKCU "Software\Classes\.mpf\OpenWithList\CNC Edit.exe" "" ""
  WriteRegStr HKCU "Software\Classes\.i\OpenWithList\CNC Edit.exe" "" ""
  WriteRegStr HKCU "Software\Classes\.gcode\OpenWithList\CNC Edit.exe" "" ""
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  nsExec::Exec 'taskkill /F /IM "CNC Edit.exe"'
  Delete "$DESKTOP\CNC Edit.lnk"
  RMDir /r "$SMPROGRAMS\CNC Edit"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CNC Edit"
  DeleteRegKey HKCU "Software\CNC Edit"
  DeleteRegKey HKCU "Software\Classes\Applications\CNC Edit.exe"
  DeleteRegKey HKCU "Software\Classes\.h\OpenWithList\CNC Edit.exe"
  DeleteRegKey HKCU "Software\Classes\.nc\OpenWithList\CNC Edit.exe"
  DeleteRegKey HKCU "Software\Classes\.mpf\OpenWithList\CNC Edit.exe"
  DeleteRegKey HKCU "Software\Classes\.i\OpenWithList\CNC Edit.exe"
  DeleteRegKey HKCU "Software\Classes\.gcode\OpenWithList\CNC Edit.exe"
SectionEnd
