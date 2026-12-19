; Registers the app's notifications with Windows, so an alert that leaves the screen stays in the notification center
; and can still be clicked. Windows keeps it only when the app names an activator. Nothing answers to this one: a click
; opens the alert's link instead.

!macro NSIS_HOOK_POSTINSTALL
  WriteRegExpandStr SHCTX "Software\Classes\AppUserModelId\${BUNDLEID}" "DisplayName" "${PRODUCTNAME}"
  WriteRegExpandStr SHCTX "Software\Classes\AppUserModelId\${BUNDLEID}" "IconUri" "$INSTDIR\notification-icon.png"
  WriteRegStr SHCTX "Software\Classes\AppUserModelId\${BUNDLEID}" "CustomActivator" "{AEE71C5B-FEB0-4C98-B1E3-06CC29BB5B4E}"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DeleteRegKey SHCTX "Software\Classes\AppUserModelId\${BUNDLEID}"
!macroend
