; Runs when the installer starts. Closes every running Memoraine.exe so the install never stops with
; "Memoraine cannot be closed". That includes the tray copy and the helper that Claude Code or Claude
; Desktop starts from the same exe. The helper starts again by itself the next time Claude needs it.
!macro customInit
  nsExec::Exec 'taskkill /F /T /IM Memoraine.exe'
  Pop $0
  Sleep 1000
!macroend
