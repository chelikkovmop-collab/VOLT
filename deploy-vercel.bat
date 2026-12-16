@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  Шаг 1 из 3: вход в Vercel.
echo  Если откроется браузер: нажмите Continue with GitHub и Allow Access.
echo.
call npx --yes vercel@latest whoami >nul 2>&1
if errorlevel 1 call npx --yes vercel@latest login
if errorlevel 1 goto fail
echo.
echo  Шаг 2 из 3: проект volt-shop на Vercel...
if exist ".vercel\project.json" goto deploy
call npx --yes vercel@latest project add volt-shop >nul 2>&1
call npx --yes vercel@latest link --yes --project volt-shop
if errorlevel 1 goto fail
:deploy
echo.
echo  Шаг 3 из 3: публикую сайт «Вольт»...
echo.
call npx --yes vercel@latest deploy --prod --yes
if errorlevel 1 goto fail
echo.
echo  Готово. Ссылка на сайт выше, в строке Production или Aliased.
pause
exit /b 0
:fail
echo.
echo  Не получилось. Сделайте скриншот этого окна.
pause
