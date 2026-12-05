@echo off
setlocal enabledelayedexpansion

:: TwoTrack release: version -> package.json -> build/zip -> CHANGELOG -> commit -> tag -> push
:: Version comes from the argument (release.bat 0.2.0) or git-cliff (feat/fix commits since last tag).
:: Gate is build+zip; run "pnpm verify" first if you also want typecheck/test/e2e.

:: === Get project name from current directory ===
for %%I in ("%CD%") do set "PROJECT_NAME=%%~nxI"

:: === Version determination ===
if not "%~1"=="" (
    set V=%~1
    echo === [1/8] Using provided version: !V! ===
) else (
    echo === [1/8] Computing next version from git-cliff... ===
    for /f "delims=" %%i in ('git-cliff --config cliff.toml --bumped-version --offline 2^>nul') do set "AUTO_V=%%i"
    if not defined AUTO_V (
        echo [ERROR] git-cliff --bumped-version failed. No conventional commits since last tag?
        exit /b 1
    )
    :: for /f mangles "--abbrev=0" (git sees it as object name 0), so use a temp file like Friday does
    git describe --tags --abbrev=0 > "%TEMP%\%PROJECT_NAME%_prev_tag.tmp" 2>nul
    set "CUR_TAG="
    if exist "%TEMP%\%PROJECT_NAME%_prev_tag.tmp" set /p CUR_TAG=<"%TEMP%\%PROJECT_NAME%_prev_tag.tmp"
    del "%TEMP%\%PROJECT_NAME%_prev_tag.tmp" >nul 2>nul
    if defined CUR_TAG (
        set "NORM_AUTO=!AUTO_V:v=!"
        set "NORM_CUR=!CUR_TAG:v=!"
        if "!NORM_AUTO!"=="!NORM_CUR!" (
            echo [ERROR] No feat/fix/breaking commits since !CUR_TAG!. Aborting.
            exit /b 1
        )
    )
    set V=!AUTO_V!
)

:: Strip leading v prefix if present (auto-compute may return "v1.1.0")
if "!V:~0,1!"=="v" set "V=!V:~1!"
set TAG=v%V%

:: === Preflight ===
git rev-parse --verify --quiet refs/tags/%TAG% >nul 2>nul
if not errorlevel 1 (
    echo [ERROR] Tag %TAG% already exists locally. Aborting.
    exit /b 1
)

git remote get-url origin >nul 2>nul
if errorlevel 1 (
    echo [ERROR] No 'origin' remote. Run: git remote add origin ^<url^>
    exit /b 1
)

:: Check git-cliff, install via uv tool if missing
where git-cliff >nul 2>nul
if errorlevel 1 (
    echo git-cliff not found. Attempting uv tool install...
    uv tool install git-cliff
    if errorlevel 1 (
        echo [ERROR] uv tool install git-cliff failed
        exit /b 1
    )
)

echo === [2/8] Bump package.json to %V% ===
node scripts/set-version.mjs %V%
if errorlevel 1 exit /b 1

echo === [3/8] Build and zip (gate) ===
call pnpm build
if errorlevel 1 exit /b 1
call pnpm zip
if errorlevel 1 exit /b 1

echo === [4/8] Export release notes ===
git-cliff --config cliff.toml --tag %TAG% --unreleased --offline --strip all > .release_notes.tmp
if errorlevel 1 (
    echo [ERROR] git-cliff release notes failed
    exit /b 1
)

echo === [5/8] Generate CHANGELOG.md ===
git-cliff --config cliff.toml --tag %TAG% --offline --output CHANGELOG.md
if errorlevel 1 exit /b 1

echo === [6/8] Commit release ===
git add package.json CHANGELOG.md
git diff --cached --quiet
if not errorlevel 1 (
    echo [ERROR] Nothing staged — package.json already at %V%? Aborting.
    del .release_notes.tmp >nul 2>nul
    exit /b 1
)
git commit -m "chore(release): prepare for %TAG%"
if errorlevel 1 exit /b 1

echo === [7/8] Create tag %TAG% ===
git -c "core.commentChar=;" tag -a %TAG% -F .release_notes.tmp
if errorlevel 1 exit /b 1

echo === [8/8] Push to origin ===
git push origin HEAD:main --tags
if errorlevel 1 exit /b 1

del .release_notes.tmp >nul 2>nul

echo.
echo Done: %TAG% released. Artifact: .output\twotrack-%V%-chrome.zip
echo.
