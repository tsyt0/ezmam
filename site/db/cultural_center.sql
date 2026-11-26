-- База данных информационной системы записи на занятия
-- МБУК «Центр Елизаветы Мамонтовой»
-- СУБД: MySQL 8.0.16 или новее
-- Тестовые данные условные и предназначены только для проверки.
--
-- ВНИМАНИЕ: скрипт удаляет существующую БД cultural_center и создаёт её заново.
-- Если в ней уже есть нужные данные, удалите строку DROP DATABASE и создайте
-- резервную копию перед выполнением.

-- Кодировка соединения: без этой строки русские значения по умолчанию
-- и тестовые данные при импорте из консоли читаются неверно.
SET NAMES utf8mb4;

DROP DATABASE IF EXISTS cultural_center;
CREATE DATABASE cultural_center
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE cultural_center;

-- 1. Роли пользователей
CREATE TABLE roles (
    role_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    role_name VARCHAR(40) NOT NULL,
    description TEXT,
    PRIMARY KEY (role_id),
    UNIQUE KEY uq_roles_role_name (role_name)
) ENGINE=InnoDB;

-- 2. Пользователи системы
CREATE TABLE users (
    user_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    first_name VARCHAR(80) NOT NULL,
    last_name VARCHAR(80) NOT NULL,
    phone VARCHAR(25) NOT NULL,
    email VARCHAR(254) NOT NULL,
    birth_date DATE NULL,
    password_hash TEXT NOT NULL,
    role_id BIGINT UNSIGNED NOT NULL,
    registered_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    account_status VARCHAR(20) NOT NULL DEFAULT 'Активна',
    PRIMARY KEY (user_id),
    UNIQUE KEY uq_users_email (email),
    KEY idx_users_role (role_id),
    CONSTRAINT fk_users_role
      FOREIGN KEY (role_id) REFERENCES roles(role_id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_users_status
      CHECK (account_status IN ('Активна', 'Заблокирована', 'Удалена'))
) ENGINE=InnoDB;

-- 3. Направления деятельности
CREATE TABLE directions (
    direction_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    name VARCHAR(120) NOT NULL,
    description TEXT,
    PRIMARY KEY (direction_id),
    UNIQUE KEY uq_directions_name (name)
) ENGINE=InnoDB;

-- 4. Преподаватели
-- user_id связывает карточку преподавателя с учётной записью,
-- если преподавателю предоставлен вход в систему.
CREATE TABLE teachers (
    teacher_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id BIGINT UNSIGNED NULL,
    full_name VARCHAR(160) NOT NULL,
    specialization VARCHAR(160) NOT NULL,
    contact_info VARCHAR(255),
    employment_status VARCHAR(20) NOT NULL DEFAULT 'Работает',
    PRIMARY KEY (teacher_id),
    UNIQUE KEY uq_teachers_user (user_id),
    CONSTRAINT fk_teachers_user
      FOREIGN KEY (user_id) REFERENCES users(user_id)
      ON UPDATE CASCADE ON DELETE SET NULL,
    CONSTRAINT chk_teachers_employment_status
      CHECK (employment_status IN ('Работает', 'Не работает', 'В отпуске'))
) ENGINE=InnoDB;

-- 5. Аудитории
CREATE TABLE rooms (
    room_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    room_number VARCHAR(30) NOT NULL,
    capacity INT NOT NULL,
    description TEXT,
    PRIMARY KEY (room_id),
    UNIQUE KEY uq_rooms_number (room_number),
    CONSTRAINT chk_rooms_capacity CHECK (capacity > 0)
) ENGINE=InnoDB;

-- 6. Кружки
CREATE TABLE clubs (
    club_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    direction_id BIGINT UNSIGNED NOT NULL,
    teacher_id BIGINT UNSIGNED NOT NULL,
    name VARCHAR(150) NOT NULL,
    description TEXT NOT NULL,
    age_min SMALLINT NOT NULL,
    age_max SMALLINT NOT NULL,
    duration_minutes SMALLINT NOT NULL,
    price DECIMAL(10,2) NULL,
    group_capacity INT NOT NULL,
    availability_status VARCHAR(20) NOT NULL DEFAULT 'Доступен',
    PRIMARY KEY (club_id),
    UNIQUE KEY uq_clubs_name_teacher (name, teacher_id),
    KEY idx_clubs_direction (direction_id),
    KEY idx_clubs_teacher (teacher_id),
    CONSTRAINT fk_clubs_direction
      FOREIGN KEY (direction_id) REFERENCES directions(direction_id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_clubs_teacher
      FOREIGN KEY (teacher_id) REFERENCES teachers(teacher_id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_clubs_age_min CHECK (age_min >= 0),
    CONSTRAINT chk_clubs_age_max CHECK (age_max >= age_min),
    CONSTRAINT chk_clubs_duration CHECK (duration_minutes > 0),
    CONSTRAINT chk_clubs_price CHECK (price IS NULL OR price >= 0),
    CONSTRAINT chk_clubs_capacity CHECK (group_capacity > 0),
    CONSTRAINT chk_clubs_status
      CHECK (availability_status IN ('Доступен', 'Недоступен', 'Архивный'))
) ENGINE=InnoDB;

-- 7. Шаблоны повторяющегося расписания
CREATE TABLE schedule_templates (
    template_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    club_id BIGINT UNSIGNED NOT NULL,
    room_id BIGINT UNSIGNED NOT NULL,
    day_of_week TINYINT UNSIGNED NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    valid_from DATE NOT NULL,
    valid_to DATE NULL,
    PRIMARY KEY (template_id),
    KEY idx_templates_club (club_id),
    KEY idx_templates_room (room_id),
    CONSTRAINT fk_templates_club
      FOREIGN KEY (club_id) REFERENCES clubs(club_id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_templates_room
      FOREIGN KEY (room_id) REFERENCES rooms(room_id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_templates_day CHECK (day_of_week BETWEEN 1 AND 7),
    CONSTRAINT chk_templates_time CHECK (end_time > start_time),
    CONSTRAINT chk_templates_dates CHECK (valid_to IS NULL OR valid_to >= valid_from)
) ENGINE=InnoDB;

-- 8. Конкретные занятия календарного расписания
CREATE TABLE lessons (
    lesson_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    club_id BIGINT UNSIGNED NOT NULL,
    teacher_id BIGINT UNSIGNED NOT NULL,
    room_id BIGINT UNSIGNED NOT NULL,
    template_id BIGINT UNSIGNED NULL,
    lesson_date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    capacity INT NOT NULL,
    lesson_status VARCHAR(20) NOT NULL DEFAULT 'Запланировано',
    PRIMARY KEY (lesson_id),
    UNIQUE KEY uq_lessons_club_date_start (club_id, lesson_date, start_time),
    KEY idx_lessons_date (lesson_date),
    KEY idx_lessons_teacher (teacher_id),
    KEY idx_lessons_room (room_id),
    KEY idx_lessons_template (template_id),
    CONSTRAINT fk_lessons_club
      FOREIGN KEY (club_id) REFERENCES clubs(club_id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_lessons_teacher
      FOREIGN KEY (teacher_id) REFERENCES teachers(teacher_id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_lessons_room
      FOREIGN KEY (room_id) REFERENCES rooms(room_id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_lessons_template
      FOREIGN KEY (template_id) REFERENCES schedule_templates(template_id)
      ON UPDATE CASCADE ON DELETE SET NULL,
    CONSTRAINT chk_lessons_time CHECK (end_time > start_time),
    CONSTRAINT chk_lessons_capacity CHECK (capacity > 0),
    CONSTRAINT chk_lessons_status
      CHECK (lesson_status IN ('Запланировано', 'Перенесено', 'Отменено', 'Завершено'))
) ENGINE=InnoDB;

-- 9. Записи пользователей на конкретные занятия
CREATE TABLE enrollments (
    enrollment_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id BIGINT UNSIGNED NOT NULL,
    lesson_id BIGINT UNSIGNED NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    cancelled_at DATETIME NULL,
    enrollment_status VARCHAR(30) NOT NULL DEFAULT 'Новая',
    rejection_reason TEXT,
    -- В MySQL нет частичных уникальных индексов как в PostgreSQL.
    -- Для активных заявок вычисляется user_id, для неактивных — NULL.
    -- Столбец VIRTUAL, а не STORED: MySQL не разрешает внешний ключ с
    -- ON UPDATE CASCADE на поле, от которого зависит хранимый столбец.
    active_user_id BIGINT UNSIGNED
      GENERATED ALWAYS AS (
        CASE
          WHEN enrollment_status IN ('Новая', 'Подтверждена')
          THEN user_id
          ELSE NULL
        END
      ) VIRTUAL,
    PRIMARY KEY (enrollment_id),
    UNIQUE KEY uq_active_enrollment (active_user_id, lesson_id),
    KEY idx_enrollments_lesson_status (lesson_id, enrollment_status),
    KEY idx_enrollments_user_date (user_id, created_at),
    CONSTRAINT fk_enrollments_user
      FOREIGN KEY (user_id) REFERENCES users(user_id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_enrollments_lesson
      FOREIGN KEY (lesson_id) REFERENCES lessons(lesson_id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_enrollments_status
      CHECK (enrollment_status IN
        ('Новая', 'Подтверждена', 'Отклонена',
         'Отменена', 'Отменена системой')),
    CONSTRAINT chk_enrollments_cancelled
      CHECK (
        (enrollment_status IN ('Отменена', 'Отменена системой') AND cancelled_at IS NOT NULL)
        OR enrollment_status NOT IN ('Отменена', 'Отменена системой')
      )
) ENGINE=InnoDB;

-- 10. История изменения статусов записей
CREATE TABLE enrollment_history (
    history_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    enrollment_id BIGINT UNSIGNED NOT NULL,
    changed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    old_status VARCHAR(30) NULL,
    new_status VARCHAR(30) NOT NULL,
    reason TEXT,
    PRIMARY KEY (history_id),
    KEY idx_history_enrollment (enrollment_id),
    CONSTRAINT fk_history_enrollment
      FOREIGN KEY (enrollment_id) REFERENCES enrollments(enrollment_id)
      ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

-- 11. Посещаемость
CREATE TABLE attendance (
    attendance_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    enrollment_id BIGINT UNSIGNED NOT NULL,
    attendance_date DATE NOT NULL,
    attendance_status VARCHAR(30) NOT NULL,
    note TEXT,
    PRIMARY KEY (attendance_id),
    UNIQUE KEY uq_attendance_enrollment (enrollment_id),
    CONSTRAINT fk_attendance_enrollment
      FOREIGN KEY (enrollment_id) REFERENCES enrollments(enrollment_id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_attendance_status
      CHECK (attendance_status IN ('Присутствовал', 'Отсутствовал', 'Уважительная причина'))
) ENGINE=InnoDB;

-- 12. Внутренние уведомления
CREATE TABLE notifications (
    notification_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id BIGINT UNSIGNED NOT NULL,
    message TEXT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (notification_id),
    KEY idx_notifications_user (user_id),
    CONSTRAINT fk_notifications_user
      FOREIGN KEY (user_id) REFERENCES users(user_id)
      ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB;

-- 13. Одноразовые токены восстановления доступа
CREATE TABLE password_reset_tokens (
    token_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id BIGINT UNSIGNED NOT NULL,
    token_hash VARCHAR(255) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL,
    used_at DATETIME NULL,
    PRIMARY KEY (token_id),
    UNIQUE KEY uq_password_reset_token_hash (token_hash),
    KEY idx_password_reset_user (user_id),
    CONSTRAINT fk_password_reset_user
      FOREIGN KEY (user_id) REFERENCES users(user_id)
      ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT chk_password_reset_dates CHECK (expires_at > created_at)
) ENGINE=InnoDB;

-- 14. Платежи за платные занятия
-- Один платёж на одну запись. Номер карты целиком не хранится — только последние 4 цифры.
CREATE TABLE payments (
    payment_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    enrollment_id BIGINT UNSIGNED NOT NULL,
    amount DECIMAL(10,2) NOT NULL,
    card_last4 CHAR(4) NOT NULL,
    payment_status VARCHAR(20) NOT NULL DEFAULT 'Оплачен',
    paid_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    refunded_at DATETIME NULL,
    refund_reason TEXT,
    PRIMARY KEY (payment_id),
    UNIQUE KEY uq_payments_enrollment (enrollment_id),
    CONSTRAINT fk_payments_enrollment
      FOREIGN KEY (enrollment_id) REFERENCES enrollments(enrollment_id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_payments_amount CHECK (amount > 0),
    CONSTRAINT chk_payments_status CHECK (payment_status IN ('Оплачен', 'Возвращён')),
    CONSTRAINT chk_payments_refund
      CHECK (payment_status = 'Оплачен' OR refunded_at IS NOT NULL)
) ENGINE=InnoDB;

-- Автоматическая фиксация истории при создании записи.
DELIMITER $$

CREATE TRIGGER trg_enrollment_history_insert
AFTER INSERT ON enrollments
FOR EACH ROW
BEGIN
    INSERT INTO enrollment_history
        (enrollment_id, old_status, new_status, reason)
    VALUES
        (NEW.enrollment_id, NULL, NEW.enrollment_status, 'Создание заявки');
END$$

-- Автоматическая фиксация истории при изменении статуса записи.
CREATE TRIGGER trg_enrollment_history_update
AFTER UPDATE ON enrollments
FOR EACH ROW
BEGIN
    IF NOT (NEW.enrollment_status <=> OLD.enrollment_status) THEN
        INSERT INTO enrollment_history
            (enrollment_id, old_status, new_status, reason)
        VALUES
            (NEW.enrollment_id, OLD.enrollment_status, NEW.enrollment_status,
             COALESCE(NEW.rejection_reason, 'Изменение статуса'));
    END IF;
END$$

-- Автоматический возврат средств.
-- Как только оплаченная запись перестаёт быть активной (её отменил посетитель,
-- отклонил администратор, отменено само занятие либо заявку не подтвердили
-- до окончания занятия), платёж получает статус
-- «Возвращён», а пользователю создаётся уведомление. Возврат срабатывает при любом
-- способе изменения статуса, потому что выполняется самой базой данных.
CREATE TRIGGER trg_enrollment_refund
AFTER UPDATE ON enrollments
FOR EACH ROW
BEGIN
    IF OLD.enrollment_status IN ('Новая', 'Подтверждена')
       AND NEW.enrollment_status IN ('Отклонена', 'Отменена', 'Отменена системой') THEN
        INSERT INTO notifications (user_id, message)
        SELECT NEW.user_id,
               CONCAT('Возврат ', ROUND(p.amount), ' ₽ на карту •••• ', p.card_last4, ' оформлен.')
          FROM payments p
         WHERE p.enrollment_id = NEW.enrollment_id AND p.payment_status = 'Оплачен';

        UPDATE payments
           SET payment_status = 'Возвращён',
               refunded_at = NOW(),
               refund_reason = COALESCE(NEW.rejection_reason, NEW.enrollment_status)
         WHERE enrollment_id = NEW.enrollment_id AND payment_status = 'Оплачен';
    END IF;
END$$

-- Процедура создания записи с блокировкой занятия.
-- Процедура управляет собственной транзакцией.
CREATE PROCEDURE create_enrollment(
    IN p_user_id BIGINT UNSIGNED,
    IN p_lesson_id BIGINT UNSIGNED
)
BEGIN
    DECLARE v_capacity INT DEFAULT NULL;
    DECLARE v_taken INT DEFAULT 0;
    DECLARE v_lesson_status VARCHAR(20) DEFAULT NULL;
    DECLARE v_account_status VARCHAR(20) DEFAULT NULL;
    DECLARE v_not_found BOOLEAN DEFAULT FALSE;
    DECLARE v_id BIGINT UNSIGNED DEFAULT NULL;

    DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_not_found = TRUE;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        RESIGNAL;
    END;

    START TRANSACTION;

    SELECT capacity, lesson_status
      INTO v_capacity, v_lesson_status
      FROM lessons
     WHERE lesson_id = p_lesson_id
     FOR UPDATE;

    IF v_not_found OR v_capacity IS NULL THEN
        SIGNAL SQLSTATE '45000'
          SET MESSAGE_TEXT = 'Занятие не найдено';
    END IF;

    IF v_lesson_status NOT IN ('Запланировано', 'Перенесено') THEN
        SIGNAL SQLSTATE '45000'
          SET MESSAGE_TEXT = 'Занятие недоступно для записи';
    END IF;

    SET v_not_found = FALSE;
    SELECT account_status
      INTO v_account_status
      FROM users
     WHERE user_id = p_user_id;

    IF v_not_found OR v_account_status <> 'Активна' THEN
        SIGNAL SQLSTATE '45000'
          SET MESSAGE_TEXT = 'Пользователь не найден или учётная запись неактивна';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM enrollments
         WHERE user_id = p_user_id
           AND lesson_id = p_lesson_id
           AND enrollment_status IN ('Новая', 'Подтверждена')
    ) THEN
        SIGNAL SQLSTATE '45000'
          SET MESSAGE_TEXT = 'У пользователя уже есть активная запись на это занятие';
    END IF;

    SELECT COUNT(*)
      INTO v_taken
      FROM enrollments
     WHERE lesson_id = p_lesson_id
       AND enrollment_status IN ('Новая', 'Подтверждена');

    IF v_taken >= v_capacity THEN
        SIGNAL SQLSTATE '45000'
          SET MESSAGE_TEXT = 'Свободных мест нет';
    END IF;

    INSERT INTO enrollments(user_id, lesson_id, enrollment_status)
    VALUES (p_user_id, p_lesson_id, 'Новая');

    SET v_id = LAST_INSERT_ID();

    COMMIT;

    SELECT v_id AS created_enrollment_id;
END$$

DELIMITER ;

-- Представление для расчёта доступных мест.
CREATE VIEW lesson_availability AS
SELECT
    l.lesson_id,
    c.name AS club_name,
    l.lesson_date,
    l.start_time,
    l.end_time,
    l.capacity,
    SUM(CASE
          WHEN e.enrollment_status = 'Подтверждена' THEN 1
          ELSE 0
        END) AS confirmed_count,
    -- Место занимает любая активная запись — и новая, и подтверждённая
    GREATEST(
        l.capacity - SUM(CASE
                           WHEN e.enrollment_status IN ('Новая', 'Подтверждена') THEN 1
                           ELSE 0
                         END),
        0
    ) AS free_places,
    l.lesson_status
FROM lessons l
JOIN clubs c ON c.club_id = l.club_id
LEFT JOIN enrollments e ON e.lesson_id = l.lesson_id
GROUP BY
    l.lesson_id, c.name, l.lesson_date, l.start_time,
    l.end_time, l.capacity, l.lesson_status;

-- ---------------- ТЕСТОВЫЕ ДАННЫЕ ----------------
-- Даты занятий считаются от текущего дня (CURDATE()), поэтому после
-- выполнения скрипта в расписании всегда есть предстоящие занятия.

INSERT INTO roles(role_name, description) VALUES
('Посетитель', 'Просмотр каталога и управление собственными записями'),
('Администратор', 'Управление справочниками, расписанием и заявками'),
('Преподаватель', 'Просмотр своих занятий и списков участников, учёт посещаемости');

-- Пароли хранятся в виде хешей bcrypt (функция PHP password_hash).
-- Тестовые учётные записи:
--   admin@elizaveta.ru   / admin123    — администратор
--   teacher@elizaveta.ru / teacher123  — преподаватель
--   anna@example.test    / user123     — посетитель
--   ivan@example.test    / user123     — посетитель
INSERT INTO users(first_name, last_name, phone, email, birth_date, password_hash, role_id) VALUES
('Анна', 'Соколова', '+7 (900) 111-22-33', 'anna@example.test', '1998-04-12', '$2y$10$dXKHMDhyv1qWOKEckiOru.OLxYpnhDmComVYDOmJlJIQ1x1WJhDeS', 1),
('Иван', 'Петров', '+7 (900) 222-33-44', 'ivan@example.test', '2001-09-30', '$2y$10$dXKHMDhyv1qWOKEckiOru.OLxYpnhDmComVYDOmJlJIQ1x1WJhDeS', 1),
('Мария', 'Иванова', '+7 (900) 333-44-55', 'admin@elizaveta.ru', '1985-01-20', '$2y$10$875gTA8GVNf8YoFeNQ6BxOeZ96FKaLAimUMvbbDcg4TDe0.fKztp.', 2),
('Олег', 'Смирнов', '+7 (900) 444-55-66', 'teacher@elizaveta.ru', '1979-06-03', '$2y$10$YzgVgd8iRGkJuOq/UJBIsesy4qTaYXmg4A3fbq8uItPR4i/gP9jOy', 3);

INSERT INTO directions(name, description) VALUES
('Музыка', 'Музыкальное и вокальное творчество'),
('Танцы', 'Хореография и танцевальное искусство'),
('Изобразительное искусство', 'Рисование и декоративное творчество'),
('Театр', 'Актёрское мастерство и сценическая речь'),
('Рукоделие', 'Прикладное и декоративное творчество'),
('Иностранные языки', 'Изучение иностранных языков');

INSERT INTO teachers(user_id, full_name, specialization, contact_info, employment_status) VALUES
(4, 'Олег Смирнов', 'Вокал', 'teacher@elizaveta.ru', 'Работает'),
(NULL, 'Ирина Волкова', 'Современная хореография', 'volkova@example.test', 'Работает'),
(NULL, 'Наталья Орлова', 'Живопись', 'orlova@example.test', 'Работает'),
(NULL, 'Сергей Миронов', 'Актёрское мастерство', 'mironov@example.test', 'Работает'),
(NULL, 'Екатерина Белова', 'Английский язык', 'belova@example.test', 'Работает'),
(NULL, 'Татьяна Зайцева', 'Декоративно-прикладное творчество', 'zaitseva@example.test', 'Работает');

INSERT INTO rooms(room_number, capacity, description) VALUES
('101', 18, 'Кабинет для музыкальных занятий'),
('102', 20, 'Танцевальный зал'),
('201', 16, 'Художественная мастерская'),
('202', 24, 'Зал для театральных занятий'),
('203', 12, 'Учебный класс');

INSERT INTO clubs(direction_id, teacher_id, name, description, age_min, age_max,
                  duration_minutes, price, group_capacity, availability_status) VALUES
(1, 1, 'Вокальная студия', 'Основы вокала и постановка голоса. Сольное и ансамблевое пение, подготовка к концертам центра.', 12, 60, 60, NULL, 18, 'Доступен'),
(2, 2, 'Современный танец', 'Занятия современной хореографией: пластика, растяжка, постановка номеров.', 10, 35, 90, 500.00, 20, 'Доступен'),
(3, 3, 'Основы живописи', 'Рисунок, композиция и работа с цветом. Акварель, гуашь, масло.', 8, 50, 90, 350.00, 16, 'Доступен'),
(4, 4, 'Театральная студия', 'Актёрское мастерство, сценическая речь и участие в спектаклях.', 14, 45, 90, NULL, 24, 'Доступен'),
(6, 5, 'Школа английского языка «Альбион»', 'Подготовка школьников к ОГЭ и ЕГЭ. Игровой английский для малышей по авторской методике. Начинаем говорить с первого дня!', 5, 17, 45, 400.00, 12, 'Доступен'),
(5, 6, 'Мастерская рукоделия', 'Вышивка, вязание и лоскутное шитьё в традициях абрамцевских мастерских.', 10, 70, 120, 300.00, 12, 'Доступен'),
(1, 1, 'Детский хор «Абрамцево»', 'Хоровое пение для младших школьников: народные и современные песни.', 6, 11, 45, NULL, 18, 'Доступен'),
(2, 2, 'Народный танец', 'Русский народный танец: основы, хороводы, сценические постановки.', 7, 16, 60, 450.00, 20, 'Доступен'),
(3, 3, 'Керамика и лепка', 'Лепка из глины, роспись и обжиг. Набор в группу временно закрыт.', 7, 60, 90, 600.00, 10, 'Недоступен');

INSERT INTO schedule_templates(club_id, room_id, day_of_week, start_time, end_time, valid_from, valid_to) VALUES
(1, 1, 2, '17:00', '18:00', '2026-01-01', NULL),
(2, 2, 3, '18:00', '19:30', '2026-01-01', NULL),
(3, 3, 4, '16:00', '17:30', '2026-01-01', NULL),
(4, 4, 5, '18:00', '19:30', '2026-01-01', NULL);

-- Прошедшие занятия (для истории записей и статистики)
INSERT INTO lessons(club_id, teacher_id, room_id, lesson_date, start_time, end_time, capacity, lesson_status) VALUES
(1, 1, 1, CURDATE() - INTERVAL 7 DAY, '17:00', '18:00', 18, 'Завершено'),
(2, 2, 2, CURDATE() - INTERVAL 6 DAY, '18:00', '19:30', 20, 'Завершено'),
(3, 3, 3, CURDATE() - INTERVAL 5 DAY, '16:00', '17:30', 16, 'Завершено');

-- Предстоящие занятия
INSERT INTO lessons(club_id, teacher_id, room_id, lesson_date, start_time, end_time, capacity, lesson_status) VALUES
(1, 1, 1, CURDATE() + INTERVAL 2 DAY, '17:00', '18:00', 18, 'Запланировано'),
(1, 1, 1, CURDATE() + INTERVAL 9 DAY, '17:00', '18:00', 18, 'Запланировано'),
(2, 2, 2, CURDATE() + INTERVAL 3 DAY, '18:00', '19:30', 20, 'Запланировано'),
(2, 2, 2, CURDATE() + INTERVAL 10 DAY, '18:00', '19:30', 20, 'Запланировано'),
(3, 3, 3, CURDATE() + INTERVAL 4 DAY, '16:00', '17:30', 16, 'Запланировано'),
(3, 3, 3, CURDATE() + INTERVAL 11 DAY, '16:00', '17:30', 16, 'Запланировано'),
(4, 4, 4, CURDATE() + INTERVAL 5 DAY, '18:00', '19:30', 24, 'Запланировано'),
(5, 5, 5, CURDATE() + INTERVAL 1 DAY, '15:00', '15:45', 2, 'Запланировано'),
(5, 5, 5, CURDATE() + INTERVAL 6 DAY, '15:00', '15:45', 12, 'Запланировано'),
(6, 6, 3, CURDATE() + INTERVAL 7 DAY, '11:00', '13:00', 12, 'Запланировано'),
(7, 1, 1, CURDATE() + INTERVAL 3 DAY, '10:00', '10:45', 18, 'Запланировано'),
(8, 2, 2, CURDATE() + INTERVAL 8 DAY, '16:00', '17:00', 20, 'Запланировано');

-- Записи. Занятие 11 («Альбион», 2 места) заполнено полностью —
-- на нём проверяется сообщение «Свободных мест нет».
INSERT INTO enrollments(user_id, lesson_id, enrollment_status) VALUES
(1, 1, 'Подтверждена'),
(2, 1, 'Подтверждена'),
(1, 2, 'Подтверждена'),
(1, 4, 'Подтверждена'),
(2, 4, 'Новая'),
(1, 11, 'Подтверждена'),
(2, 11, 'Подтверждена'),
(2, 8, 'Новая');

-- Платежи по записям на платные занятия (номера записей — из списка выше)
INSERT INTO payments(enrollment_id, amount, card_last4) VALUES
(3, 500.00, '1111'),
(6, 400.00, '1111'),
(7, 400.00, '4242'),
(8, 350.00, '4242');

INSERT INTO attendance(enrollment_id, attendance_date, attendance_status, note) VALUES
(1, CURDATE() - INTERVAL 7 DAY, 'Присутствовал', NULL),
(2, CURDATE() - INTERVAL 7 DAY, 'Отсутствовал', NULL),
(3, CURDATE() - INTERVAL 6 DAY, 'Присутствовал', NULL);

INSERT INTO notifications(user_id, message, is_read) VALUES
(1, 'Ваша запись на занятие подтверждена.', FALSE),
(2, 'Ваша заявка принята и ожидает проверки.', FALSE);

-- ---------------- ПРОВЕРОЧНЫЕ ЗАПРОСЫ ----------------
-- SELECT * FROM users;
-- SELECT * FROM clubs;
-- SELECT * FROM lessons;
-- SELECT * FROM enrollments;
-- SELECT * FROM lesson_availability;
-- SELECT * FROM enrollment_history ORDER BY history_id;
-- SELECT * FROM payments;
-- Проверка автовозврата: UPDATE enrollments SET enrollment_status = 'Отменена', cancelled_at = NOW() WHERE enrollment_id = 7;
-- CALL create_enrollment(1, 10);
