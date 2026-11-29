@echo off
title PulseFade Studio - Local Preview Server (http://127.0.0.1:8765)
cd /d "%~dp0"
echo Starting PulseFade OBS Timer Studio at http://127.0.0.1:8765 ...

python --version >nul 2>nul
if %errorlevel%==0 (
  start "" "http://127.0.0.1:8765"
  python -m http.server 8765 --bind 127.0.0.1
  goto :eof
)

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$root = (Get-Location).Path; " ^
  "$listener = New-Object System.Net.HttpListener; " ^
  "$listener.Prefixes.Add('http://127.0.0.1:8765/'); " ^
  "$listener.Start(); " ^
  "Start-Process 'http://127.0.0.1:8765/'; " ^
  "Write-Host 'Serving PulseFade Studio at http://127.0.0.1:8765/ (Press Ctrl+C to stop)'; " ^
  "$mime = @{'.html'='text/html; charset=utf-8'; '.css'='text/css; charset=utf-8'; '.js'='application/javascript; charset=utf-8'; '.json'='application/json'; '.mp3'='audio/mpeg'; '.wav'='audio/wav'; '.ogg'='audio/ogg'; '.svg'='image/svg+xml'}; " ^
  "while ($listener.IsListening) { " ^
  "  $ctx = $listener.GetContext(); " ^
  "  $rel = $ctx.Request.Url.LocalPath.TrimStart('/'); " ^
  "  if ([string]::IsNullOrEmpty($rel)) { $rel = 'index.html' }; " ^
  "  $file = Join-Path $root $rel; " ^
  "  if (Test-Path $file -PathType Leaf) { " ^
  "    $ext = [System.IO.Path]::GetExtension($file).ToLower(); " ^
  "    $ctx.Response.ContentType = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' }; " ^
  "    $bytes = [System.IO.File]::ReadAllBytes($file); " ^
  "    $ctx.Response.ContentLength64 = $bytes.Length; " ^
  "    $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length); " ^
  "  } else { $ctx.Response.StatusCode = 404 }; " ^
  "  $ctx.Response.Close(); " ^
  "}"
