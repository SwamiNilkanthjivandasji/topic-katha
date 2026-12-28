# Upload Katha files to Firebase without asking for ID/password on every run.
#
# How the login is remembered:
#   1. In this PowerShell session ($global:TopicKathaFirebaseUploadSession), so
#      running this script again in the same PowerShell does not ask again.
#   2. As a DPAPI-encrypted Firebase refresh token under
#      %LOCALAPPDATA%\TopicKatha, so even a newly opened PowerShell (or a
#      script launched as its own process) does not ask again.
# The password itself is never saved. Run with -Logout to forget the saved
# login, or -ForceLogin to sign in with a different account. Any other
# arguments (for example --delete-stale or --prefer-local) are passed
# through to upload_to_firebase.py unchanged.
#
# IMPORTANT: this script must not end with `exit`. When a .ps1 file is run
# from an interactive PowerShell prompt, `exit` closes that whole PowerShell
# session and destroys the remembered login. It therefore uses `return` and
# reports the result through $LASTEXITCODE instead.

$uploader = Join-Path $PSScriptRoot 'upload_to_firebase.py'
$python = Get-Command python -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $python) {
    Write-Host 'Python was not found on PATH.' -ForegroundColor Red
    $global:LASTEXITCODE = 1
    return
}

# In PowerShell versions that support it, handle native exit codes explicitly.
$PSNativeCommandUseErrorActionPreference = $false

# --- arguments -------------------------------------------------------------
$forceLogin = $false
$logout = $false
$uploaderArgs = @()
foreach ($arg in $args) {
    if ([string]$arg -match '^-{1,2}ForceLogin$') {
        $forceLogin = $true
    }
    elseif ([string]$arg -match '^-{1,2}Logout$') {
        $logout = $true
    }
    else {
        $uploaderArgs += $arg
    }
}

# --- saved refresh token (DPAPI-encrypted, current Windows user only) ------
$cacheDir = Join-Path $env:LOCALAPPDATA 'TopicKatha'
$cacheFile = Join-Path $cacheDir 'firebase-refresh-token.dpapi'

function Get-TopicKathaCachedRefreshToken {
    try {
        if (-not (Test-Path -LiteralPath $cacheFile)) { return $null }
        $encrypted = (Get-Content -LiteralPath $cacheFile -Raw -ErrorAction Stop).Trim()
        if (-not $encrypted) { return $null }
        $secure = ConvertTo-SecureString $encrypted -ErrorAction Stop
        $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
        try {
            return [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
        }
        finally {
            [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
        }
    }
    catch {
        return $null
    }
}

function Save-TopicKathaCachedRefreshToken {
    param([string]$RefreshToken)
    if (-not $RefreshToken) { return }
    try {
        New-Item -ItemType Directory -Force -Path $cacheDir | Out-Null
        $secure = ConvertTo-SecureString $RefreshToken -AsPlainText -Force
        ConvertFrom-SecureString $secure |
            Set-Content -LiteralPath $cacheFile -Encoding ASCII -NoNewline
    }
    catch {
        Write-Warning 'Login could not be saved for next time; you may be asked again in a new PowerShell.'
    }
}

function Clear-TopicKathaSavedLogin {
    $global:TopicKathaFirebaseUploadSession = $null
    Remove-Item -LiteralPath $cacheFile -Force -ErrorAction SilentlyContinue
}

if ($logout) {
    Clear-TopicKathaSavedLogin
    Write-Host 'Saved Firebase login forgotten. Next upload will ask for ID and password.'
    $global:LASTEXITCODE = 0
    return
}

# --- reuse the login from this session if it is still valid ----------------
$session = $global:TopicKathaFirebaseUploadSession
if ($forceLogin) {
    Clear-TopicKathaSavedLogin
    $session = $null
}

$needsAuth = (-not $session -or -not $session.IdToken -or
    $session.ExpiresAt -le [DateTimeOffset]::UtcNow.AddMinutes(5))

if ($needsAuth) {
    $refreshToken = $null
    if (-not $forceLogin) {
        if ($session -and $session.RefreshToken) {
            $refreshToken = $session.RefreshToken
        }
        if (-not $refreshToken) {
            $refreshToken = Get-TopicKathaCachedRefreshToken
        }
    }

    $auth = $null
    $status = 1
    # First try the remembered refresh token (no prompt). Only if Firebase
    # says it has expired/been revoked (exit code 3) do we ask for the
    # ID and password, once, and remember the new login.
    for ($attempt = 0; $attempt -lt 2; $attempt++) {
        $previousRefresh = $env:KATHA_UPLOAD_REFRESH_TOKEN
        try {
            $env:KATHA_UPLOAD_REFRESH_TOKEN = $refreshToken
            $response = & $python.Source $uploader '--session-auth'
            $status = $LASTEXITCODE
        }
        finally {
            $env:KATHA_UPLOAD_REFRESH_TOKEN = $previousRefresh
        }

        if ($status -eq 0) {
            try {
                $auth = $response | ConvertFrom-Json -ErrorAction Stop
            }
            catch {
                $status = 1
            }
            break
        }
        if ($status -eq 3 -and $refreshToken) {
            Clear-TopicKathaSavedLogin
            $refreshToken = $null
            continue
        }
        break
    }

    if (-not $auth) {
        if (-not $status) { $status = 1 }
        $global:LASTEXITCODE = $status
        return
    }

    $session = @{
        IdToken      = $auth.idToken
        RefreshToken = $auth.refreshToken
        ExpiresAt    = [DateTimeOffset]::UtcNow.AddSeconds([int]$auth.expiresIn)
    }
    $global:TopicKathaFirebaseUploadSession = $session
    Save-TopicKathaCachedRefreshToken $session.RefreshToken
}

# --- upload ------------------------------------------------------------------
$previousId = $env:KATHA_UPLOAD_ID_TOKEN
try {
    $env:KATHA_UPLOAD_ID_TOKEN = $session.IdToken
    & $python.Source $uploader @uploaderArgs
    $status = $LASTEXITCODE
}
finally {
    $env:KATHA_UPLOAD_ID_TOKEN = $previousId
}

# No `exit` here: that would close the user's PowerShell session and forget
# the login. `return` hands control back to the same prompt.
$global:LASTEXITCODE = $status
return
