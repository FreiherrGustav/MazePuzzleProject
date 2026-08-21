$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$prefix = "http://localhost:8123/"
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($prefix)
$listener.Start()
Write-Host "Serving $root on $prefix"

$mime = @{
  ".html" = "text/html"; ".js" = "application/javascript"; ".css" = "text/css";
  ".png" = "image/png"; ".jpg" = "image/jpeg"; ".jpeg" = "image/jpeg"; ".mp3" = "audio/mpeg";
  ".mid" = "audio/midi"; ".json" = "application/json";
}

while ($listener.IsListening) {
  $context = $listener.GetContext()
  $req = $context.Request
  $res = $context.Response
  try {
    # HttpListenerRequest.Url.AbsolutePath mis-parses a percent-encoded "#"
    # (e.g. tiger_roar_%231-...mp3) as if it were a raw fragment delimiter
    # and truncates the path right there -- confirmed by comparing it
    # against a plain [System.Uri] cast of the same string, which handles
    # %23 correctly. RawUrl is the untouched request-line string, so parse
    # that instead and strip the query string ourselves.
    $rawPath = $req.RawUrl -replace '\?.*$', ''
    $path = [System.Uri]::UnescapeDataString($rawPath)
    if ($path -eq "/") { $path = "/index.html" }
    $filePath = Join-Path $root ($path.TrimStart("/"))
    $full = [System.IO.Path]::GetFullPath($filePath)
    if (-not $full.StartsWith($root)) {
      $res.StatusCode = 403
    } elseif (Test-Path $full -PathType Leaf) {
      $ext = [System.IO.Path]::GetExtension($full).ToLower()
      $contentType = $mime[$ext]
      if (-not $contentType) { $contentType = "application/octet-stream" }
      $res.ContentType = $contentType
      $bytes = [System.IO.File]::ReadAllBytes($full)
      $res.ContentLength64 = $bytes.Length
      $res.OutputStream.Write($bytes, 0, $bytes.Length)
    } else {
      $res.StatusCode = 404
    }
  } catch {
    Write-Host "ERROR: $($_.Exception.Message)"
    $res.StatusCode = 500
  } finally {
    $res.OutputStream.Close()
  }
}
