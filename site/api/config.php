<?php
// Настройки подключения к MySQL.
// Значения по умолчанию подходят для XAMPP / OpenServer:
// сервер localhost, пользователь root, пароль пустой.
return [
    'host' => getenv('DB_HOST') ?: 'localhost',
    'port' => getenv('DB_PORT') ?: '3306',
    'name' => getenv('DB_NAME') ?: 'cultural_center',
    'user' => getenv('DB_USER') ?: 'root',
    'pass' => getenv('DB_PASS') !== false ? getenv('DB_PASS') : '',
    // Часовой пояс культурного центра (Москва). От него зависит, когда занятие считается начавшимся
    // и завершённым; на хостинге сервер часто работает по другому времени.
    'timezone' => '+03:00',
];
