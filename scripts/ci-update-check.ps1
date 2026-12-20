# CI: update from the last release's Setup to the one just built, for an install for one person and for everyone, as
# RT Markdown Reader's check does it. The new version must land in the same folder, replace the old program, keep the
# settings, leave one entry in Add/Remove Programs and one Start menu shortcut, and start.
# Never run this on a computer you use: it installs and removes the app, and the settings folder with it.
param(
  [Parameter(Mandatory)] [string] $OldSetup,
  [Parameter(Mandatory)] [string] $NewSetup,
  [Parameter(Mandatory)] [string] $OldVersion,
  [Parameter(Mandatory)] [string] $NewVersion
)
$ErrorActionPreference = 'Stop'
$name = 'RT Audio Studio'
$keys = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'

function Get-Entries { Get-ItemProperty $keys -ErrorAction SilentlyContinue | Where-Object DisplayName -like "*$name*" }

function Get-OneEntry {
  $entries = @(Get-Entries)
  if ($entries.Count -ne 1) { throw "Expected one entry in Add/Remove Programs, found: $($entries.DisplayName -join ', ')" }
  $entries[0]
}

function Get-InstallFolder($entry) {
  if ($entry.UninstallString -notmatch '^"([^"]+)"') { throw "Can't read: $($entry.UninstallString)" }
  Split-Path $Matches[1]
}

function Get-Links {
  $folders = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs", "$env:ProgramData\Microsoft\Windows\Start Menu\Programs"
  @(Get-ChildItem $folders -Recurse -Filter "*$name*.lnk" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name)
}

function Remove-Installed {
  $entry = Get-OneEntry
  $dir = Get-InstallFolder $entry
  $un = @('/S', "_?=$dir")
  if ($entry.UninstallString -match '/allusers') { $un = @('/allusers') + $un }
  if ($entry.UninstallString -notmatch '^"([^"]+)"') { throw 'No uninstaller.' }
  Start-Process -Wait -FilePath $Matches[1] -ArgumentList $un
  if (@(Get-Entries).Count) { throw 'It did not uninstall.' }
  Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue
}

if (-not $env:CI) { throw 'This check installs and removes the app, and the settings with it. It runs only in CI, on a computer that is thrown away.' }
$data = Join-Path $env:APPDATA $name
if (@(Get-Entries).Count) { throw 'The app is already installed on this computer: this check runs only on a computer that is thrown away.' }

foreach ($mode in 'one person', 'everyone') {
  Write-Host "--- install for $mode"
  $flags = if ($mode -eq 'everyone') { '/S', '/allusers' } else { '/S', '/currentuser' }
  Start-Process -Wait -FilePath $OldSetup -ArgumentList $flags

  $entry = Get-OneEntry
  $dir = Get-InstallFolder $entry
  $exe = Join-Path $dir "$name.exe"
  Write-Host "Installed: $($entry.DisplayName) in $dir"
  if (-not (Test-Path $exe)) { throw 'The old version did not install.' }
  if (($mode -eq 'everyone') -and ($dir -notlike "$env:ProgramFiles*")) { throw "Installed for everyone, but in $dir" }
  if (($mode -eq 'one person') -and ($dir -like "$env:ProgramFiles*")) { throw "Installed for one person, but in $dir" }
  $oldFile = (Get-Item $exe).VersionInfo.ProductVersion
  $oldHash = (Get-FileHash $exe).Hash
  Write-Host "Old program: $oldFile"
  $same = { param($found, $want) $found -match "^$([regex]::Escape($want))(\.0)?$" }
  if (-not (& $same $oldFile $OldVersion)) { throw "The old program is $oldFile, not $OldVersion." }

  New-Item -ItemType Directory -Force $data | Out-Null
  Set-Content (Join-Path $data 'settings.json') '{"font":"serif","language":"fr","tutorial":{"done":true}}'

  # The same arguments the app gives the installer on Restart to update, apart from reopening it.
  Start-Process -Wait -FilePath $NewSetup -ArgumentList '--updated', '/S'

  $entry = Get-OneEntry
  Write-Host "Updated: $($entry.DisplayName), publisher $($entry.Publisher)"
  if ((Get-InstallFolder $entry) -ne $dir) { throw "It moved to $(Get-InstallFolder $entry)" }
  if (($mode -eq 'everyone') -and ($entry.UninstallString -notmatch '/allusers')) { throw 'It was installed for everyone and is now for one person.' }
  if (($mode -eq 'one person') -and ($entry.UninstallString -match '/allusers')) { throw 'It was installed for one person and is now for everyone.' }
  if (-not (Test-Path $exe)) { throw 'The new program is not in the same folder.' }
  $newFile = (Get-Item $exe).VersionInfo.ProductVersion
  Write-Host "New program: $newFile"
  if (-not (& $same $newFile $NewVersion)) { throw "The program is $newFile after the update, not $NewVersion." }
  # The last release and the one being built are the same version until the version is raised. Then the program can
  # only be said to be the new one by being a different file; the version is the same.
  if (($OldVersion -ne $NewVersion) -and ((Get-FileHash $exe).Hash -eq $oldHash)) { throw 'The old program is still there.' }
  if (($OldVersion -eq $NewVersion) -and ((Get-FileHash $exe).Hash -eq $oldHash)) { Write-Host 'Same version and same file: this build and the last release are the same program.' }
  $links = @(Get-Links)
  Write-Host "Start menu: $($links -join ', ')"
  if (@($links).Count -ne 1 -or $links[0] -ne "$name.lnk") { throw 'The Start menu shortcut is wrong.' }

  # Started from where it was installed, as a person would. It looks for no update: this check is about the installer.
  $env:RTAS_NO_UPDATES = '1'
  $app = Start-Process -PassThru -FilePath $exe
  Start-Sleep -Seconds 12
  if ($app.HasExited) { throw "The updated app quit by itself (exit code $($app.ExitCode))." }
  Get-Process -Name $name -ErrorAction SilentlyContinue | Stop-Process -Force
  Remove-Item Env:\RTAS_NO_UPDATES
  Start-Sleep -Seconds 2
  $settings = Get-Content (Join-Path $data 'settings.json') -Raw | ConvertFrom-Json
  if ($settings.font -ne 'serif' -or $settings.language -ne 'fr' -or -not $settings.tutorial.done) { throw 'Settings were lost.' }

  Remove-Installed
  Remove-Item $data -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Host "Updating from $OldVersion to $NewVersion works, for one person and for everyone."
