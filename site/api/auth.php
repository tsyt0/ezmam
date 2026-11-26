<?php
// Регистрация, вход, выход и редактирование профиля.
// Обращение: api/auth.php?action=me | register | login | logout | profile | notifications

require __DIR__ . '/db.php';

$action = $_GET['action'] ?? 'me';

// Кто сейчас авторизован (используется каждой страницей при загрузке)
if ($action === 'me') {
    $user = currentUser();
    respond(['ok' => true, 'user' => $user ? publicUser($user) : null]);
}

// Внутренние уведомления пользователя (последние 20); после выдачи помечаются прочитанными
if ($action === 'notifications') {
    $user = requireUser();
    $rows = query(
        "SELECT message, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i') AS createdAt, is_read AS isRead
           FROM notifications WHERE user_id = ? ORDER BY created_at DESC, notification_id DESC LIMIT 20",
        [$user['user_id']]
    )->fetchAll();
    query('UPDATE notifications SET is_read = TRUE WHERE user_id = ? AND is_read = FALSE', [$user['user_id']]);
    foreach ($rows as &$row) {
        $row['isRead'] = (bool) $row['isRead'];
    }
    respond(['ok' => true, 'notifications' => $rows]);
}

requirePost();
$in = input();

if ($action === 'register') {
    // Авторизованный пользователь не может регистрироваться повторно
    if (currentUser()) {
        fail('Вы уже вошли в аккаунт. Чтобы зарегистрировать нового пользователя, сначала выйдите.', 409);
    }

    $firstName = str($in, 'firstName');
    $lastName  = str($in, 'lastName');
    $email     = mb_strtolower(str($in, 'email'));
    $phone     = normalizePhone(str($in, 'phone'));
    $birthday  = str($in, 'birthday');
    $password  = (string) ($in['password'] ?? '');
    $confirm   = (string) ($in['confirm'] ?? '');

    // Собираем ошибки по всем полям, чтобы показать их сразу
    $errors = array_filter([
        'firstName' => checkName($firstName, 'имя'),
        'lastName'  => checkName($lastName, 'фамилию'),
        'email'     => checkEmail($email),
        'phone'     => $phone === null ? 'Введите номер в формате +7 (900) 000-00-00.' : null,
        'birthday'  => checkBirthday($birthday),
        'password'  => checkPassword($password),
        'confirm'   => $password !== $confirm ? 'Пароли не совпадают.' : null,
        'consent'   => empty($in['consent']) ? 'Необходимо согласие на обработку персональных данных.' : null,
    ]);
    if (!$errors && query('SELECT 1 FROM users WHERE email = ?', [$email])->fetch()) {
        $errors['email'] = 'Пользователь с такой почтой уже зарегистрирован.';
    }
    if ($errors) {
        fail('Проверьте правильность заполнения формы.', 422, $errors);
    }

    // Пароль в базу не попадает — сохраняется только его хеш.
    // Новый пользователь всегда получает роль «Посетитель».
    query(
        'INSERT INTO users (first_name, last_name, phone, email, birth_date, password_hash, role_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)',
        [$firstName, $lastName, $phone, $email, $birthday ?: null,
         password_hash($password, PASSWORD_DEFAULT), ROLE_VISITOR]
    );

    session_regenerate_id(true);
    $_SESSION['user_id'] = (int) db()->lastInsertId();
    respond(['ok' => true, 'message' => 'Регистрация прошла успешно.', 'user' => publicUser(currentUser())]);
}

if ($action === 'login') {
    // Повторная авторизация запрещена, пока пользователь не вышел
    if ($user = currentUser()) {
        fail('Вы уже авторизованы как ' . $user['email'] . '. Сначала выйдите из аккаунта.', 409);
    }

    $email    = mb_strtolower(str($in, 'email'));
    $password = (string) ($in['password'] ?? '');

    $errors = array_filter([
        'email'    => checkEmail($email),
        'password' => $password === '' ? 'Введите пароль.' : null,
    ]);
    if ($errors) {
        fail('Проверьте правильность заполнения формы.', 422, $errors);
    }

    // Войти может только пользователь, который есть в таблице users
    $row = query('SELECT user_id, password_hash, account_status FROM users WHERE email = ?', [$email])->fetch();
    if (!$row || !password_verify($password, $row['password_hash'])) {
        fail('Неверная электронная почта или пароль.', 401);
    }
    if ($row['account_status'] !== 'Активна') {
        fail('Учётная запись заблокирована. Обратитесь к администратору.', 403);
    }

    session_regenerate_id(true); // новая сессия после входа — защита от подмены идентификатора
    $_SESSION['user_id'] = (int) $row['user_id'];
    if (!empty($in['remember'])) {
        // «Запомнить меня»: cookie сессии живёт 30 дней, а не до закрытия браузера
        setcookie(session_name(), session_id(), [
            'expires' => time() + 30 * 24 * 3600, 'path' => '/', 'httponly' => true, 'samesite' => 'Lax',
        ]);
    }
    respond(['ok' => true, 'message' => 'Вход выполнен.', 'user' => publicUser(currentUser())]);
}

if ($action === 'logout') {
    $_SESSION = [];
    setcookie(session_name(), '', ['expires' => time() - 3600, 'path' => '/']);
    session_destroy();
    respond(['ok' => true, 'message' => 'Вы вышли из аккаунта.']);
}

if ($action === 'profile') {
    $user = requireUser();

    $firstName = str($in, 'firstName');
    $lastName  = str($in, 'lastName');
    $phone     = normalizePhone(str($in, 'phone'));
    $birthday  = str($in, 'birthday');

    $errors = array_filter([
        'firstName' => checkName($firstName, 'имя'),
        'lastName'  => checkName($lastName, 'фамилию'),
        'phone'     => $phone === null ? 'Введите номер в формате +7 (900) 000-00-00.' : null,
        'birthday'  => checkBirthday($birthday),
    ]);
    if ($errors) {
        fail('Проверьте правильность заполнения формы.', 422, $errors);
    }

    // Изменяется только собственная запись — user_id берётся из сессии, а не из формы
    query(
        'UPDATE users SET first_name = ?, last_name = ?, phone = ?, birth_date = ? WHERE user_id = ?',
        [$firstName, $lastName, $phone, $birthday ?: null, $user['user_id']]
    );
    respond(['ok' => true, 'message' => 'Изменения сохранены.', 'user' => publicUser(currentUser())]);
}

fail('Неизвестное действие.', 404);
