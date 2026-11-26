<?php
// Панель администратора: заявки, кружки, расписание, пользователи и статистика.
// GET  api/admin.php                       — все данные панели одним ответом
// POST api/admin.php?action=...            — изменение данных (только администратор)

require __DIR__ . '/db.php';

$user = requireUser(ROLE_ADMIN);
$action = $_GET['action'] ?? 'overview';

if ($action === 'overview') {
    finishPastLessons();

    // --- Заявки ---
    $enrollments = query(
        "SELECT e.enrollment_id AS id, e.enrollment_status AS status, e.rejection_reason AS reason,
                DATE_FORMAT(e.created_at, '%Y-%m-%d %H:%i') AS createdAt,
                CONCAT(u.first_name, ' ', u.last_name) AS userName, u.email, u.phone,
                c.club_id AS clubId, c.name AS club, l.lesson_id AS lessonId, l.lesson_date AS date,
                TIME_FORMAT(l.start_time, '%H:%i') AS start, a.free_places AS free,
                p.amount AS payAmount, p.payment_status AS payStatus
           FROM enrollments e
           LEFT JOIN payments p ON p.enrollment_id = e.enrollment_id
           JOIN users u ON u.user_id = e.user_id
           JOIN lessons l ON l.lesson_id = e.lesson_id
           JOIN clubs c ON c.club_id = l.club_id
           JOIN lesson_availability a ON a.lesson_id = l.lesson_id
          ORDER BY e.created_at DESC, e.enrollment_id DESC"
    )->fetchAll();

    // --- Кружки ---
    $clubs = query(
        "SELECT c.club_id AS id, c.name, c.description, c.direction_id AS directionId, d.name AS direction,
                c.teacher_id AS teacherId, t.full_name AS teacher, c.age_min AS ageMin, c.age_max AS ageMax,
                c.duration_minutes AS duration, c.price, c.group_capacity AS capacity,
                c.availability_status AS status
           FROM clubs c
           JOIN directions d ON d.direction_id = c.direction_id
           JOIN teachers t ON t.teacher_id = c.teacher_id
          ORDER BY c.name"
    )->fetchAll();

    // --- Расписание ---
    $lessons = query(
        "SELECT l.lesson_id AS id, l.club_id AS clubId, c.name AS club, t.full_name AS teacher,
                l.room_id AS roomId, r.room_number AS room, l.lesson_date AS date,
                TIME_FORMAT(l.start_time, '%H:%i') AS start, TIME_FORMAT(l.end_time, '%H:%i') AS end,
                l.capacity, a.confirmed_count AS confirmed, a.free_places AS free, l.lesson_status AS status
           FROM lessons l
           JOIN clubs c ON c.club_id = l.club_id
           JOIN teachers t ON t.teacher_id = l.teacher_id
           JOIN rooms r ON r.room_id = l.room_id
           JOIN lesson_availability a ON a.lesson_id = l.lesson_id
          ORDER BY l.lesson_date DESC, l.start_time DESC"
    )->fetchAll();

    // --- Пользователи ---
    $users = query(
        "SELECT u.user_id AS id, CONCAT(u.first_name, ' ', u.last_name) AS name, u.email, u.phone,
                u.role_id AS roleId, r.role_name AS role, u.account_status AS status,
                DATE_FORMAT(u.registered_at, '%Y-%m-%d') AS registeredAt
           FROM users u JOIN roles r ON r.role_id = u.role_id
          ORDER BY u.registered_at DESC, u.user_id DESC"
    )->fetchAll();

    // --- Статистика по кружкам: занятия, места, подтверждённые записи, посещаемость,
    //     выручка (платежи со статусом «Оплачен») и возвраты (таблица payments) ---
    $clubStats = query(
        "SELECT c.club_id AS id, c.name, d.name AS direction, c.price,
                COUNT(DISTINCT l.lesson_id) AS lessons,
                COALESCE(SUM(x.capacity), 0) AS places,
                COALESCE(SUM(x.total), 0) AS total,
                COALESCE(SUM(x.confirmed), 0) AS confirmed,
                COALESCE(SUM(x.cancelled), 0) AS cancelled,
                COALESCE(SUM(x.attended), 0) AS attended,
                COALESCE(SUM(x.marked), 0) AS marked,
                COALESCE(MAX(m.revenue), 0) AS revenue,
                COALESCE(MAX(m.refunded), 0) AS refunded
           FROM clubs c
           JOIN directions d ON d.direction_id = c.direction_id
           LEFT JOIN lessons l ON l.club_id = c.club_id AND l.lesson_status <> 'Отменено'
           LEFT JOIN (
                SELECT l2.lesson_id, l2.capacity,
                       COUNT(e.enrollment_id) AS total,
                       SUM(e.enrollment_status = 'Подтверждена') AS confirmed,
                       SUM(e.enrollment_status IN ('Отменена', 'Отменена системой', 'Отклонена')) AS cancelled,
                       SUM(at.attendance_status = 'Присутствовал') AS attended,
                       COUNT(at.attendance_id) AS marked
                  FROM lessons l2
                  LEFT JOIN enrollments e ON e.lesson_id = l2.lesson_id
                  LEFT JOIN attendance at ON at.enrollment_id = e.enrollment_id
                 GROUP BY l2.lesson_id, l2.capacity
           ) x ON x.lesson_id = l.lesson_id
           -- Деньги считаются отдельно и по всем занятиям, включая отменённые:
           -- возвраты возникают как раз при отменах
           LEFT JOIN (
                SELECT l3.club_id,
                       SUM(IF(p.payment_status = 'Оплачен', p.amount, 0)) AS revenue,
                       SUM(IF(p.payment_status = 'Возвращён', p.amount, 0)) AS refunded
                  FROM payments p
                  JOIN enrollments e3 ON e3.enrollment_id = p.enrollment_id
                  JOIN lessons l3 ON l3.lesson_id = e3.lesson_id
                 GROUP BY l3.club_id
           ) m ON m.club_id = c.club_id
          GROUP BY c.club_id, c.name, d.name, c.price
          ORDER BY confirmed DESC, c.name"
    )->fetchAll();

    respond([
        'ok' => true,
        'enrollments' => $enrollments,
        'clubs' => $clubs,
        'lessons' => $lessons,
        'users' => $users,
        'clubStats' => $clubStats,
        'directions' => query('SELECT direction_id AS id, name FROM directions ORDER BY name')->fetchAll(),
        'teachers' => query("SELECT teacher_id AS id, full_name AS name FROM teachers ORDER BY full_name")->fetchAll(),
        'rooms' => query('SELECT room_id AS id, room_number AS number, capacity FROM rooms ORDER BY room_number')->fetchAll(),
        'roles' => query('SELECT role_id AS id, role_name AS name FROM roles ORDER BY role_id')->fetchAll(),
    ]);
}

// Всё, что ниже, изменяет данные
requirePost();
$in = input();

// Создаёт внутреннее уведомление пользователю
function notify(int $userId, string $message): void
{
    query('INSERT INTO notifications (user_id, message) VALUES (?, ?)', [$userId, $message]);
}

// ---------- Заявки: подтверждение и отклонение ----------
if ($action === 'enrollment_status') {
    $id = (int) ($in['id'] ?? 0);
    $status = str($in, 'status');
    $reason = str($in, 'reason');
    if (!in_array($status, ['Подтверждена', 'Отклонена'], true)) {
        fail('Недопустимый статус заявки.');
    }

    $pdo = db();
    $pdo->beginTransaction();
    try {
        // FOR UPDATE блокирует строку занятия, пока идёт проверка свободных мест
        $row = query(
            'SELECT e.enrollment_status, e.user_id, e.lesson_id, l.capacity, c.name AS club, l.lesson_date
               FROM enrollments e
               JOIN lessons l ON l.lesson_id = e.lesson_id
               JOIN clubs c ON c.club_id = l.club_id
              WHERE e.enrollment_id = ? FOR UPDATE',
            [$id]
        )->fetch();
        if (!$row) throw new RuntimeException('Заявка не найдена.');
        if (!in_array($row['enrollment_status'], ACTIVE_STATUSES, true)) {
            throw new RuntimeException('Заявка уже закрыта, её статус изменить нельзя.');
        }
        // Проверять свободные места при подтверждении не нужно: место занято уже с момента подачи заявки
        if ($status === 'Отклонена' && $reason === '') {
            $reason = 'Отклонена администратором';
        }
        query(
            'UPDATE enrollments SET enrollment_status = ?, rejection_reason = ? WHERE enrollment_id = ?',
            [$status, $status === 'Отклонена' ? $reason : null, $id]
        );
        $text = $status === 'Отклонена'
            ? "Ваша заявка на «{$row['club']}» отклонена: $reason."
            : "Статус вашей заявки на «{$row['club']}»: $status.";
        notify((int) $row['user_id'], $text);
        $pdo->commit();
    } catch (RuntimeException $e) {
        $pdo->rollBack();
        fail($e->getMessage(), 409);
    }
    respond(['ok' => true, 'message' => "Статус заявки изменён: $status."]);
}

// ---------- Кружки: добавление и редактирование ----------
if ($action === 'club_save') {
    $id = (int) ($in['id'] ?? 0);
    $name = str($in, 'name');
    $description = str($in, 'description');
    $directionId = (int) ($in['directionId'] ?? 0);
    $teacherId = (int) ($in['teacherId'] ?? 0);
    $ageMin = filter_var($in['ageMin'] ?? null, FILTER_VALIDATE_INT);
    $ageMax = filter_var($in['ageMax'] ?? null, FILTER_VALIDATE_INT);
    $duration = filter_var($in['duration'] ?? null, FILTER_VALIDATE_INT);
    $capacity = filter_var($in['capacity'] ?? null, FILTER_VALIDATE_INT);
    $priceRaw = str($in, 'price');
    $price = $priceRaw === '' ? null : filter_var(str_replace(',', '.', $priceRaw), FILTER_VALIDATE_FLOAT);
    $status = str($in, 'status') ?: 'Доступен';

    $errors = array_filter([
        'name' => mb_strlen($name) < 3 || mb_strlen($name) > 150 ? 'Название: от 3 до 150 символов.' : null,
        'description' => mb_strlen($description) < 10 ? 'Описание: не короче 10 символов.' : null,
        'directionId' => !query('SELECT 1 FROM directions WHERE direction_id = ?', [$directionId])->fetch() ? 'Выберите направление.' : null,
        'teacherId' => !query('SELECT 1 FROM teachers WHERE teacher_id = ?', [$teacherId])->fetch() ? 'Выберите преподавателя.' : null,
        'ageMin' => $ageMin === false || $ageMin < 0 || $ageMin > 100 ? 'Возраст от 0 до 100.' : null,
        'ageMax' => $ageMax === false || $ageMax > 120 || ($ageMin !== false && $ageMax < $ageMin) ? 'Не меньше минимального возраста.' : null,
        'duration' => $duration === false || $duration < 15 || $duration > 300 ? 'От 15 до 300 минут.' : null,
        'capacity' => $capacity === false || $capacity < 1 || $capacity > 200 ? 'От 1 до 200 человек.' : null,
        'price' => $price === false || ($price !== null && $price < 0) ? 'Стоимость — неотрицательное число или пусто.' : null,
        'status' => !in_array($status, ['Доступен', 'Недоступен', 'Архивный'], true) ? 'Недопустимый статус.' : null,
    ]);
    if ($errors) fail('Проверьте правильность заполнения формы.', 422, $errors);

    $params = [$directionId, $teacherId, $name, $description, $ageMin, $ageMax, $duration, $price, $capacity, $status];
    try {
        if ($id) {
            query('UPDATE clubs SET direction_id = ?, teacher_id = ?, name = ?, description = ?, age_min = ?,
                          age_max = ?, duration_minutes = ?, price = ?, group_capacity = ?, availability_status = ?
                    WHERE club_id = ?', [...$params, $id]);
        } else {
            query('INSERT INTO clubs (direction_id, teacher_id, name, description, age_min, age_max,
                          duration_minutes, price, group_capacity, availability_status)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', $params);
        }
    } catch (PDOException $e) {
        if (($e->errorInfo[1] ?? 0) === 1062) {
            fail('Кружок с таким названием у этого преподавателя уже есть.', 409, ['name' => 'Название уже используется.']);
        }
        throw $e;
    }
    respond(['ok' => true, 'message' => $id ? 'Кружок изменён.' : 'Кружок добавлен.']);
}

// ---------- Кружки: удаление ----------
if ($action === 'club_delete') {
    $id = (int) ($in['id'] ?? 0);
    // Кружок с занятиями удалить нельзя (иначе потеряется история записей) — он уходит в архив
    if (query('SELECT 1 FROM lessons WHERE club_id = ? LIMIT 1', [$id])->fetch()) {
        query("UPDATE clubs SET availability_status = 'Архивный' WHERE club_id = ?", [$id]);
        respond(['ok' => true, 'message' => 'У кружка есть занятия, поэтому он перенесён в архив и скрыт из каталога.']);
    }
    query('DELETE FROM schedule_templates WHERE club_id = ?', [$id]);
    query('DELETE FROM clubs WHERE club_id = ?', [$id]);
    respond(['ok' => true, 'message' => 'Кружок удалён.']);
}

// ---------- Расписание: добавление и перенос занятия ----------
if ($action === 'lesson_save') {
    $id = (int) ($in['id'] ?? 0);
    $clubId = (int) ($in['clubId'] ?? 0);
    $roomId = (int) ($in['roomId'] ?? 0);
    $date = str($in, 'date');
    $start = str($in, 'start');
    $end = str($in, 'end');
    $capacity = filter_var($in['capacity'] ?? null, FILTER_VALIDATE_INT);
    $capacityEmpty = str($in, 'capacity') === '';

    $club = query('SELECT teacher_id, group_capacity FROM clubs WHERE club_id = ?', [$clubId])->fetch();
    $room = query('SELECT capacity FROM rooms WHERE room_id = ?', [$roomId])->fetch();
    // Если лимит мест не задан, он равен меньшему из двух: вместимость группы и вместимость аудитории
    if ($capacityEmpty && $club && $room) {
        $capacity = min((int) $club['group_capacity'], (int) $room['capacity']);
    }

    $errors = array_filter([
        'clubId' => !$club ? 'Выберите кружок.' : null,
        'roomId' => !$room ? 'Выберите аудиторию.' : null,
        'date' => !validDate($date) ? 'Укажите дату.' : ($date < date('Y-m-d') ? 'Дата не может быть в прошлом.' : null),
        'start' => !validTime($start) ? 'Укажите время начала.' : null,
        'end' => !validTime($end) ? 'Укажите время окончания.' : (validTime($start) && $end <= $start ? 'Окончание должно быть позже начала.' : null),
        'capacity' => $capacity === false || $capacity < 1 ? 'Не меньше 1 места.'
            : ($room && $capacity > (int) $room['capacity'] ? "В аудитории только {$room['capacity']} мест."
            : ($club && $capacity > (int) $club['group_capacity'] ? "В группе кружка только {$club['group_capacity']} мест." : null)),
    ]);
    if ($errors) fail('Проверьте правильность заполнения формы.', 422, $errors);

    // Проверка расписания: в это время не должны быть заняты ни аудитория, ни преподаватель
    $conflict = query(
        "SELECT c.name, l.room_id = ? AS sameRoom
           FROM lessons l JOIN clubs c ON c.club_id = l.club_id
          WHERE l.lesson_id <> ? AND l.lesson_status <> 'Отменено' AND l.lesson_date = ?
            AND l.start_time < ? AND l.end_time > ?
            AND (l.room_id = ? OR l.teacher_id = ?)
          LIMIT 1",
        [$roomId, $id, $date, $end, $start, $roomId, $club['teacher_id']]
    )->fetch();
    if ($conflict) {
        $what = $conflict['sameRoom'] ? 'аудитория занята' : 'преподаватель занят';
        fail("На это время $what: «{$conflict['name']}».", 409, ['start' => 'Пересечение по времени.']);
    }

    try {
        if ($id) {
            $taken = (int) query("SELECT COUNT(*) FROM enrollments WHERE lesson_id = ? AND enrollment_status IN ('Новая', 'Подтверждена')", [$id])->fetchColumn();
            if ($capacity < $taken) {
                fail("Активных записей уже $taken. Вместимость не может быть меньше.", 409, ['capacity' => "Не меньше $taken."]);
            }
            $old = query('SELECT lesson_date, start_time FROM lessons WHERE lesson_id = ?', [$id])->fetch();
            if (!$old) fail('Занятие не найдено.', 404);
            $moved = $old['lesson_date'] !== $date || substr($old['start_time'], 0, 5) !== substr($start, 0, 5);
            query(
                "UPDATE lessons SET club_id = ?, teacher_id = ?, room_id = ?, lesson_date = ?, start_time = ?,
                        end_time = ?, capacity = ?, lesson_status = IF(?, 'Перенесено', lesson_status)
                  WHERE lesson_id = ?",
                [$clubId, $club['teacher_id'], $roomId, $date, $start, $end, $capacity, (int) $moved, $id]
            );
            if ($moved) {
                // Записи сохраняются, пользователи получают уведомление о переносе
                query(
                    "INSERT INTO notifications (user_id, message)
                     SELECT e.user_id, CONCAT('Занятие перенесено на ', DATE_FORMAT(?, '%d.%m.%Y'), ' ', ?, '.')
                       FROM enrollments e
                      WHERE e.lesson_id = ? AND e.enrollment_status IN ('Новая', 'Подтверждена')",
                    [$date, substr($start, 0, 5), $id]
                );
            }
        } else {
            query(
                'INSERT INTO lessons (club_id, teacher_id, room_id, lesson_date, start_time, end_time, capacity)
                 VALUES (?, ?, ?, ?, ?, ?, ?)',
                [$clubId, $club['teacher_id'], $roomId, $date, $start, $end, $capacity]
            );
        }
    } catch (PDOException $e) {
        if (($e->errorInfo[1] ?? 0) === 1062) {
            fail('У этого кружка уже есть занятие в это время.', 409, ['start' => 'Занятие уже существует.']);
        }
        throw $e;
    }
    respond(['ok' => true, 'message' => $id ? 'Занятие изменено.' : 'Занятие добавлено в расписание.']);
}

// ---------- Расписание: отмена занятия ----------
// (статус «Завершено» выставляется автоматически, см. finishPastLessons)
if ($action === 'lesson_status') {
    $id = (int) ($in['id'] ?? 0);
    $status = str($in, 'status');
    if ($status !== 'Отменено') fail('Недопустимый статус занятия.');

    $lesson = query(
        'SELECT l.lesson_status, c.name, l.lesson_date FROM lessons l JOIN clubs c ON c.club_id = l.club_id WHERE l.lesson_id = ?',
        [$id]
    )->fetch();
    if (!$lesson) fail('Занятие не найдено.', 404);
    if (in_array($lesson['lesson_status'], ['Отменено', 'Завершено'], true)) {
        fail('Занятие уже закрыто: ' . $lesson['lesson_status'] . '.', 409);
    }

    $pdo = db();
    $pdo->beginTransaction();
    query('UPDATE lessons SET lesson_status = ? WHERE lesson_id = ?', [$status, $id]);
    if ($status === 'Отменено') {
        // При отмене занятия все активные записи переводятся в статус «Отменена системой»
        query(
            "INSERT INTO notifications (user_id, message)
             SELECT e.user_id, CONCAT('Занятие «', ?, '» ', DATE_FORMAT(?, '%d.%m.%Y'), ' отменено.')
               FROM enrollments e
              WHERE e.lesson_id = ? AND e.enrollment_status IN ('Новая', 'Подтверждена')",
            [$lesson['name'], $lesson['lesson_date'], $id]
        );
        query(
            "UPDATE enrollments SET enrollment_status = 'Отменена системой', cancelled_at = NOW(),
                    rejection_reason = 'Занятие отменено'
              WHERE lesson_id = ? AND enrollment_status IN ('Новая', 'Подтверждена')",
            [$id]
        );
    }
    $pdo->commit();
    respond(['ok' => true, 'message' => "Статус занятия: $status."]);
}

// ---------- Пользователи: роль и блокировка ----------
if ($action === 'user_save') {
    $id = (int) ($in['id'] ?? 0);
    $roleId = (int) ($in['roleId'] ?? 0);
    $status = str($in, 'status');
    if ($id === (int) $user['user_id']) {
        fail('Нельзя изменить роль или статус собственной учётной записи.', 409);
    }
    if (!query('SELECT 1 FROM roles WHERE role_id = ?', [$roleId])->fetch()
        || !in_array($status, ['Активна', 'Заблокирована'], true)) {
        fail('Недопустимые значения роли или статуса.');
    }
    $st = query('UPDATE users SET role_id = ?, account_status = ? WHERE user_id = ?', [$roleId, $status, $id]);
    respond(['ok' => true, 'message' => 'Данные пользователя обновлены.']);
}

fail('Неизвестное действие.', 404);
