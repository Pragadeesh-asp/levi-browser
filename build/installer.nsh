; Registers LEVI Browser with Windows, so it can be chosen under Settings > Apps > Default apps.
; Windows lets only the person pick the default; these keys make LEVI one of the choices.
!define LEVI_CLIENT "Software\Clients\StartMenuInternet\LEVI Browser"
!define LEVI_PROGID "Software\Classes\LEVIBrowserURL"

; Files get their own class: Windows shows its name beside LEVI, and the "URL Protocol" mark must not be on it.
!macro leviFileClass ID NAME
  WriteRegStr HKCU "Software\Classes\${ID}" "" "${NAME}"
  WriteRegStr HKCU "Software\Classes\${ID}\Application" "ApplicationName" "LEVI Browser"
  WriteRegStr HKCU "Software\Classes\${ID}\Application" "ApplicationIcon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Classes\${ID}\Application" "AppUserModelId" "${APP_ID}"
  WriteRegStr HKCU "Software\Classes\${ID}\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Classes\${ID}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" -- "%1"'
!macroend
!macro leviFileType EXT ID
  WriteRegStr HKCU "${LEVI_CLIENT}\Capabilities\FileAssociations" "${EXT}" "${ID}"
  WriteRegStr HKCU "Software\Classes\${EXT}\OpenWithProgids" "${ID}" ""
!macroend
!macro leviFileTypes ACTION
  !insertmacro ${ACTION} ".htm" "LEVIBrowserHTML"
  !insertmacro ${ACTION} ".html" "LEVIBrowserHTML"
  !insertmacro ${ACTION} ".shtml" "LEVIBrowserHTML"
  !insertmacro ${ACTION} ".xht" "LEVIBrowserHTML"
  !insertmacro ${ACTION} ".xhtml" "LEVIBrowserHTML"
  !insertmacro ${ACTION} ".mht" "LEVIBrowserHTML"
  !insertmacro ${ACTION} ".mhtml" "LEVIBrowserHTML"
  !insertmacro ${ACTION} ".pdf" "LEVIBrowserPDF"
  !insertmacro ${ACTION} ".svg" "LEVIBrowserImage"
  !insertmacro ${ACTION} ".webp" "LEVIBrowserImage"
!macroend
; Other apps' entries for the same file types stay.
!macro leviForgetType EXT ID
  DeleteRegValue HKCU "Software\Classes\${EXT}\OpenWithProgids" "${ID}"
!macroend

!macro customInstall
  WriteRegStr HKCU "${LEVI_PROGID}" "" "LEVI Browser link"
  WriteRegStr HKCU "${LEVI_PROGID}" "URL Protocol" ""
  WriteRegStr HKCU "${LEVI_PROGID}\Application" "ApplicationName" "LEVI Browser"
  WriteRegStr HKCU "${LEVI_PROGID}\Application" "ApplicationIcon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "${LEVI_PROGID}\Application" "AppUserModelId" "${APP_ID}"
  WriteRegStr HKCU "${LEVI_PROGID}\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  ; The "--" stops a link from being read as a program option.
  WriteRegStr HKCU "${LEVI_PROGID}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" -- "%1"'

  WriteRegStr HKCU "${LEVI_CLIENT}" "" "LEVI Browser"
  WriteRegStr HKCU "${LEVI_CLIENT}\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "${LEVI_CLIENT}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
  WriteRegStr HKCU "${LEVI_CLIENT}\Capabilities" "ApplicationName" "LEVI Browser"
  WriteRegStr HKCU "${LEVI_CLIENT}\Capabilities" "ApplicationIcon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "${LEVI_CLIENT}\Capabilities" "ApplicationDescription" "A browser with separate Spaces. Links from other apps ask which Space to open in."
  WriteRegStr HKCU "${LEVI_CLIENT}\Capabilities\StartMenu" "StartMenuInternet" "LEVI Browser"
  WriteRegStr HKCU "${LEVI_CLIENT}\Capabilities\URLAssociations" "http" "LEVIBrowserURL"
  WriteRegStr HKCU "${LEVI_CLIENT}\Capabilities\URLAssociations" "https" "LEVIBrowserURL"
  !insertmacro leviFileClass "LEVIBrowserHTML" "LEVI Browser web page"
  !insertmacro leviFileClass "LEVIBrowserPDF" "LEVI Browser PDF document"
  !insertmacro leviFileClass "LEVIBrowserImage" "LEVI Browser picture"
  !insertmacro leviFileTypes leviFileType
  WriteRegStr HKCU "Software\RegisteredApplications" "LEVI Browser" "${LEVI_CLIENT}\Capabilities"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\RegisteredApplications" "LEVI Browser"
    DeleteRegKey HKCU "${LEVI_CLIENT}"
    DeleteRegKey HKCU "${LEVI_PROGID}"
    !insertmacro leviFileTypes leviForgetType
    DeleteRegKey HKCU "Software\Classes\LEVIBrowserHTML"
    DeleteRegKey HKCU "Software\Classes\LEVIBrowserPDF"
    DeleteRegKey HKCU "Software\Classes\LEVIBrowserImage"
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
  ${endIf}
!macroend
