# Проверка README (README.md и README.ru.md)

Протокол ручной проверки README. Автоматическая часть повторяется тестом
`tests/acceptance/299-readme-jury.test.mjs` при каждом прогоне приёмочных тестов.

## Версия

- Проверялся `main` на коммите `af4c78daade40707ce098584497f6c893c1d3e9f` плюс правки README и скриншотов из ветки `docs/portfolio-readme` (продуктовый код не менялся).
- Дата: 19 декабря 2026 г. ОС: Windows 11, Node.js v22.24.0, npm из комплекта Node, Docker 29.10.

Публичный стенд времён хакатона отключён; README обещает только локальный запуск.

## Основной запуск из чистой папки

```sh
git clone https://github.com/GredesCerber/employee-feedback.git clean && cd clean
npm run demo -- --api-port 3000 --web-port 5173
```

| Проверка | Результат |
|---|---|
| установка зависимостей из lockfile, сборка API и веба | успешно, около двух минут на первом запуске |
| `GET http://127.0.0.1:5173/api/health` | `200` |
| `GET http://127.0.0.1:5173/` | экран входа, быстрый вход за любую роль работает |
| остановка Ctrl+C | оба процесса остановлены |

## Docker Compose из чистой папки

```sh
docker compose up --build -d
docker compose down
```

| Проверка | Результат |
|---|---|
| сборка образов `api` и `web`, healthcheck API | `Healthy` |
| `GET http://localhost:8080/api/health` | `200`, `{"status":"ok","version":"0.1.0"}` |
| `GET http://localhost:8080/` | `200` |

## Скриншоты

```sh
npm --prefix tests/e2e ci
npm --prefix tests/e2e run e2e:install
# английские снимки для README.md: английские демо-данные и английский интерфейс
npm run demo -- --api-port 3000 --web-port 5173 --no-install --seed-lang en
node infra/screenshots/capture.mjs --lang en --base-url http://127.0.0.1:5173
# русские снимки для README.ru.md: перезапустить демо на исходном seed
npm run demo -- --api-port 3000 --web-port 5173 --no-install --seed-reset
node infra/screenshots/capture.mjs --lang ru --base-url http://127.0.0.1:5173
```

Скрипт в Chromium (viewport 1280×860, deviceScaleFactor 2, локаль en-US или ru-RU, светлая тема) снимает экран
входа, входит как сотрудник закупок и проходит демо-путь на синтетических данных: подача → уточнение →
ответ автора → решение. Подписи элементов скрипт берёт из каталога интерфейса `web/src/i18n/translations.json`.
Восемь экранов сохраняются в `docs/screenshots/<lang>/` (`00-login` … `07-dashboard`).
Перед повторным снятием перезапустите демо или нажмите «Сбросить демо». Снимки просмотрены вручную:
на экранах только синтетические данные и демо-пользователи.

## Анимация демо

```sh
npm --prefix api ci && npm --prefix web ci
node infra/screenshots/record-demo.mjs            # обе версии; --lang en|ru — одна
```

Скрипт сам запускает демо на свободных портах (en — `--seed-lang en`, ru — `--seed-reset`), проходит сценарий
настоящими кликами в Chromium 960×640 и собирает `docs/demo/demo-<lang>.gif` (около 30 с, меньше 5 МБ) через
ffmpeg в два прохода палитры. Нужны Playwright из `tests/e2e` и ffmpeg в PATH. Кадры просмотрены вручную
22 декабря 2026 г.: только синтетические данные и демо-пользователи.

## Ссылки, данные, секреты

| Проверка | Как | Результат |
|---|---|---|
| локальные ссылки и картинки обоих README открываются | тест `299-readme-jury`: каждый относительный путь существует, картинки — PNG в `docs/screenshots/en/` и `docs/screenshots/ru/` | нет битых ссылок |
| якоря оглавления (README.ru.md) | тест сверяет якоря с заголовками | все ведут на заголовки |
| localhost как публичное демо | тест: нет ссылок `](http://localhost…)` / `127.0.0.1`; адреса даны только в блоках кода | нет |
| обещания недоступного хостинга | тест: нет `onrender.com` ни в одной версии README | нет |
| токены и почта | тест: нет `sk-ant-`, `ghp_`, `github_pat_`, адресов почты | нет |
| личные данные | вручную: только GitHub-логины команды и синтетические роли | нет |

## Команды проверки

```sh
node --test tests/acceptance/299-readme-jury.test.mjs
```
