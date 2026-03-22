@echo off
echo ============================================
echo   YT Downloader - Auto Setup
echo ============================================
echo.

echo [1/3] Installing Node packages...
call npm install express cors
echo Done!
echo.

echo [2/3] Downloading yt-dlp.exe...
curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe -o yt-dlp.exe
echo Done!
echo.

echo [3/3] Checking yt-dlp...
.\yt-dlp.exe --version
echo.

echo ============================================
echo   Setup complete! Now run: node server.js
echo ============================================
pause
