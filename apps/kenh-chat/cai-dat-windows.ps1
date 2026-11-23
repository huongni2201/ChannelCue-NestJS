# Chạy từ bộ mã ChannelCue đã giải nén: đặt $env:REVIDAPI_KEY rồi chạy .\cai-dat-windows.ps1
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"   # thanh tiến trình làm Invoke-WebRequest chậm gấp nhiều lần
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Khoa = $env:REVIDAPI_KEY
if (-not $Khoa) { Write-Host "Thiếu API key. Chạy: `$env:REVIDAPI_KEY=`"sk_...`"; rồi dán lại lệnh."; return }
$Cong = if ($env:CONG) { $env:CONG } else { "8790" }
$Nguon = $env:KENH_CHAT_TGZ
$Goc = Join-Path $env:LOCALAPPDATA "RevidAPI"
$ThuMuc = Join-Path $Goc "kenh-chat"
$Data = Join-Path $ThuMuc "data"
$Cmd = Join-Path $ThuMuc "chay.cmd"

try {
  Invoke-RestMethod -Uri "https://revidapi.com/v1/account" -Headers @{ Authorization = "Bearer $Khoa" } | Out-Null
} catch { Write-Host "API key không dùng được. Lấy lại khoá ở revidapi.com/dashboard."; return }

New-Item -ItemType Directory -Force -Path $Data, (Join-Path $Goc "bin") | Out-Null
$TamKc = Join-Path $Goc ("kenh-chat-" + [IO.Path]::GetRandomFileName())
New-Item -ItemType Directory -Path $TamKc | Out-Null

# Node.js 26 riêng — không đụng Node khách đang dùng.
$NodeDir = Join-Path $Goc "node"
$Node = Join-Path $NodeDir "node.exe"
$NodeCaiDat = $NodeDir
if (-not (Test-Path $Node) -or ((& $Node --version) -notmatch "^v26\.")) {
  Write-Host "• Tải Node.js…"
  $Ten = ((Invoke-WebRequest "https://nodejs.org/dist/latest-v26.x/SHASUMS256.txt" -UseBasicParsing).Content -split "`n" |
    ForEach-Object { ($_ -split "\s+")[1] } | Where-Object { $_ -match "win-x64\.zip$" } | Select-Object -First 1)
  if (-not $Ten) { throw "Không tìm được bản Node.js cho máy này." }
  $Zip = Join-Path $TamKc "node26.zip"
  Invoke-WebRequest "https://nodejs.org/dist/latest-v26.x/$Ten" -OutFile $Zip -UseBasicParsing
  $Tam = Join-Path $TamKc "node26"
  Expand-Archive $Zip -DestinationPath $Tam -Force
  $NodeCaiDat = Join-Path $TamKc "node"
  Move-Item (Get-ChildItem $Tam | Select-Object -First 1).FullName $NodeCaiDat
}

# cloudflared: chỉ để Facebook/Zalo OA gửi tin tới máy bạn qua HTTPS.
$Cf = Join-Path $Goc "bin\cloudflared.exe"
if (-not (Test-Path $Cf)) {
  Write-Host "• Tải cloudflared (đường HTTPS cho Fanpage/Zalo OA)…"
  Invoke-WebRequest "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -OutFile $Cf -UseBasicParsing
}

Write-Host "• Tải Kênh Chat…"
$Tgz = Join-Path $TamKc "kc.tgz"
if ($Nguon) {
  if ($Nguon -like "file://*") { Copy-Item ([uri]$Nguon).LocalPath $Tgz } else { Invoke-WebRequest $Nguon -OutFile $Tgz -UseBasicParsing }
  tar -xzf $Tgz -C $TamKc
  if ($LASTEXITCODE) { throw "Không thể giải nén gói Kênh Chat." }
  $SourceDir = Join-Path $TamKc "kenh-chat"
} else {
  $SourceDir = Join-Path $TamKc "kenh-chat"
  New-Item -ItemType Directory -Force -Path $SourceDir | Out-Null
  foreach ($Mask in "*.mts", "*.ts", "*.html", "tsconfig*.json", "package*.json") {
    Copy-Item (Join-Path $PSScriptRoot $Mask) $SourceDir -Force
  }
  # Mã nguồn chia thư mục con: chép đủ, thiếu một thư mục là bản build lỗi.
  foreach ($Thu in "channels", "domain", "http", "lib", "tunnel") {
    Copy-Item (Join-Path $PSScriptRoot $Thu) (Join-Path $SourceDir $Thu) -Recurse -Force
  }
}
$Npm = Join-Path $NodeCaiDat "npm.cmd"
$PathCu = $env:Path
$env:Path = "$NodeCaiDat;$PathCu"
$TypeScript = Test-Path (Join-Path $SourceDir "postgres.mts")
Push-Location $SourceDir
try {
  if ($TypeScript) {
    & $Npm ci --include=dev --silent
    if ($LASTEXITCODE) { throw "Không thể cài thư viện để build Kênh Chat." }
    & $Npm run build
    if ($LASTEXITCODE) { throw "Build Kênh Chat thất bại." }
    & $Npm prune --omit=dev --silent
  } else {
    if (-not (Test-Path "postgres.mjs")) { throw "Cần bộ mã ChannelCue dùng PostgreSQL." }
    & $Npm install --omit=dev --silent | Out-Null
  }
  if ($LASTEXITCODE) { throw "Không thể chuẩn bị thư viện Kênh Chat." }
} finally {
  Pop-Location
  $env:Path = $PathCu
}
if ($TypeScript) {
  foreach ($Tep in "dist/server.mjs", "dist/client/quan-tri.js", "dist/client/web-widget.js") {
    if (-not (Test-Path (Join-Path $SourceDir $Tep) -PathType Leaf)) { throw "Thiếu tệp build $Tep." }
  }
}

# Dừng cả vòng lặp chay.cmd để bản cũ không khởi động lại trong lúc chuyển bản.
$MauCmd = [regex]::Escape($Cmd)
Get-CimInstance Win32_Process -Filter "Name='cmd.exe'" |
  Where-Object { $_.CommandLine -match "(?:^|[\x22\s])$MauCmd(?:[\x22\s]|$)" } | ForEach-Object {
    $KetQua = Start-Process taskkill.exe -ArgumentList "/PID $($_.ProcessId) /T /F" -WindowStyle Hidden -Wait -PassThru
    if ($KetQua.ExitCode -ne 0 -and (Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue)) {
      throw "Không dừng được launcher Kênh Chat (PID $($_.ProcessId))."
    }
  }
# Bản cũ có thể còn tiến trình Node đã tách khỏi launcher.
$MauServer = [regex]::Escape($ThuMuc) + '[\\/](?:dist[\\/])?server\.mjs'
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object {
    $_.ExecutablePath -eq $Node -and $_.CommandLine -match "(?:^|[\x22\s])(?:$MauServer|(?:dist[\\/])?server\.mjs)(?:[\x22\s]|$)"
  } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }

if ($NodeCaiDat -ne $NodeDir) {
  if (Test-Path $NodeDir) { Remove-Item $NodeDir -Recurse -Force }
  Move-Item $NodeCaiDat $NodeDir
}
if ($TypeScript) {
  $Dist = Join-Path $ThuMuc "dist"
  New-Item -ItemType Directory -Force -Path $Dist | Out-Null
  Copy-Item (Join-Path $SourceDir "dist/*") $Dist -Recurse -Force
  $Chay = "dist/server.mjs"
} else {
  foreach ($Mask in "*.mjs", "web-widget.js") {
    Copy-Item (Join-Path $SourceDir $Mask) $ThuMuc -Force
  }
  $Chay = "server.mjs"
}
foreach ($Mask in "*.html", "package*.json") {
  Copy-Item (Join-Path $SourceDir $Mask) $ThuMuc -Force
}
$ThuVien = Join-Path $ThuMuc "node_modules"
if (Test-Path $ThuVien) { Remove-Item $ThuVien -Recurse -Force }
Move-Item (Join-Path $SourceDir "node_modules") $ThuVien
Remove-Item $TamKc -Recurse -Force

$Moi = -not (Test-Path (Join-Path $Data "cau-hinh.json"))
$Mk = ""
if ($Moi) { $Mk = -join ((1..18) | ForEach-Object { "0123456789abcdef"[(Get-Random -Maximum 16)] }) }

# Tệp chạy: đặt biến môi trường rồi gọi node. Chỉ người dùng này đọc được (chứa API key).
$TepChay = Join-Path $ThuMuc $Chay
@"
@echo off
set CONG=$Cong
set HOST=127.0.0.1
set CLOUDFLARED=$Cf
set REVIDAPI_KEY=$Khoa
$(if ($Mk) { "set MAT_KHAU=$Mk" })
cd /d "$ThuMuc"
:lap
"$Node" --env-file-if-exists=.env "$TepChay" >> "$Data\chay.log" 2>&1
timeout /t 5 /nobreak >nul
goto lap
"@ | Set-Content -Path $Cmd -Encoding ASCII
icacls $Cmd /inheritance:r /grant:r "${env:USERNAME}:(F)" | Out-Null

# Chạy ẩn khi đăng nhập Windows (thư mục Startup của riêng người dùng, không cần quyền admin).
$Vbs = Join-Path ([Environment]::GetFolderPath("Startup")) "RevidAPI Kenh Chat.vbs"
"CreateObject(""WScript.Shell"").Run """"""$Cmd"""""", 0, False" | Set-Content -Path $Vbs -Encoding ASCII
$Launcher = Start-Process $env:ComSpec -ArgumentList ('/d /c ""{0}""' -f $Cmd) -WindowStyle Hidden -PassThru

$MauCong = '^\s*TCP\s+127\.0\.0\.1:{0}\s+0\.0\.0\.0:0\s+\S+\s+(\d+)\s*$' -f [regex]::Escape($Cong)
$SanSang = $false
for ($i = 0; $i -lt 30 -and -not $Launcher.HasExited; $i++) {
  $TienTrinhMoi = Get-CimInstance Win32_Process -Filter "Name='node.exe' AND ParentProcessId=$($Launcher.Id)" |
    Where-Object { $_.ExecutablePath -eq $Node }
  foreach ($Dong in (netstat.exe -ano -p TCP)) {
    if ($Dong -match $MauCong -and $TienTrinhMoi.ProcessId -contains [int]$Matches[1]) {
      try {
        Invoke-WebRequest "http://127.0.0.1:$Cong/" -UseBasicParsing -TimeoutSec 2 | Out-Null
        $SanSang = $true
      } catch { }
      break
    }
  }
  if ($SanSang) { break }
  Start-Sleep 1
}
if (-not $SanSang) { throw "Bản Kênh Chat mới chưa sẵn sàng ở cổng $Cong. Xem nhật ký $Data\chay.log." }

if ($Moi) {
  for ($i = 0; $i -lt 30 -and -not (Test-Path (Join-Path $Data "cau-hinh.json")); $i++) { Start-Sleep 1 }
  # Mật khẩu đã được ghi vào cau-hinh.json — bỏ khỏi tệp chạy.
  (Get-Content $Cmd) | Where-Object { $_ -notmatch "^set MAT_KHAU=" } | Set-Content -Path $Cmd -Encoding ASCII
}

Write-Host ""
Write-Host "================ KÊNH CHAT ĐÃ CHẠY TRÊN MÁY NÀY ================"
Write-Host "Trang quản trị : http://localhost:$Cong   (chỉ mở được trên máy này)"
if ($Moi) { Write-Host "Mật khẩu       : $Mk   <- lưu lại, chỉ hiện một lần" }
else { Write-Host "Mật khẩu       : giữ như cũ (trường matKhau trong $Data\cau-hinh.json)" }
Write-Host "Dữ liệu        : $Data — token và tài liệu không rời khỏi máy."
Write-Host "Bot trả lời khi máy bật. Gỡ: xoá '$Vbs' và thư mục $ThuMuc"
Write-Host "================================================================="
Start-Process "http://localhost:$Cong"
