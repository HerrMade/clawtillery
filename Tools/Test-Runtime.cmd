@echo off
setlocal
pushd "%~dp0.."
"runtime\node\node.exe" --no-addons --test --test-isolation=none runtime\Match.test.cjs Tools\Scene.test.cjs Tools\Voice.test.cjs Tools\Looks.test.cjs Tools\Sight.test.cjs Tools\Close.test.cjs Tools\Story.test.cjs Tools\Acting.test.cjs Tools\Impact.test.cjs
set "rc=%ERRORLEVEL%"
popd
exit /b %rc%
