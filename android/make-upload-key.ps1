# 스토어용 업로드 키 만들기 (한 번만). 비밀번호는 자동으로 만들어 upload.properties에만 적고 화면에는 보여 주지 않음
param([string]$Dir = "$env:USERPROFILE\stepmirror-key")
$ErrorActionPreference = 'Stop'
if (Test-Path "$Dir\upload.jks") { Write-Host "이미 키가 있어요: $Dir (덮어쓰지 않았어요)"; exit 1 }
New-Item -ItemType Directory -Force $Dir | Out-Null
$b = New-Object byte[] 24
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
$env:SM_KEYPW = -join ($b | ForEach-Object { $_.ToString('x2') })
& "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe" -genkeypair -keystore "$Dir\upload.jks" -storetype PKCS12 -alias upload -keyalg RSA -keysize 4096 -validity 11000 -dname "CN=StepMirror" -storepass:env SM_KEYPW -keypass:env SM_KEYPW
$ok = $LASTEXITCODE -eq 0
if ($ok) { [IO.File]::WriteAllText("$Dir\upload.properties", "password=$env:SM_KEYPW`n") }
$env:SM_KEYPW = $null
if (-not $ok) { Write-Host "키를 만들지 못했어요"; exit 1 }
Write-Host "키를 만들었어요: $Dir"
Write-Host "이 폴더를 통째로 두 군데 이상 복사해 두세요 (USB, 본인만 보는 클라우드). 카톡이나 GitHub에는 올리지 마세요."
