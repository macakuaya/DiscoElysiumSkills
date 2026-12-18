$ErrorActionPreference = "Stop"

$repo = $PSScriptRoot
$scriptName = Split-Path -Leaf $PSCommandPath
$agents = @()
$linkMode = $false
$force = $false

function Write-Usage {
    Write-Host "Usage: $scriptName [pi|omp ...] [-Link] [-Force]"
    Write-Host "Copies the Disco Elysium extension and skills into the pi and/or omp agent dir."
    Write-Host "With -Link, symlinks them to this repository instead."
    Write-Host "With no agent names, installs for both."
}

foreach ($arg in $args) {
    switch ($arg) {
        "pi" { $agents += "pi" }
        "omp" { $agents += "omp" }
        "-Link" { $linkMode = $true }
        "--link" { $linkMode = $true }
        "-Force" { $force = $true }
        "--force" { $force = $true }
        "-h" { Write-Usage; exit 0 }
        "--help" { Write-Usage; exit 0 }
        "/?" { Write-Usage; exit 0 }
        default {
            Write-Error "Unknown argument: $arg" -ErrorAction Continue
            Write-Usage
            exit 2
        }
    }
}
if ($agents.Count -eq 0) {
    $agents = @("pi", "omp")
}

function Remove-Link {
    param(
        [Parameter(Mandatory = $true)]$Item,
        [Parameter(Mandatory = $true)][string]$Path
    )
    if ($Item -is [System.IO.DirectoryInfo]) {
        [IO.Directory]::Delete($Path)
    } else {
        [IO.File]::Delete($Path)
    }
}

function New-Link {
    param(
        [Parameter(Mandatory = $true)][string]$Source,
        [Parameter(Mandatory = $true)][string]$Destination
    )

    $resolvedSource = [IO.Path]::GetFullPath($Source)
    $item = Get-Item -LiteralPath $Destination -Force -ErrorAction SilentlyContinue
    if ($item) {
        $isLink = ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0
        if (-not $isLink) {
            throw "refusing to replace existing path: $Destination"
        }
        $target = $null
        if ($item.PSObject.Properties["Target"]) {
            $target = @($item.Target)[0]
        }
        if (-not $target -and $item.PSObject.Properties["LinkTarget"]) {
            $target = $item.LinkTarget
        }
        $current = $null
        if ($target) {
            $current = if ([IO.Path]::IsPathRooted($target)) {
                [IO.Path]::GetFullPath($target)
            } else {
                [IO.Path]::GetFullPath([IO.Path]::Combine((Split-Path -Parent $Destination), $target))
            }
        }
        if ($current -and $current -eq $resolvedSource) {
            Write-Host "already linked: $Destination"
            return
        }
        if (-not $force) {
            throw "refusing to replace $Destination -> $current (use -Force)"
        }
        Remove-Link $item $Destination
    }

    $parent = Split-Path -Parent $Destination
    if ($parent) {
        New-Item -ItemType Directory -Path $parent -Force | Out-Null
    }
    try {
        New-Item -ItemType SymbolicLink -Path $Destination -Target $Source -ErrorAction Stop | Out-Null
    } catch {
        if (Test-Path -LiteralPath $Source -PathType Container) {
            New-Item -ItemType Junction -Path $Destination -Target $Source -ErrorAction Stop | Out-Null
        } else {
            throw "could not create symlink $Destination -> $Source (enable Developer Mode or run elevated): $_"
        }
    }
    Write-Host "linked: $Destination -> $Source"
}

function Initialize-CopyDirectory {
    param([Parameter(Mandatory = $true)][string]$Destination)

    $item = Get-Item -LiteralPath $Destination -Force -ErrorAction SilentlyContinue
    if ($item) {
        if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
            if (-not $force) {
                throw "refusing to replace symlink $Destination (use -Force)"
            }
            Remove-Link $item $Destination
        } elseif ($item -isnot [System.IO.DirectoryInfo]) {
            throw "refusing to replace existing path: $Destination"
        }
    }
    New-Item -ItemType Directory -Path $Destination -Force | Out-Null
}

function Copy-DirectoryContents {
    param(
        [Parameter(Mandatory = $true)][string]$Source,
        [Parameter(Mandatory = $true)][string]$Destination
    )

    New-Item -ItemType Directory -Path $Destination -Force | Out-Null
    Get-ChildItem -LiteralPath $Source -Force | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $Destination -Recurse -Force
    }
}

function Copy-ExtensionPackage {
    param(
        [Parameter(Mandatory = $true)][string]$PackageDir,
        [Parameter(Mandatory = $true)][string]$AdapterRelative
    )

    Initialize-CopyDirectory $PackageDir
    $adapterDest = [IO.Path]::Combine($PackageDir, $AdapterRelative)
    $adapterDir = Split-Path -Parent $adapterDest
    New-Item -ItemType Directory -Path $adapterDir -Force | Out-Null
    Copy-Item -LiteralPath ([IO.Path]::Combine($repo, $AdapterRelative)) -Destination $adapterDest -Force
    Copy-DirectoryContents ([IO.Path]::Combine($repo, "lib")) ([IO.Path]::Combine($PackageDir, "lib"))
    $index = 'export { default } from "./' + $AdapterRelative + '";' + "`n"
    [IO.File]::WriteAllText([IO.Path]::Combine($PackageDir, "index.ts"), $index)
    Write-Host "copied: $PackageDir"
}

function Install-Pi {
    $agent = [IO.Path]::Combine($HOME, ".pi", "agent")
    if ($linkMode) {
        New-Link ([IO.Path]::Combine($repo, ".pi", "extensions", "disco-elysium.ts")) ([IO.Path]::Combine($agent, "extensions", "disco-elysium.ts"))
        New-Link ([IO.Path]::Combine($repo, "skills")) ([IO.Path]::Combine($agent, "skills"))
    } else {
        Copy-ExtensionPackage ([IO.Path]::Combine($agent, "extensions", "disco-elysium")) ".pi/extensions/disco-elysium.ts"
        $skills = [IO.Path]::Combine($agent, "skills")
        Initialize-CopyDirectory $skills
        Copy-DirectoryContents ([IO.Path]::Combine($repo, "skills")) $skills
        Write-Host "copied: $skills"
    }
}

function Install-Omp {
    $agent = [IO.Path]::Combine($HOME, ".omp", "agent")
    if ($linkMode) {
        New-Link ([IO.Path]::Combine($repo, ".omp", "extensions", "disco-elysium.ts")) ([IO.Path]::Combine($agent, "extensions", "disco-elysium.ts"))
        New-Link ([IO.Path]::Combine($repo, "skills")) ([IO.Path]::Combine($agent, "skills"))
    } else {
        Copy-ExtensionPackage ([IO.Path]::Combine($agent, "extensions", "disco-elysium")) ".omp/extensions/disco-elysium.ts"
        $skills = [IO.Path]::Combine($agent, "skills")
        Initialize-CopyDirectory $skills
        Copy-DirectoryContents ([IO.Path]::Combine($repo, "skills")) $skills
        Write-Host "copied: $skills"
    }
}

foreach ($agent in $agents) {
    switch ($agent) {
        "pi" { Install-Pi }
        "omp" { Install-Omp }
    }
}
