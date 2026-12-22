# Claude Code Toolbox installer (Windows).
#   1. downloads a fixed version of the four tools from GitHub, builds each one in a temporary
#      folder and only then moves it into "<your home>\MCP Tools"
#   2. adds them to Claude Code for all projects (user scope)
#   3. puts a "Claude Code Toolbox" icon on the desktop
# Safe to run again. -NoRegister skips steps 2 and 3.
# -Force replaces a same-named Claude Code entry that points somewhere else, without asking.
param(
  [string]$Dest = (Join-Path $HOME "MCP Tools"),
  [switch]$NoRegister,
  [switch]$Force
)
$ErrorActionPreference = "Stop"

# PINNED VERSIONS. Each tool is installed at exactly this commit, not at whatever is on main.
# BUMP THESE AT EVERY RELEASE. The new value is printed by:
#   git ls-remote https://github.com/Nahomhacks/mcp-<name>.git HEAD
$pins = [ordered]@{
  "codex-bridge" = "22b0a2b53465d3c9016090638de7a3a019dbed95"
  "token-diet"   = "24bc5b12c6a11e258df7657f1fb5de6f59109298"
  "usage-radar"  = "91c87ab75c56479c384b71dfb89a2a4f0d1fa1b5"
  "prompt-vault" = "44df2a827279b6d14e44b7edacd221c8ea692029"
}

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node -or [int]((& $node -v).TrimStart("v").Split(".")[0]) -lt 22) { throw "Node.js 22 or newer is required: https://nodejs.org" }
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw "Git is required: https://git-scm.com" }
if (-not $NoRegister -and -not (Get-Command claude -ErrorAction SilentlyContinue)) { throw "Claude Code (the 'claude' command) was not found." }
# npm.cmd rather than npm.ps1, which re-reads the calling line to find its arguments.
$npm = (Get-Command npm.cmd, npm -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (-not $npm) { throw "npm was not found. It comes with Node.js: https://nodejs.org" }
$helper = Join-Path $PSScriptRoot "installer-helper.mjs"
foreach ($file in "installer-helper.mjs", "home.mjs", "theme.mjs") {
  if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot $file))) { throw "$file is missing. Keep install.ps1 together with the files it came with." }
}

# A full path, so that what Claude Code and the shortcut are given works from any folder.
$Dest = [System.IO.Path]::GetFullPath($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Dest))
if ($Dest.Length -gt 3) { $Dest = $Dest.TrimEnd("\") }
[System.IO.Directory]::CreateDirectory($Dest) | Out-Null

# Runs a program and fails on a non-zero exit code. Windows PowerShell can turn text on
# stderr into an error, so only the exit code counts here.
function Invoke-Checked([string]$What, [scriptblock]$Command) {
  $ErrorActionPreference = "Continue"
  & $Command | Out-Host
  if ($LASTEXITCODE) { throw "$What failed" }
}

function Remove-Folder([string]$Folder) {
  if (-not (Test-Path -LiteralPath $Folder)) { return }
  $ErrorActionPreference = "Continue"
  & $node $helper remove $Folder
  if ($LASTEXITCODE) { Write-Warning "Could not delete $Folder. You can delete it by hand." }
}

# Antivirus software often holds a just-built folder for a moment, so try a few times.
function Move-Folder([string]$From, [string]$To) {
  for ($try = 1; ; $try++) {
    try { [System.IO.Directory]::Move($From, $To); return }
    catch {
      if ($try -ge 5) { throw "Could not rename $From (is something using it? Close Claude Code and run again)" }
      Start-Sleep -Milliseconds (400 * $try)
    }
  }
}

# Why an existing tool folder has to be kept. Nothing comes back only for an untouched copy
# of the official repository, which is safe to delete once it has been replaced.
function Get-KeepReason([string]$Folder, [string]$Name) {
  $ErrorActionPreference = "Continue"
  if (-not (Test-Path -LiteralPath (Join-Path $Folder ".git"))) { return "it was not downloaded by this installer" }
  if ((Get-Item -LiteralPath $Folder -Force).Attributes -band [System.IO.FileAttributes]::ReparsePoint) { return "it is a link" }
  $origin = "$(git -C $Folder config --get remote.origin.url)"
  if ($origin -notmatch "^(https://github\.com/|git@github\.com:|ssh://git@github\.com/)Nahomhacks/mcp-$Name(\.git)?/?$") {
    return "its git origin is not github.com/Nahomhacks/mcp-$Name"
  }
  $changes = @(git -C $Folder -c core.fsmonitor=false status --porcelain --ignored)
  if ($LASTEXITCODE) { return "git could not check it" }
  if ($changes -notmatch '^!! (node_modules|dist)/$') { return "it has files you added or changed" }
  if (git -C $Folder stash list) { return "it has stashed changes" }
  if (git -C $Folder rev-list HEAD --branches --not --remotes) { return "it has your own commits" }
}

# Downloads and builds in a temporary folder. The installed copy is only touched at the end,
# after everything has worked.
function Install-Tool([string]$Name, [string]$Commit) {
  $to = Join-Path $Dest $Name
  $new = "$to.new-$PID"
  try {
    Remove-Folder $new
    Write-Host "Downloading $Name..."
    Invoke-Checked "download" { git init --quiet $new }
    Invoke-Checked "download" { git -C $new remote add origin "https://github.com/Nahomhacks/mcp-$Name.git" }
    Invoke-Checked "download" { git -C $new fetch --quiet --depth 1 origin $Commit }
    Invoke-Checked "checkout" { git -C $new checkout --quiet --detach FETCH_HEAD }
    # Records that this commit came from the origin, for Get-KeepReason next time.
    Invoke-Checked "checkout" { git -C $new update-ref refs/remotes/origin/pinned HEAD }

    Write-Host "Building $Name..."
    Push-Location -LiteralPath $new
    try {
      Invoke-Checked "npm ci" { & $npm ci --no-audit --no-fund --loglevel=error }
      Invoke-Checked "build" { & $npm run build --silent }
    } finally { Pop-Location }
    if (-not (Test-Path -LiteralPath (Join-Path $new "dist\index.js"))) { throw "build produced no dist\index.js" }

    $old = $null
    $reason = $null
    if (Test-Path -LiteralPath $to) {
      $reason = Get-KeepReason $to $Name
      $old = "$to.old-$(Get-Date -Format yyyyMMdd-HHmmss)-$PID"
      Move-Folder $to $old
    }
    try { Move-Folder $new $to }
    catch {
      if ($old) { Move-Folder $old $to }
      throw
    }
    if ($reason) { Write-Warning "Your existing $Name folder was not deleted ($reason). It is now $old" }
    elseif ($old) { Remove-Folder $old }
  } finally { Remove-Folder $new }
}

function Get-Entry([string]$Name, $Want) {
  $env:TOOLBOX_WANT = ConvertTo-Json $Want -Compress
  $ErrorActionPreference = "Continue"
  try {
    $reply = & $node $helper inspect $Name $Dest
    if ($LASTEXITCODE) { throw "could not read Claude Code's settings" }
  } finally { Remove-Item Env:TOOLBOX_WANT }
  ConvertFrom-Json "$reply"
}

function Restore-Entry([string]$Name, [string]$Saved) {
  $env:TOOLBOX_SAVED = $Saved
  $ErrorActionPreference = "Continue"
  try {
    & $node $helper restore $Name
    if ($LASTEXITCODE) {
      $backup = Join-Path $Dest "$Name.previous-entry.json"
      [System.IO.File]::WriteAllBytes($backup, [Convert]::FromBase64String($Saved))
      Write-Warning "Could not put back your previous '$Name' entry. A copy is in $backup"
    } else {
      Write-Host "Put back your previous '$Name' entry."
    }
  } finally { Remove-Item Env:TOOLBOX_SAVED }
}

function Confirm-Replace([string]$Name, [string]$Shows) {
  if ($Force) { return $true }
  Write-Host ""
  Write-Host "Claude Code already has a server called '$Name' that does not come from $Dest"
  Write-Host "  $Shows"
  try { $answer = Read-Host "Replace it? [y/N]" }
  catch { $answer = "" }  # nobody to ask: keep it
  return "$answer" -match "^\s*y(es)?\s*$"
}

# Returns a line for the summary.
function Register-Tool([string]$Name) {
  # codex-bridge and token-diet keep activity in memory, so they serve their page from
  # inside Claude and tell the home page where it is (MCP_TOOLBOX_DIR).
  $data = Join-Path $HOME ".mcp-toolbox"
  $entry = Join-Path $Dest "$Name\dist\index.js"
  $serves = $Name -in "codex-bridge", "token-diet"
  if ($serves) { $want = @{ command = $node; args = @($entry, "--ui"); env = @{ MCP_TOOLBOX_DIR = $data } } }
  else { $want = @{ command = $node; args = @($entry); env = @{} } }

  $old = Get-Entry $Name $want
  if ($old.state -eq "same") { return "installed; already in Claude Code" }
  if ($old.state -eq "other" -and -not (Confirm-Replace $Name $old.shows)) {
    return "installed; kept your existing Claude Code entry (use -Force to replace it)"
  }

  $ErrorActionPreference = "Continue"
  # A quoted "--": PowerShell swallows a bare -- before a claude.ps1 shim can see it.
  $sep = "--"
  # Only an entry that was read, and can therefore be put back, is ever removed.
  if ($old.state -ne "none") { Invoke-Checked "claude mcp remove" { claude mcp remove --scope user $Name } }
  $added = $false
  try {
    if ($serves) { Invoke-Checked "claude mcp add" { claude mcp add --scope user $Name -e "MCP_TOOLBOX_DIR=$data" $sep $node $entry --ui } }
    else { Invoke-Checked "claude mcp add" { claude mcp add --scope user $Name $sep $node $entry } }
    $added = $true
  } finally {
    if (-not $added -and $old.state -ne "none") { Restore-Entry $Name $old.saved }
  }
  return "installed and added to Claude Code"
}

# One tool failing must not stop the others.
$status = [ordered]@{}
$failed = $false
foreach ($name in $pins.Keys) {
  try {
    Install-Tool $name $pins[$name]
    $status[$name] = "installed"
  } catch {
    $failed = $true
    if (Test-Path -LiteralPath (Join-Path $Dest "$name\dist\index.js")) { $kept = "your previous copy is unchanged" }
    else { $kept = "not installed" }
    $status[$name] = "FAILED ($($_.Exception.Message)); $kept"
    Write-Warning "$name $($status[$name])"
  }
}
foreach ($file in "home.mjs", "theme.mjs") {
  # Run from inside the install folder, the file is already where it belongs.
  $from = Join-Path $PSScriptRoot $file
  $to = Join-Path $Dest $file
  if ($from -ne $to) { [System.IO.File]::Copy($from, $to, $true) }
}

if (-not $NoRegister) {
  foreach ($name in $pins.Keys) {
    if ($status[$name] -ne "installed") { continue }
    try { $status[$name] = Register-Tool $name }
    catch {
      $failed = $true
      $status[$name] = "installed, but NOT added to Claude Code ($($_.Exception.Message))"
      Write-Warning "$name $($status[$name])"
    }
  }

  try {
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

    # WScript.Shell cannot save paths outside the Windows code page (Cyrillic, Japanese, ...).
    # Shell.Application can, but only edits an existing file: start with an empty one here,
    # so a failure never damages a shortcut already on the desktop.
    $draft = Join-Path $Dest "Claude Code Toolbox.lnk"
    [System.IO.File]::WriteAllBytes($draft, (New-Object byte[] 0))
    $shortcut = (New-Object -ComObject Shell.Application).NameSpace($Dest).ParseName("Claude Code Toolbox.lnk").GetLink
    $shortcut.Path = $node
    $shortcut.Arguments = "`"$(Join-Path $Dest 'home.mjs')`""
    $shortcut.WorkingDirectory = $Dest
    $shortcut.SetIconLocation($icon, 0)
    $shortcut.ShowCommand = 7  # start minimized
    $shortcut.Description = "Open the Claude Code Toolbox dashboards"
    $shortcut.Save()
    $link = Join-Path ([Environment]::GetFolderPath("Desktop")) "Claude Code Toolbox.lnk"
    [System.IO.File]::Copy($draft, $link, $true)
    [System.IO.File]::Delete($draft)
    $desktop = $true
  } catch {
    $desktop = $false
    Write-Warning "No desktop icon: $($_.Exception.Message)"
    Write-Warning "Start the home page with: node `"$(Join-Path $Dest 'home.mjs')`""
  }
}

Write-Host ""
Write-Host "Tools are in $Dest"
foreach ($name in $status.Keys) { Write-Host "  $name`: $($status[$name])" }
if ($NoRegister) { Write-Host "Nothing was added to Claude Code (-NoRegister)." }
else {
  Write-Host "Start a new Claude Code session to use them."
  if ($desktop) { Write-Host "Double-click 'Claude Code Toolbox' on your desktop for the dashboards." }
}
if ($failed) {
  Write-Host "Some tools had problems (see above). Fix the cause and run this again."
  exit 1
}
