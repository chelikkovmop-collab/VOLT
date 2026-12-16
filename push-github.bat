@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  Заливаю проект «Вольт» на GitHub
echo.
where git >nul 2>&1
if errorlevel 1 (
  echo  Git не найден. Установите его: https://git-scm.com/download/win
  goto fail
)
if not exist ".git" git init -b main
git config user.name >nul 2>&1 || git config user.name "Volt"
git config user.email >nul 2>&1 || git config user.email "volt@users.noreply.github.com"
git add -A
git commit -m "Магазин Вольт: обновление" >nul 2>&1
git remote get-url origin >nul 2>&1
if errorlevel 1 if exist "github-url.txt" (
  set /p REPO=<github-url.txt
  call git remote add origin %%REPO%%
)
git remote get-url origin >nul 2>&1
if errorlevel 1 (
  echo  Создайте на github.com пустой репозиторий volt-shop без README,
  echo  скопируйте его ссылку, например https://github.com/ВАШ_НИК/volt-shop.git
  echo.
  set /p REPO=" Вставьте ссылку и нажмите Enter: "
  call git remote add origin %%REPO%%
)
echo.
echo  Отправляю файлы. Если откроется окно входа GitHub, войдите в браузере.
git fetch origin >nul 2>&1
git rev-parse --verify origin/main >nul 2>&1 && git pull origin main --allow-unrelated-histories --no-edit -X ours
git push -u origin main
if errorlevel 1 goto fail
echo.
echo  Готово: код на GitHub. Если Render уже подключён, сайт обновится сам через пару минут.
pause
exit /b 0
:fail
echo.
echo  Не получилось. Сделайте скриншот этого окна.
pause
