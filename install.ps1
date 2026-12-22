# Claude Code Toolbox installer (Windows).
#   1. downloads the four tools from GitHub into "<your home>\MCP Tools" and builds them
#   2. adds them to Claude Code for all projects (user scope)
#   3. puts a "Claude Code Toolbox" icon on the desktop
# Safe to run again: it updates what it installed before. -NoRegister skips steps 2 and 3.
param(
  [string]$Dest = (Join-Path $HOME "MCP Tools"),
  [switch]$NoRegister
)
$ErrorActionPreference = "Stop"
$names = "codex-bridge", "token-diet", "usage-radar", "prompt-vault"

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node -or [int]((& $node -v).TrimStart("v").Split(".")[0]) -lt 22) { throw "Node.js 22 or newer is required: https://nodejs.org" }
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw "Git is required: https://git-scm.com" }
if (-not $NoRegister -and -not (Get-Command claude -ErrorAction SilentlyContinue)) { throw "Claude Code (the 'claude' command) was not found." }

New-Item -ItemType Directory -Force $Dest | Out-Null
foreach ($name in $names) {
  $to = Join-Path $Dest $name
  if (Test-Path (Join-Path $to ".git")) {
    Write-Host "Updating $name..."
    git -C $to pull --ff-only --quiet
    if ($LASTEXITCODE) { throw "Could not update $name" }
  } else {
    if (Test-Path $to) {
      # Never delete a folder we did not download: move it out of the way.
      $old = "$to.old-$(Get-Date -Format yyyyMMdd-HHmmss)"
      Move-Item $to $old
      Write-Host "Moved your existing $name folder to $old"
    }
    Write-Host "Downloading $name..."
    git clone --quiet --depth 1 "https://github.com/Nahomhacks/mcp-$name.git" $to
    if ($LASTEXITCODE) { throw "Could not download $name" }
  }
  Write-Host "Building $name..."
  Push-Location $to
  try {
    npm ci --no-audit --no-fund --loglevel=error
    if ($LASTEXITCODE) { throw "npm ci failed for $name" }
    npm run build --silent
    if ($LASTEXITCODE) { throw "build failed for $name" }
  } finally { Pop-Location }
}
Copy-Item (Join-Path $PSScriptRoot "home.mjs"), (Join-Path $PSScriptRoot "theme.mjs") -Destination $Dest -Force

if ($NoRegister) {
  Write-Host "Done. Tools are in $Dest. Nothing was added to Claude Code."
  return
}

# codex-bridge and token-diet keep activity in memory, so they serve their page from
# inside Claude and tell the home page where it is (MCP_TOOLBOX_DIR).
$data = Join-Path $HOME ".mcp-toolbox"
foreach ($name in $names) {
  $entry = Join-Path $Dest "$name\dist\index.js"
  $ErrorActionPreference = "Continue"
  claude mcp remove --scope user $name 2>$null | Out-Null
  $ErrorActionPreference = "Stop"
  if ($name -in "codex-bridge", "token-diet") {
    claude mcp add --scope user $name -e "MCP_TOOLBOX_DIR=$data" -- $node $entry --ui
  } else {
    claude mcp add --scope user $name -- $node $entry
  }
  if ($LASTEXITCODE) { throw "Could not add $name to Claude Code" }
}

# Desktop icon: a blue rounded square with "CT".
Add-Type -AssemblyName System.Drawing
$bitmap = New-Object System.Drawing.Bitmap 64, 64
$g = [System.Drawing.Graphics]::FromImage($bitmap)
$g.SmoothingMode = "AntiAlias"
$g.TextRenderingHint = "AntiAliasGridFit"
$shape = New-Object System.Drawing.Drawing2D.GraphicsPath
foreach ($c in @(@(0, 0, 180), @(35, 0, 270), @(35, 35, 0), @(0, 35, 90))) { $shape.AddArc($c[0], $c[1], 28, 28, $c[2], 90) }
$shape.CloseFigure()
$g.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(35, 112, 205))), $shape)
$format = New-Object System.Drawing.StringFormat
$format.Alignment = "Center"
$format.LineAlignment = "Center"
$font = New-Object System.Drawing.Font "Segoe UI", 24, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
$g.DrawString("CT", $font, [System.Drawing.Brushes]::White, (New-Object System.Drawing.RectangleF 0, 0, 64, 64), $format)
$g.Dispose()
$png = New-Object System.IO.MemoryStream
$bitmap.Save($png, [System.Drawing.Imaging.ImageFormat]::Png)
$bytes = $png.ToArray()
# An .ico is a 22-byte header followed by the PNG.
$header = [byte[]](0, 0, 1, 0, 1, 0, 64, 64, 0, 0, 1, 0, 32, 0) + [BitConverter]::GetBytes([int]$bytes.Length) + [BitConverter]::GetBytes([int]22)
$icon = Join-Path $Dest "toolbox.ico"
[System.IO.File]::WriteAllBytes($icon, [byte[]]($header + $bytes))

$link = Join-Path ([Environment]::GetFolderPath("Desktop")) "Claude Code Toolbox.lnk"
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
$shortcut.TargetPath = $node
$shortcut.Arguments = "`"$(Join-Path $Dest 'home.mjs')`""
$shortcut.WorkingDirectory = $Dest
$shortcut.IconLocation = $icon
$shortcut.WindowStyle = 7  # start minimized
$shortcut.Description = "Open the Claude Code Toolbox dashboards"
$shortcut.Save()

Write-Host ""
Write-Host "Done. Double-click 'Claude Code Toolbox' on your desktop, and start a new Claude Code session."
