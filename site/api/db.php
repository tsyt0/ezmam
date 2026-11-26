<?php
// Общие функции для всех файлов API: подключение к базе, сессия,
// чтение входных данных, ответ в формате JSON и проверка прав.

declare(strict_types=1);

// Роли — значения role_id из таблицы roles
const ROLE_VISITOR = 1;
const ROLE_ADMIN   = 2;
const ROLE_TEACHER = 3;

// Статусы записи, при которых она считается активной
const ACTIVE_STATUSES = ['Новая', 'Подтверждена'];

session_set_cookie_params(['httponly' => true, 'samesite' => 'Lax', 'path' => '/']);
session_start();

// Отправляет ответ в формате JSON и завершает работу скрипта
function respond(array $data, int $code = 200): never
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

// Ответ с ошибкой: текст сообщения и, при необходимости, ошибки по полям формы
function fail(string $message, int $code = 400, array $fields = []): never
{
    respond(['ok' => false, 'error' => $message, 'fields' => (object) $fields], $code);
}

// Подключение к MySQL через PDO (создаётся один раз)
function db(): PDO
{
    static $pdo = null;
    if ($pdo === null) {
        $c = require __DIR__ . '/config.php';
        try {
            $pdo = new PDO(
                "mysql:host={$c['host']};port={$c['port']};dbname={$c['name']};charset=utf8mb4",
                $c['user'],
                $c['pass'],
                [
                    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                    PDO::ATTR_EMULATE_PREPARES => false,
                ]
            );
            // Время в запросах (NOW(), CURDATE()) и в PHP считается по часовому поясу центра
            $pdo->exec("SET time_zone = '{$c['timezone']}'");
            date_default_timezone_set('Etc/GMT' . ($c['timezone'][0] === '+' ? '-' : '+') . (int) substr($c['timezone'], 1, 2));
        } catch (PDOException $e) {
            fail('Не удалось подключиться к базе данных. Проверьте, что MySQL запущен и база cultural_center создана.', 500);
        }
    }
    return $pdo;
}

// Выполняет подготовленный запрос — значения подставляются отдельно от текста SQL,
// поэтому SQL-инъекция невозможна
function query(string $sql, array $params = []): PDOStatement
{
    $st = db()->prepare($sql);
    $st->execute($params);
    return $st;
}

// Данные, присланные страницей в теле запроса (JSON)
function input(): array
{
    $data = json_decode(file_get_contents('php://input') ?: '', true);
    return is_array($data) ? $data : [];
}

function str(array $data, string $key): string
{
    return trim((string) ($data[$key] ?? ''));
}

function requirePost(): void
{
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        fail('Этот запрос нужно отправлять методом POST.', 405);
    }
}

// Текущий пользователь из сессии; данные каждый раз читаются из базы,
// поэтому блокировка или смена роли действуют сразу
function currentUser(): ?array
{
    if (empty($_SESSION['user_id'])) {
        return null;
    }
    $user = query(
        'SELECT u.user_id, u.first_name, u.last_name, u.phone, u.email, u.birth_date,
                u.role_id, r.role_name, u.account_status
           FROM users u JOIN roles r ON r.role_id = u.role_id
          WHERE u.user_id = ?',
        [$_SESSION['user_id']]
    )->fetch();
    if (!$user || $user['account_status'] !== 'Активна') {
        $_SESSION = [];
        return null;
    }
    return $user;
}

// Требует авторизации и, если указаны роли, одной из этих ролей
function requireUser(int ...$roles): array
{
    $user = currentUser();
    if (!$user) {
        fail('Войдите в аккаунт, чтобы продолжить.', 401);
    }
    if ($roles && !in_array((int) $user['role_id'], $roles, true)) {
        fail('Недостаточно прав для этого действия.', 403);
    }
    return $user;
}

// Занятие, время которого истекло, автоматически получает статус «Завершено» —
// администратору не нужно закрывать занятия вручную. Вызывается перед выдачей расписания.
function finishPastLessons(): void
{
    query("UPDATE lessons SET lesson_status = 'Завершено'
            WHERE lesson_status IN ('Запланировано', 'Перенесено')
              AND TIMESTAMP(lesson_date, end_time) < NOW()");

    // Заявка, которую не успели подтвердить до конца занятия, закрывается.
    // Если она была оплачена, триггер trg_enrollment_refund вернёт деньги.
    query("UPDATE enrollments e JOIN lessons l ON l.lesson_id = e.lesson_id
              SET e.enrollment_status = 'Отменена системой', e.cancelled_at = NOW(),
                  e.rejection_reason = 'Заявка не подтверждена до окончания занятия'
            WHERE e.enrollment_status = 'Новая' AND l.lesson_status = 'Завершено'");
}

// Страница личного кабинета, соответствующая роли
function cabinetFor(int $roleId): string
{
    return match ($roleId) {
        ROLE_ADMIN => 'admin.html',
        ROLE_TEACHER => 'teacher.html',
        default => 'account.html',
    };
}

// Данные пользователя в том виде, в котором их получает страница
function publicUser(array $u): array
{
    return [
        'id' => (int) $u['user_id'],
        'firstName' => $u['first_name'],
        'lastName' => $u['last_name'],
        'fullName' => trim($u['first_name'] . ' ' . $u['last_name']),
        'email' => $u['email'],
        'phone' => $u['phone'],
        'birthday' => $u['birth_date'],
        'roleId' => (int) $u['role_id'],
        'role' => $u['role_name'],
        'cabinet' => cabinetFor((int) $u['role_id']),
    ];
}

// ---------- Проверка полей форм (повторяет проверки на стороне JavaScript) ----------

function checkName(string $value, string $label): ?string
{
    if ($value === '') return "Укажите $label.";
    if (!preg_match('/^[A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё \-]{1,79}$/u', $value)) {
        return 'Допустимы только буквы, пробел и дефис, от 2 до 80 символов.';
    }
    return null;
}

function checkEmail(string $value): ?string
{
    if ($value === '') return 'Укажите электронную почту.';
    if (mb_strlen($value) > 254 || !filter_var($value, FILTER_VALIDATE_EMAIL)) {
        return 'Некорректный адрес электронной почты.';
    }
    return null;
}

// Телефон приводится к виду +7 (900) 111-22-33; null — номер некорректен
function normalizePhone(string $value): ?string
{
    $d = preg_replace('/\D/', '', $value);
    if (strlen($d) === 11 && ($d[0] === '7' || $d[0] === '8')) {
        $d = substr($d, 1);
    }
    if (strlen($d) !== 10) return null;
    return sprintf('+7 (%s) %s-%s-%s', substr($d, 0, 3), substr($d, 3, 3), substr($d, 6, 2), substr($d, 8, 2));
}

function checkBirthday(string $value): ?string
{
    if ($value === '') return null; // необязательное поле
    $date = DateTime::createFromFormat('!Y-m-d', $value);
    if (!$date || $date->format('Y-m-d') !== $value) return 'Некорректная дата.';
    if ($date > new DateTime('today')) return 'Дата рождения не может быть в будущем.';
    if ($date < new DateTime('1900-01-01')) return 'Проверьте год рождения.';
    return null;
}

function checkPassword(string $value): ?string
{
    if (mb_strlen($value) < 6) return 'Пароль должен быть не короче 6 символов.';
    if (strlen($value) > 72) return 'Пароль слишком длинный.';
    if (!preg_match('/\p{L}/u', $value) || !preg_match('/\d/', $value)) {
        return 'Пароль должен содержать буквы и цифры.';
    }
    return null;
}

function validDate(string $value): bool
{
    $d = DateTime::createFromFormat('!Y-m-d', $value);
    return $d && $d->format('Y-m-d') === $value;
}

function validTime(string $value): bool
{
    return (bool) preg_match('/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/', $value);
}

// Текст ошибки, которую вернула хранимая процедура или триггер (SIGNAL SQLSTATE '45000')
function dbMessage(PDOException $e, string $default): string
{
    return ($e->errorInfo[0] ?? '') === '45000' ? (string) $e->errorInfo[2] : $default;
}
