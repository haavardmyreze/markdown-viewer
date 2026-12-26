param(
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]]$FilePaths
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

. "$PSScriptRoot\config.ps1"

$Script:LogPath = Join-Path $env:TEMP 'quiet-reader-launcher.log'

function Write-LauncherLog {
  param([string]$Message)
  $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
  Add-Content -Path $Script:LogPath -Value $line -Encoding UTF8
}

function Write-LauncherError {
  param([string]$Message)
  Write-LauncherLog "ERROR: $Message"
  Write-Error $Message
  if ([Environment]::UserInteractive) {
    Add-Type -AssemblyName System.Windows.Forms
    [void][System.Windows.Forms.MessageBox]::Show(
      $Message,
      'Quiet Reader',
      [System.Windows.Forms.MessageBoxButtons]::OK,
      [System.Windows.Forms.MessageBoxIcon]::Warning
    )
  }
}

function Get-LauncherExtension {
  param([string]$Path)
  [IO.Path]::GetExtension($Path).ToLowerInvariant()
}

function Test-SupportedExtension {
  param([string]$Path)
  $extension = Get-LauncherExtension $Path
  return $Script:SupportedExtensions -contains $extension
}

function Get-LauncherMimeType {
  param([string]$Path)
  $extension = Get-LauncherExtension $Path
  if ($Script:MimeTypes.ContainsKey($extension)) {
    return $Script:MimeTypes[$extension]
  }
  return 'application/octet-stream'
}

function ConvertTo-JavaScriptString {
  param([string]$Value)
  return (
    '"' +
    ($Value -replace '\\', '\\' -replace '"', '\"' -replace "`r", '' -replace "`n", '\n') +
    '"'
  )
}

function Get-FreeTcpPort {
  $listener = New-Object System.Net.Sockets.TcpListener([Net.IPAddress]::Loopback, 0)
  $listener.Start()
  try {
    return ($listener.LocalEndpoint).Port
  } finally {
    $listener.Stop()
  }
}

# Files waiting to be fetched by the viewer, by request path.
$Script:ServedFiles = @{}
$Script:Listener = $null
$Script:ListenerPort = 0

function Add-ServedFile {
  param(
    [string]$FilePath,
    [string]$MimeType,
    [string]$FileName
  )

  if (-not $Script:Listener) {
    $Script:ListenerPort = Get-FreeTcpPort
    $Script:Listener = New-Object System.Net.HttpListener
    [void]$Script:Listener.Prefixes.Add("http://127.0.0.1:$($Script:ListenerPort)/")
    $Script:Listener.Start()
  }

  # The random part keeps other pages from finding the file by trying ports.
  $token = [guid]::NewGuid().ToString('N')
  $Script:ServedFiles["/$token"] = @{ Path = $FilePath; MimeType = $MimeType; Fetched = $false }
  return "http://127.0.0.1:$($Script:ListenerPort)/$token/$([uri]::EscapeDataString($FileName))"
}

function Send-ServedFile {
  param([System.Net.HttpListenerContext]$Context)

  $response = $Context.Response
  try {
    $response.Headers.Add('Access-Control-Allow-Origin', $Script:ViewerOrigin)
    $response.Headers.Add('Access-Control-Allow-Private-Network', 'true')
    $response.Headers.Add('Access-Control-Allow-Methods', 'GET, OPTIONS')
    $response.Headers.Add('Access-Control-Allow-Headers', '*')

    $token = '/' + $Context.Request.Url.AbsolutePath.Split('/')[1]
    $file = $Script:ServedFiles[$token]
    if ($Context.Request.HttpMethod -eq 'OPTIONS') {
      $response.StatusCode = 204
    } elseif (-not $file) {
      $response.StatusCode = 404
    } else {
      $bytes = [IO.File]::ReadAllBytes($file.Path)
      $response.StatusCode = 200
      $response.ContentType = $file.MimeType
      $response.ContentLength64 = $bytes.Length
      $response.OutputStream.Write($bytes, 0, $bytes.Length)
      $file.Fetched = $true
    }
  } catch {
    Write-LauncherLog "Could not serve a file: $($_.Exception.Message)"
  } finally {
    try { $response.Close() } catch { }
  }
}

# Answers the viewer until it has every file and a refresh has had its chance,
# or until the time limit. The script has to stay alive for this: a background
# job would end with it, before the browser has asked for anything.
function Wait-ServedFiles {
  if (-not $Script:Listener) {
    return
  }

  $deadline = (Get-Date).AddMinutes($Script:LocalServerMinutes)
  try {
    while ((Get-Date) -lt $deadline) {
      $pending = $Script:Listener.GetContextAsync()
      while (-not $pending.Wait(500)) {
        if ((Get-Date) -ge $deadline) {
          return
        }
      }

      Send-ServedFile -Context $pending.Result
      if (-not ($Script:ServedFiles.Values | Where-Object { -not $_.Fetched })) {
        $soon = (Get-Date).AddSeconds($Script:LocalServerLingerSeconds)
        if ($soon -lt $deadline) {
          $deadline = $soon
        }
      }
    }
  } finally {
    $Script:Listener.Close()
    Write-LauncherLog 'Local file server stopped.'
  }
}

# Carries a small file in the URL fragment, which browsers never send to the
# web server.
function New-ViewerUrlFromFile {
  param(
    [string]$Path,
    [string]$MimeType,
    [string]$FileName
  )

  $payload = @{
    name = $FileName
    mime = $MimeType
    base64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($Path))
  } | ConvertTo-Json -Compress
  return "$($Script:ViewerOrigin)/#import=$([uri]::EscapeDataString($payload))"
}

function New-ViewerUrlFromRemoteSrc {
  param(
    [string]$Src,
    [string]$FileName
  )

  $encodedSrc = [uri]::EscapeDataString($Src)
  $encodedName = [uri]::EscapeDataString($FileName)
  return "$($Script:ViewerOrigin)/?src=$encodedSrc&name=$encodedName"
}

function Open-ViewerUrl {
  param(
    [string]$ViewerUrl,
    [string]$FileName
  )

  $redirectPath = [IO.Path]::Combine(
    [IO.Path]::GetTempPath(),
    ('quiet-reader-open-{0}.html' -f [guid]::NewGuid().ToString('N'))
  )

  $html = @"
<!doctype html>
<meta charset="utf-8">
<title>Opening $(($FileName -replace '&','&amp;' -replace '<','&lt;' -replace '>','&gt;'))…</title>
<p style="font: 14px/1.5 Segoe UI, sans-serif; color: #444; padding: 24px;">
  Opening in Quiet Reader…
</p>
<script>
location.replace($(ConvertTo-JavaScriptString $ViewerUrl));
</script>
"@

  [IO.File]::WriteAllText($redirectPath, $html, [Text.UTF8Encoding]::new($false))
  Write-LauncherLog "Opening redirect: $redirectPath"
  Write-LauncherLog "Target URL length: $($ViewerUrl.Length)"
  Start-Process -FilePath $redirectPath
}

function Open-DocumentInViewer {
  param([string]$Path)

  Write-LauncherLog "Open request: $Path"

  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
    Write-LauncherError "File not found: $Path"
    return
  }

  $resolved = (Resolve-Path -LiteralPath $Path).Path
  if (-not (Test-SupportedExtension $resolved)) {
    Write-LauncherError "Unsupported file type: $(Get-LauncherExtension $resolved)"
    return
  }

  $fileInfo = Get-Item -LiteralPath $resolved
  if ($fileInfo.Length -gt $Script:MaxSupportedBytes) {
    Write-LauncherError (
      "File is too large to open in the browser viewer ($([Math]::Round($fileInfo.Length / 1mb, 1)) MB). " +
      "Try opening Quiet Reader and dragging the file in instead."
    )
    return
  }

  $mimeType = Get-LauncherMimeType $resolved
  $viewerUrl = $null

  if ($fileInfo.Length -gt $Script:MaxInlineFileBytes) {
    $localSrc = Add-ServedFile -FilePath $resolved -MimeType $mimeType -FileName $fileInfo.Name
    $viewerUrl = New-ViewerUrlFromRemoteSrc -Src $localSrc -FileName $fileInfo.Name
    Write-LauncherLog "Serving $($fileInfo.Name) from this computer ($($fileInfo.Length) bytes)"
  } else {
    $viewerUrl = New-ViewerUrlFromFile -Path $resolved -MimeType $mimeType -FileName $fileInfo.Name
    Write-LauncherLog "Opening $($fileInfo.Name) inline ($($fileInfo.Length) bytes)"
  }

  Open-ViewerUrl -ViewerUrl $viewerUrl -FileName $fileInfo.Name
  Write-LauncherLog "Launch complete for $($fileInfo.Name)"
}

try {
  if (-not $FilePaths -or $FilePaths.Count -eq 0) {
    Write-LauncherLog 'No file path provided; opening viewer home page.'
    Start-Process $Script:ViewerOrigin
    exit 0
  }

  foreach ($path in $FilePaths) {
    if ([string]::IsNullOrWhiteSpace($path)) {
      continue
    }
    Open-DocumentInViewer -Path $path.Trim('"')
  }

  Wait-ServedFiles
} catch {
  Write-LauncherError $_.Exception.Message
  exit 1
}
