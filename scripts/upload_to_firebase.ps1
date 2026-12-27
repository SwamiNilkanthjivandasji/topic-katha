# Run this script directly from the PowerShell session that should keep the login.
$uploader = Join-Path $PSScriptRoot 'upload_to_firebase.py'
$python = Get-Command python -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $python) {
    Write-Error 'Python was not found on PATH.'
    exit 1
}

# In PowerShell versions that support it, handle native exit codes explicitly.
$PSNativeCommandUseErrorActionPreference = $false
$session = $global:TopicKathaFirebaseUploadSession
if (-not $session -or $session.ExpiresAt -le [DateTimeOffset]::UtcNow.AddMinutes(2)) {
    $previousRefresh = $env:KATHA_UPLOAD_REFRESH_TOKEN
    try {
        $env:KATHA_UPLOAD_REFRESH_TOKEN = $session.RefreshToken
        $response = & $python.Source $uploader '--session-auth'
        $status = $LASTEXITCODE
        if ($status -eq 3 -and $session) {
            $global:TopicKathaFirebaseUploadSession = $null
            $env:KATHA_UPLOAD_REFRESH_TOKEN = $null
            $response = & $python.Source $uploader '--session-auth'
            $status = $LASTEXITCODE
        }
        if ($status -ne 0) { exit $status }
        $auth = $response | ConvertFrom-Json -ErrorAction Stop
        $session = @{
            IdToken = $auth.idToken
            RefreshToken = $auth.refreshToken
            ExpiresAt = [DateTimeOffset]::UtcNow.AddSeconds([int]$auth.expiresIn)
        }
        $global:TopicKathaFirebaseUploadSession = $session
    }
    finally {
        $env:KATHA_UPLOAD_REFRESH_TOKEN = $previousRefresh
    }
}

$previousId = $env:KATHA_UPLOAD_ID_TOKEN
try {
    $env:KATHA_UPLOAD_ID_TOKEN = $session.IdToken
    & $python.Source $uploader @args
    $status = $LASTEXITCODE
}
finally {
    $env:KATHA_UPLOAD_ID_TOKEN = $previousId
}
exit $status
