# Builds the Volcore sandbox VM image and stages it for the desktop app.
#
#   powershell -ExecutionPolicy Bypass -File sandbox\build.ps1
#
# Output:
#   sandbox/dist/volcore-sandbox.tar        rootfs for `wsl --import`
#   sandbox/dist/volcore-sandbox.sha256     hash the desktop build embeds
#   desktop/src-tauri/resources/volcore-sandbox.tar   bundled with the app
#
# This follows Microsoft's documented way of making a custom WSL distro
# (docker export -> wsl --import).

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$dist = Join-Path $here 'dist'
$tar = Join-Path $dist 'volcore-sandbox.tar'
$resources = Join-Path $here '..\desktop\src-tauri\resources'
$tag = 'volcore-sandbox:build'

New-Item -ItemType Directory -Force $dist, $resources | Out-Null

docker build --pull -t $tag $here
if ($LASTEXITCODE -ne 0) { throw 'docker build failed' }

$cid = (docker create $tag /bin/true).Trim()
if ($LASTEXITCODE -ne 0) { throw 'docker create failed' }
try {
    docker export -o $tar $cid
    if ($LASTEXITCODE -ne 0) { throw 'docker export failed' }
} finally {
    docker rm $cid | Out-Null
}

$hash = (Get-FileHash -Algorithm SHA256 $tar).Hash.ToLowerInvariant()
# LF only, no BOM: the desktop build script reads the first token.
[IO.File]::WriteAllText((Join-Path $dist 'volcore-sandbox.sha256'), "$hash  volcore-sandbox.tar`n")
Copy-Item $tar (Join-Path $resources 'volcore-sandbox.tar') -Force

$sizeMb = [math]::Round((Get-Item $tar).Length / 1MB)
Write-Host "Sandbox image: $tar ($sizeMb MB)"
Write-Host "SHA-256: $hash"
