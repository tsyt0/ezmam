<?php
// Записи пользователя на занятия.
// GET  api/enrollments.php                — список собственных записей
// GET  api/enrollments.php?action=lesson&id=5 — сведения о занятии для страницы оплаты
// POST api/enrollments.php?action=create  — записаться на занятие {lessonId, cardLast4}
// POST api/enrollments.php?action=cancel  — отменить свою запись {enrollmentId}

require __DIR__ . '/db.php';

$user = requireUser();
$action = $_GET['action'] ?? 'list';

if ($action === 'list') {
    finishPastLessons();
    $rows = query(
        "SELECT e.enrollment_id AS id, e.enrollment_status AS status, e.rejection_reason AS reason,
                DATE_FORMAT(e.created_at, '%Y-%m-%d %H:%i') AS createdAt,
                c.name AS club, d.name AS direction, t.full_name AS teacher, r.room_number AS room,
                l.lesson_date AS date, TIME_FORMAT(l.start_time, '%H:%i') AS start,
                TIME_FORMAT(l.end_time, '%H:%i') AS end, l.lesson_status AS lessonStatus,
                TIMESTAMP(l.lesson_date, l.end_time) < NOW() AS isPast,
                p.amount AS payAmount, p.payment_status AS payStatus, p.card_last4 AS cardLast4
           FROM enrollments e
           LEFT JOIN payments p ON p.enrollment_id = e.enrollment_id
           JOIN lessons l ON l.lesson_id = e.lesson_id
           JOIN clubs c ON c.club_id = l.club_id
           JOIN directions d ON d.direction_id = c.direction_id
           JOIN teachers t ON t.teacher_id = l.teacher_id
           JOIN rooms r ON r.room_id = l.room_id
          WHERE e.user_id = ?
          ORDER BY l.lesson_date DESC, l.start_time DESC",
        [$user['user_id']]
    )->fetchAll();
    foreach ($rows as &$row) {
        $row['id'] = (int) $row['id'];
        $row['isPast'] = (bool) $row['isPast'];
    }
    respond(['ok' => true, 'records' => $rows]);
}

// Сведения об одном занятии — их показывает страница оплаты
if ($action === 'lesson') {
    $lesson = query(
        "SELECT l.lesson_id AS id, c.name AS club, c.price, c.duration_minutes AS duration,
                t.full_name AS teacher, r.room_number AS room, l.lesson_date AS date,
                TIME_FORMAT(l.start_time, '%H:%i') AS start, TIME_FORMAT(l.end_time, '%H:%i') AS end,
                a.free_places AS free
           FROM lessons l
           JOIN clubs c ON c.club_id = l.club_id
           JOIN teachers t ON t.teacher_id = l.teacher_id
           JOIN rooms r ON r.room_id = l.room_id
           JOIN lesson_availability a ON a.lesson_id = l.lesson_id
          WHERE l.lesson_id = ? AND l.lesson_status IN ('Запланировано', 'Перенесено')
            AND c.availability_status = 'Доступен'
            AND TIMESTAMP(l.lesson_date, l.start_time) > NOW()",
        [(int) ($_GET['id'] ?? 0)]
    )->fetch();
    if (!$lesson) fail('Занятие не найдено или запись на него закрыта.', 404);
    $lesson['price'] = $lesson['price'] === null ? null : (float) $lesson['price'];
    $lesson['free'] = (int) $lesson['free'];
    respond(['ok' => true, 'lesson' => $lesson]);
}

requirePost();
$in = input();

if ($action === 'create') {
    if ((int) $user['role_id'] !== ROLE_VISITOR) {
        fail('Записываться на занятия могут только посетители.', 403);
    }
    $lessonId = (int) ($in['lessonId'] ?? 0);

    $lesson = query(
        'SELECT c.availability_status, c.price, TIMESTAMP(l.lesson_date, l.start_time) > NOW() AS upcoming
           FROM lessons l JOIN clubs c ON c.club_id = l.club_id WHERE l.lesson_id = ?',
        [$lessonId]
    )->fetch();
    if (!$lesson) fail('Занятие не найдено.', 404);
    if (!$lesson['upcoming']) fail('Запись на прошедшее занятие невозможна.');
    if ($lesson['availability_status'] !== 'Доступен') fail('Набор в этот кружок сейчас закрыт.');
    // Платное занятие: запись создаётся только после страницы оплаты.
    // Оплата учебная: со страницы приходят только последние 4 цифры карты,
    // полный номер, срок действия и CVC на сервер не передаются.
    $price = $lesson['price'] === null ? 0 : (float) $lesson['price'];
    $cardLast4 = str($in, 'cardLast4');
    if ($price > 0 && !preg_match('/^\d{4}$/', $cardLast4)) {
        fail('Для записи на платное занятие нужна оплата.', 402);
    }

    // Остальные проверки (свободные места, повторная запись, статус занятия) выполняет
    // хранимая процедура create_enrollment: она блокирует строку занятия на время проверки,
    // поэтому два человека не смогут одновременно занять последнее место.
    try {
        $st = query('CALL create_enrollment(?, ?)', [$user['user_id'], $lessonId]);
        $id = (int) $st->fetchColumn();
        $st->closeCursor();
    } catch (PDOException $e) {
        fail(dbMessage($e, 'Не удалось создать запись.') . '.', 409);
    }
    if ($price > 0) {
        // Платёж сохраняется в таблице payments. Возврат при отмене выполняет
        // триггер trg_enrollment_refund — отдельного кода для него не нужно.
        try {
            query('INSERT INTO payments (enrollment_id, amount, card_last4) VALUES (?, ?, ?)', [$id, $price, $cardLast4]);
        } catch (PDOException $e) {
            // Платёж сохранить не удалось — запись без оплаты оставлять нельзя, отменяем её
            query("UPDATE enrollments SET enrollment_status = 'Отменена системой', cancelled_at = NOW(),
                          rejection_reason = 'Не удалось сохранить платёж' WHERE enrollment_id = ?", [$id]);
            fail('Не удалось провести оплату. Запись не создана, попробуйте ещё раз.', 500);
        }
    }
    query('INSERT INTO notifications (user_id, message) VALUES (?, ?)',
        [$user['user_id'], $price > 0
            ? 'Оплата ' . number_format($price, 0, ',', ' ') . ' ₽ получена. Заявка на занятие ожидает подтверждения.'
            : 'Ваша заявка на занятие принята и ожидает подтверждения.']);
    respond(['ok' => true, 'id' => $id, 'message' => 'Заявка отправлена! Она появится в разделе «Мои записи».']);
}

if ($action === 'cancel') {
    $id = (int) ($in['enrollmentId'] ?? 0);
    // Условие user_id = ? не даёт отменить чужую запись
    $row = query(
        'SELECT e.enrollment_status, TIMESTAMP(l.lesson_date, l.start_time) > NOW() AS upcoming
           FROM enrollments e JOIN lessons l ON l.lesson_id = e.lesson_id
          WHERE e.enrollment_id = ? AND e.user_id = ?',
        [$id, $user['user_id']]
    )->fetch();
    if (!$row) fail('Запись не найдена.', 404);
    if (!in_array($row['enrollment_status'], ACTIVE_STATUSES, true)) fail('Эта запись уже отменена.');
    if (!$row['upcoming']) fail('Нельзя отменить запись на прошедшее занятие.');

    // Триггер trg_enrollment_history_update сам добавит строку в историю статусов
    query("UPDATE enrollments SET enrollment_status = 'Отменена', cancelled_at = NOW(),
                  rejection_reason = 'Отменена пользователем'
            WHERE enrollment_id = ?", [$id]);
    $refund = query("SELECT amount FROM payments WHERE enrollment_id = ? AND payment_status = 'Возвращён'", [$id])->fetchColumn();
    respond(['ok' => true, 'message' => $refund
        ? 'Запись отменена, ' . number_format((float) $refund, 0, ',', ' ') . ' ₽ возвращены на карту.'
        : 'Запись отменена, место освобождено.']);
}

fail('Неизвестное действие.', 404);
