; electron-builder tự nạp tệp này (buildResources/installer.nsh).
; Trước khi ghi đè hoặc gỡ: nhờ app đang chạy tự tắt êm (main.cjs: --quit-app), chờ tối đa 20 giây,
; rồi mới tới bước kiểm mặc định (dừng tiến trình còn sót).
!include "LogicLib.nsh"
!include "getProcessInfo.nsh"
Var pid

!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
  ; Chỉ gọi exe khi app đang chạy: bản cũ không hiểu cờ này sẽ tự mở app nếu chưa chạy.
  ${if} $R0 == 0
  ${andIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --quit-app'
    ${for} $R1 1 20
      Sleep 1000
      !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
      ${if} $R0 != 0
        ${exitFor}
      ${endIf}
    ${next}
  ${endIf}
  !insertmacro _CHECK_APP_RUNNING
!macroend
