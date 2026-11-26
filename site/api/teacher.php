<?php
// Кабинет преподавателя: только свои занятия, списки участников и отметка посещаемости.
// GET  api/teacher.php                    — занятия преподавателя с участниками
// POST api/teacher.php?action=attendance  — отметить посещаемость {enrollmentId, status}

require __DIR__ . '/db.php';

$user = requireUser(ROLE_TEACHER);
$action = $_GET['action'] ?? 'list';

// Карточка преподавателя связана с учётной записью через teachers.user_id
$teacher = query('SELECT teacher_id, full_name, specialization FROM teachers WHERE user_id = ?', [$user['user_id']])->fetch();
if (!$teacher) {
    fail('К вашей учётной записи не привязана карточка преподавателя. Обратитесь к администратору.', 403);
}

if ($action === 'list') {
    finishPastLessons();

    $lessons = query(
        "SELECT l.lesson_id AS id, c.name AS club, r.room_number AS room, l.lesson_date AS date,
                TIME_FORMAT(l.start_time, '%H:%i') AS start, TIME_FORMAT(l.end_time, '%H:%i') AS end,
                l.capacity, l.lesson_status AS status,
                TIMESTAMP(l.lesson_date, l.start_time) <= NOW() AS started
           FROM lessons l
           JOIN clubs c ON c.club_id = l.club_id
           JOIN rooms r ON r.room_id = l.room_id
          WHERE l.teacher_id = ?
          ORDER BY l.lesson_date DESC, l.start_time DESC",
        [$teacher['teacher_id']]
    )->fetchAll();

    $people = query(
        "SELECT e.enrollment_id AS id, e.lesson_id AS lessonId, e.enrollment_status AS status,
                CONCAT(u.first_name, ' ', u.last_name) AS name, u.phone, a.attendance_status AS attendance
           FROM enrollments e
           JOIN lessons l ON l.lesson_id = e.lesson_id
           JOIN users u ON u.user_id = e.user_id
           LEFT JOIN attendance a ON a.enrollment_id = e.enrollment_id
          WHERE l.teacher_id = ? AND e.enrollment_status IN ('Новая', 'Подтверждена')
          ORDER BY u.last_name, u.first_name",
        [$teacher['teacher_id']]
    )->fetchAll();

    $byLesson = [];
    foreach ($people as $p) {
        $byLesson[$p['lessonId']][] = $p;
    }
    foreach ($lessons as &$l) {
        $l['started'] = (bool) $l['started'];
        $l['people'] = $byLesson[$l['id']] ?? [];
    }
    unset($l);

    respond(['ok' => true, 'teacher' => ['name' => $teacher['full_name'], 'spec' => $teacher['specialization']], 'lessons' => $lessons]);
}

requirePost();
$in = input();

if ($action === 'attendance') {
    $id = (int) ($in['enrollmentId'] ?? 0);
    $status = str($in, 'status');
    if (!in_array($status, ['Присутствовал', 'Отсутствовал', 'Уважительная причина'], true)) {
        fail('Недопустимая отметка посещаемости.');
    }
    // Условие l.teacher_id = ? не даёт отметить участника чужого занятия
    $row = query(
        "SELECT l.lesson_date, TIMESTAMP(l.lesson_date, l.start_time) <= NOW() AS started, e.enrollment_status
           FROM enrollments e JOIN lessons l ON l.lesson_id = e.lesson_id
          WHERE e.enrollment_id = ? AND l.teacher_id = ?",
        [$id, $teacher['teacher_id']]
    )->fetch();
    if (!$row) fail('Запись не найдена среди ваших занятий.', 404);
    if ($row['enrollment_status'] !== 'Подтверждена') fail('Отмечать можно только подтверждённые записи.');
    if (!$row['started']) fail('Занятие ещё не началось.');

    // В таблице attendance одна строка на запись (уникальный ключ), поэтому повторная отметка её обновляет
    query(
        'INSERT INTO attendance (enrollment_id, attendance_date, attendance_status) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE attendance_status = VALUES(attendance_status)',
        [$id, $row['lesson_date'], $status]
    );
    respond(['ok' => true, 'message' => 'Посещаемость отмечена.']);
}

fail('Неизвестное действие.', 404);
