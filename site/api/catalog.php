<?php
// Каталог кружков и расписание — доступны без авторизации.
// Возвращает все данные одним ответом; поиск и фильтрация выполняются на странице (js/clubs.js).

require __DIR__ . '/db.php';

finishPastLessons();

$clubs = query(
    "SELECT c.club_id AS id, c.name, c.description, c.age_min AS ageMin, c.age_max AS ageMax,
            c.duration_minutes AS duration, c.price, c.group_capacity AS capacity,
            c.availability_status AS status,
            d.direction_id AS directionId, d.name AS direction,
            t.teacher_id AS teacherId, t.full_name AS teacher, t.specialization AS teacherSpec
       FROM clubs c
       JOIN directions d ON d.direction_id = c.direction_id
       JOIN teachers t ON t.teacher_id = c.teacher_id
      WHERE c.availability_status <> 'Архивный'
      ORDER BY c.name"
)->fetchAll();

// Предстоящие занятия. Свободные места = вместимость − число активных записей
// (расчёт выполняет представление lesson_availability).
$lessons = query(
    "SELECT l.lesson_id AS id, l.club_id AS clubId, l.lesson_date AS date,
            TIME_FORMAT(l.start_time, '%H:%i') AS start, TIME_FORMAT(l.end_time, '%H:%i') AS end,
            r.room_number AS room, l.capacity, a.free_places AS free, l.lesson_status AS status
       FROM lessons l
       JOIN rooms r ON r.room_id = l.room_id
       JOIN lesson_availability a ON a.lesson_id = l.lesson_id
      WHERE l.lesson_status IN ('Запланировано', 'Перенесено')
        AND TIMESTAMP(l.lesson_date, l.start_time) > NOW()
      ORDER BY l.lesson_date, l.start_time"
)->fetchAll();

$byClub = [];
foreach ($lessons as $l) {
    $l['id'] = (int) $l['id'];
    $l['capacity'] = (int) $l['capacity'];
    $l['free'] = (int) $l['free'];
    $byClub[$l['clubId']][] = $l;
}

foreach ($clubs as &$c) {
    foreach (['id', 'ageMin', 'ageMax', 'duration', 'capacity', 'directionId', 'teacherId'] as $k) {
        $c[$k] = (int) $c[$k];
    }
    $c['price'] = $c['price'] === null ? null : (float) $c['price'];
    $c['lessons'] = $byClub[$c['id']] ?? [];
}
unset($c);

respond([
    'ok' => true,
    'clubs' => $clubs,
    'directions' => query('SELECT direction_id AS id, name FROM directions ORDER BY name')->fetchAll(),
    'teachers' => query("SELECT teacher_id AS id, full_name AS name FROM teachers WHERE employment_status <> 'Не работает' ORDER BY full_name")->fetchAll(),
]);
