'use strict';

// Панель администратора: заявки, кружки, расписание, пользователи, статистика.
// Все данные приходят одним запросом admin.php и хранятся в переменной data;
// поиск, фильтрация и расчёты статистики выполняются здесь, в браузере.

let data = null; // ответ сервера

const filters = {
    enrollments: document.querySelector('#enrollment-filters'),
    clubs: document.querySelector('#club-filters'),
    lessons: document.querySelector('#lesson-filters'),
    users: document.querySelector('#user-filters')
};
const clubForm = document.querySelector('#club-form');
const lessonForm = document.querySelector('#lesson-form');

const ACTIVE = ['Новая', 'Подтверждена'];

// ---------- Загрузка ----------
async function loadAdmin() {
    try {
        data = await api('admin.php');
    } catch (error) {
        toast(error.message, true);
        return;
    }
    fillOptions(filters.enrollments.elements.club, data.clubs, 'Все кружки');
    fillOptions(filters.lessons.elements.club, data.clubs, 'Все кружки');
    fillOptions(filters.clubs.elements.direction, data.directions, 'Все направления');
    fillOptions(filters.users.elements.role, data.roles, 'Все роли');
    fillOptions(clubForm.elements.directionId, data.directions);
    fillOptions(clubForm.elements.teacherId, data.teachers);
    fillOptions(lessonForm.elements.clubId, data.clubs.filter(club => club.status !== 'Архивный'));
    fillOptions(lessonForm.elements.roomId, data.rooms.map(room => ({ id: room.id, name: `${room.number} (до ${room.capacity} мест)` })));
    lessonForm.elements.date.min = todayIso();

    renderAll();
}

// Заполняет выпадающий список; firstLabel — необязательный первый пункт «Все …»
function fillOptions(select, items, firstLabel) {
    const selected = select.value;
    select.length = 0;
    if (firstLabel) select.add(new Option(firstLabel, ''));
    for (const item of items) select.add(new Option(item.name, item.id));
    if ([...select.options].some(option => option.value === selected)) select.value = selected;
}

function renderAll() {
    renderEnrollments();
    renderClubs();
    renderLessons();
    renderUsers();
}

// Подходит ли текст под поисковую строку (все слова должны встретиться)
function matches(text, query) {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const haystack = text.toLowerCase();
    return words.every(word => haystack.includes(word));
}

// Процент с защитой от деления на ноль
function percent(part, whole) {
    return whole > 0 ? Math.round(part / whole * 100) : 0;
}

function statusPill(status) {
    const kind = {
        'Новая': 'new', 'Подтверждена': 'ok', 'Запланировано': 'ok', 'Доступен': 'ok', 'Активна': 'ok',
        'Перенесено': 'new', 'Завершено': 'done', 'Архивный': 'done',
        'Отклонена': 'bad', 'Отменена': 'bad', 'Отменена системой': 'bad', 'Отменено': 'bad', 'Недоступен': 'bad', 'Заблокирована': 'bad'
    }[status] || 'done';
    return `<span class="status-pill status-pill_${kind}">${esc(status)}</span>`;
}

// ---------- Заявки ----------
function renderEnrollments() {
    const f = filters.enrollments.elements;
    const rows = data.enrollments.filter(item =>
        matches(`${item.userName} ${item.email} ${item.phone}`, f.query.value)
        && (!f.club.value || Number(item.clubId) === Number(f.club.value))
        && (!f.status.value || item.status === f.status.value)
        && (!f.from.value || item.date >= f.from.value)
        && (!f.to.value || item.date <= f.to.value)
    );
    document.querySelector('#enrollment-count').textContent = `Показано заявок: ${rows.length} из ${data.enrollments.length}`;

    document.querySelector('#admin-records').innerHTML = rows.length ? rows.map(item => {
        const open = ACTIVE.includes(item.status);
        const actions = open ? `
            ${item.status !== 'Подтверждена' ? `<button data-enroll="${item.id}" data-status="Подтверждена">Подтвердить</button>` : ''}
            <button class="is-danger" data-enroll="${item.id}" data-status="Отклонена">Отклонить</button>` : '—';
        return `<tr>
            <td>${esc(item.userName)}</td>
            <td>${esc(item.email)}<br>${esc(item.phone)}</td>
            <td>${esc(item.club)}</td>
            <td>${esc(formatDate(item.date))} ${esc(item.start)}<br><small>свободно мест: ${esc(item.free)}</small></td>
            <td>${esc(formatDate(item.createdAt))}</td>
            <td>${statusPill(item.status)}${item.reason ? `<br><small>${esc(item.reason)}</small>` : ''}${item.payAmount ? `<br><small>${item.payStatus === 'Возвращён' ? 'возвращено' : 'оплачено'} ${esc(formatPrice(item.payAmount))}</small>` : ''}</td>
            <td><div class="admin-actions">${actions}</div></td>
        </tr>`;
    }).join('') : '<tr><td colspan="7">Заявок по заданным условиям нет.</td></tr>';
}

// ---------- Кружки ----------
function renderClubs() {
    const f = filters.clubs.elements;
    const rows = data.clubs.filter(club =>
        matches(`${club.name} ${club.teacher}`, f.query.value)
        && (!f.direction.value || Number(club.directionId) === Number(f.direction.value))
        && (!f.status.value || club.status === f.status.value)
    );
    document.querySelector('#admin-clubs').innerHTML = rows.length ? rows.map(club => `<tr>
        <td>${esc(club.name)}</td>
        <td>${esc(club.direction)}</td>
        <td>${esc(club.teacher)}</td>
        <td>${esc(club.ageMin)}–${esc(club.ageMax)}</td>
        <td>${esc(club.capacity)}</td>
        <td>${esc(formatPrice(club.price))}</td>
        <td>${statusPill(club.status)}</td>
        <td><div class="admin-actions">
            <button data-club-edit="${club.id}">Изменить</button>
            <button class="is-danger" data-club-delete="${club.id}">Удалить</button></div></td>
    </tr>`).join('') : '<tr><td colspan="8">Кружки не найдены.</td></tr>';
}

// ---------- Расписание ----------
function renderLessons() {
    const f = filters.lessons.elements;
    const today = todayIso();
    const rows = data.lessons.filter(lesson =>
        (!f.club.value || Number(lesson.clubId) === Number(f.club.value))
        && (!f.status.value || lesson.status === f.status.value)
        && (f.period.value === '' || (f.period.value === 'upcoming' ? lesson.date >= today : lesson.date < today))
    );
    // Предстоящие показываем от ближайшего к дальнему
    if (f.period.value === 'upcoming') rows.reverse();

    document.querySelector('#admin-lessons').innerHTML = rows.length ? rows.map(lesson => {
        const open = ['Запланировано', 'Перенесено'].includes(lesson.status);
        const filled = percent(lesson.confirmed, lesson.capacity);
        return `<tr>
            <td>${esc(formatDateWithDay(lesson.date))}</td>
            <td>${esc(lesson.start)}–${esc(lesson.end)}</td>
            <td>${esc(lesson.club)}</td>
            <td>${esc(lesson.teacher)}</td>
            <td>${esc(lesson.room)}</td>
            <td>${esc(lesson.confirmed)} из ${esc(lesson.capacity)} <small>(${filled}%)</small></td>
            <td>${statusPill(lesson.status)}</td>
            <td><div class="admin-actions">${open ? `
                <button data-lesson-edit="${lesson.id}">Изменить</button>
                <button class="is-danger" data-lesson-status="${lesson.id}" data-status="Отменено">Отменить</button>` : '—'}</div></td>
        </tr>`;
    }).join('') : '<tr><td colspan="8">Занятий по заданным условиям нет.</td></tr>';
}

// ---------- Пользователи ----------
function renderUsers() {
    const f = filters.users.elements;
    const rows = data.users.filter(user =>
        matches(`${user.name} ${user.email} ${user.phone}`, f.query.value)
        && (!f.role.value || Number(user.roleId) === Number(f.role.value))
    );
    document.querySelector('#admin-users').innerHTML = rows.length ? rows.map(user => {
        const self = Number(user.id) === currentUser.id;
        const roleCell = !self
            ? `<select data-user-role="${user.id}">${data.roles.map(role =>
                `<option value="${role.id}"${Number(role.id) === Number(user.roleId) ? ' selected' : ''}>${esc(role.name)}</option>`).join('')}</select>`
            : esc(user.role) + (self ? ' <small>(это вы)</small>' : '');
        const statusCell = !self && user.status !== 'Удалена'
            ? `<select data-user-status="${user.id}">${['Активна', 'Заблокирована'].map(status =>
                `<option${status === user.status ? ' selected' : ''}>${status}</option>`).join('')}</select>`
            : statusPill(user.status);
        return `<tr>
            <td>${esc(user.name)}</td>
            <td>${esc(user.email)}<br>${esc(user.phone)}</td>
            <td>${esc(formatDate(user.registeredAt))}</td>
            <td>${roleCell}</td>
            <td>${statusCell}</td>
        </tr>`;
    }).join('') : '<tr><td colspan="5">Пользователи не найдены.</td></tr>';
}

// ---------- Статистика и расчёты ----------
function renderStats() {
    const stats = data.clubStats.map(row => {
        const confirmed = Number(row.confirmed);
        return {
            ...row,
            lessons: Number(row.lessons),
            places: Number(row.places),
            confirmed,
            cancelled: Number(row.cancelled),
            total: Number(row.total),
            attended: Number(row.attended),
            marked: Number(row.marked),
            revenue: Number(row.revenue),   // сумма платежей со статусом «Оплачен»
            refunded: Number(row.refunded)  // сумма возвращённых платежей
        };
    });

    // Итоги: сумма по всем кружкам
    const sum = key => stats.reduce((total, row) => total + row[key], 0);
    const totals = {
        lessons: sum('lessons'), places: sum('places'), confirmed: sum('confirmed'), cancelled: sum('cancelled'),
        total: sum('total'), attended: sum('attended'), marked: sum('marked'), revenue: sum('revenue'), refunded: sum('refunded')
    };
    const visitors = data.users.filter(user => user.role === 'Посетитель').length;
    const people = new Set(data.enrollments.filter(item => ACTIVE.includes(item.status)).map(item => item.email)).size;

    const cards = [
        ['Посетителей зарегистрировано', visitors],
        ['Из них с активными записями', `${people} (${percent(people, visitors)}%)`],
        ['Кружков в каталоге', data.clubs.filter(club => club.status !== 'Архивный').length],
        ['Средняя заполненность', percent(totals.confirmed, totals.places) + '%'],
        ['Выручка (оплачено)', `${totals.revenue.toLocaleString('ru-RU')} ₽`],
        ['Возвращено', `${totals.refunded.toLocaleString('ru-RU')} ₽`]
    ];
    document.querySelector('#stats-summary').innerHTML =
        cards.map(([label, value]) => `<div><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('');

    // Заявки по статусам
    const byStatus = {};
    for (const item of data.enrollments) byStatus[item.status] = (byStatus[item.status] || 0) + 1;
    document.querySelector('#stats-statuses').innerHTML = bars(Object.entries(byStatus), data.enrollments.length);

    // Подтверждённые записи по направлениям
    const byDirection = {};
    for (const row of stats) byDirection[row.direction] = (byDirection[row.direction] || 0) + row.confirmed;
    document.querySelector('#stats-directions').innerHTML = bars(Object.entries(byDirection), totals.confirmed);

    const line = (row, name) => `<tr>
        <td>${name}</td>
        <td>${row.lessons}</td>
        <td>${row.places}</td>
        <td>${row.confirmed}</td>
        <td><span class="stats-meter"><i style="width:${percent(row.confirmed, row.places)}%"></i></span> ${percent(row.confirmed, row.places)}%</td>
        <td>${row.cancelled}</td>
        <td>${row.marked ? percent(row.attended, row.marked) + '%' : '—'}</td>
        <td>${row.revenue ? row.revenue.toLocaleString('ru-RU') + ' ₽' : '—'}</td>
        <td>${row.refunded ? row.refunded.toLocaleString('ru-RU') + ' ₽' : '—'}</td>
    </tr>`;
    document.querySelector('#stats-clubs').innerHTML = stats.map(row => line(row, esc(row.name))).join('');
    document.querySelector('#stats-clubs-total').innerHTML = line(totals, '<b>Итого</b>');
}

// Горизонтальные столбики: [название, значение], доля считается от whole
function bars(entries, whole) {
    if (!entries.length || !whole) return '<p class="stats-note">Данных пока нет.</p>';
    return entries
        .sort((a, b) => b[1] - a[1])
        .map(([label, value]) => `<div class="stats-bar">
            <span class="stats-bar__label">${esc(label)}</span>
            <span class="stats-bar__track"><i style="width:${percent(value, whole)}%"></i></span>
            <span class="stats-bar__value">${value} · ${percent(value, whole)}%</span>
        </div>`).join('');
}

// ---------- Действия ----------

// Выполняет изменение на сервере, показывает сообщение и перечитывает данные
async function act(path, body) {
    try {
        const result = await api(path, body);
        toast(result.message);
        await loadAdmin();
        return true;
    } catch (error) {
        toast(error.message, true);
        return error;
    }
}

document.addEventListener('click', event => {
    const tab = event.target.closest('[data-admin-tab]');
    if (tab) {
        document.querySelectorAll('[data-admin-tab]').forEach(item => item.classList.toggle('is-active', item === tab));
        document.querySelectorAll('[data-admin-panel]').forEach(panel =>
            panel.classList.toggle('is-active', panel.dataset.adminPanel === tab.dataset.adminTab));
        return;
    }
    if (!data) return;

    const enroll = event.target.closest('[data-enroll]');
    if (enroll) {
        let reason = '';
        if (enroll.dataset.status === 'Отклонена') {
            reason = prompt('Причина отклонения заявки (её увидит пользователь):', 'Группа уже сформирована');
            if (reason === null) return;
        }
        act('admin.php?action=enrollment_status', { id: Number(enroll.dataset.enroll), status: enroll.dataset.status, reason });
        return;
    }

    const clubEdit = event.target.closest('[data-club-edit]');
    if (clubEdit) {
        const club = data.clubs.find(item => Number(item.id) === Number(clubEdit.dataset.clubEdit));
        for (const key of ['id', 'name', 'description', 'directionId', 'teacherId', 'ageMin', 'ageMax', 'duration', 'capacity', 'status']) {
            clubForm.elements[key].value = club[key];
        }
        clubForm.elements.price.value = club.price === null ? '' : Number(club.price);
        document.querySelector('#club-form-title').textContent = `Изменить кружок «${club.name}»`;
        clubForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
    }

    const clubDelete = event.target.closest('[data-club-delete]');
    if (clubDelete) {
        const club = data.clubs.find(item => Number(item.id) === Number(clubDelete.dataset.clubDelete));
        if (confirm(`Удалить кружок «${club.name}»?\nЕсли у него есть занятия, он будет перенесён в архив.`)) {
            act('admin.php?action=club_delete', { id: Number(club.id) });
        }
        return;
    }

    const lessonEdit = event.target.closest('[data-lesson-edit]');
    if (lessonEdit) {
        const lesson = data.lessons.find(item => Number(item.id) === Number(lessonEdit.dataset.lessonEdit));
        for (const key of ['id', 'clubId', 'roomId', 'date', 'start', 'end', 'capacity']) {
            lessonForm.elements[key].value = lesson[key];
        }
        document.querySelector('#lesson-form-title').textContent = `Изменить занятие ${formatDate(lesson.date)} — «${lesson.club}»`;
        lessonForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
    }

    const lessonStatus = event.target.closest('[data-lesson-status]');
    if (lessonStatus) {
        const lesson = data.lessons.find(item => Number(item.id) === Number(lessonStatus.dataset.lessonStatus));
        const question = `Отменить занятие «${lesson.club}» ${formatDate(lesson.date)}?\nВсе активные записи на него будут отменены, участники получат уведомление.`;
        if (confirm(question)) act('admin.php?action=lesson_status', { id: Number(lesson.id), status: 'Отменено' });
    }
});

// Смена роли или статуса пользователя
document.addEventListener('change', event => {
    const select = event.target.closest('[data-user-role], [data-user-status]');
    if (!select) return;
    const id = Number(select.dataset.userRole || select.dataset.userStatus);
    const row = select.closest('tr');
    act('admin.php?action=user_save', {
        id,
        roleId: Number(row.querySelector('[data-user-role]').value),
        status: row.querySelector('[data-user-status]')?.value || 'Активна'
    });
});

// Фильтры таблиц: перерисовка при каждом изменении
filters.enrollments.addEventListener('input', renderEnrollments);
filters.clubs.addEventListener('input', renderClubs);
filters.lessons.addEventListener('input', renderLessons);
filters.users.addEventListener('input', renderUsers);
for (const form of Object.values(filters)) {
    form.addEventListener('submit', event => event.preventDefault());
    form.addEventListener('reset', () => setTimeout(renderAll));
}

// ---------- Формы кружка и занятия ----------

// Проверка формы перед отправкой. checks — объект { имяПоля: функция(значение) → текст ошибки }
function checkForm(form, checks) {
    let firstInvalid = null;
    for (const [name, check] of Object.entries(checks)) {
        const message = check(form.elements[name].value.trim());
        setFieldError(form, name, message);
        if (message && !firstInvalid) firstInvalid = form.elements[name];
    }
    firstInvalid?.focus();
    return !firstInvalid;
}

function clearFormErrors(form) {
    form.querySelectorAll('.field-error').forEach(note => note.remove());
    form.querySelectorAll('.is-invalid').forEach(input => input.classList.remove('is-invalid'));
}

const inRange = (value, min, max) => value !== '' && Number.isInteger(Number(value)) && Number(value) >= min && Number(value) <= max;

clubForm.addEventListener('submit', async event => {
    event.preventDefault();
    const e = clubForm.elements;
    const message = document.querySelector('#club-message');
    setFormMessage(message, '');

    const valid = checkForm(clubForm, {
        name: value => (value.length >= 3 ? '' : 'Название: не короче 3 символов.'),
        directionId: value => (value ? '' : 'Выберите направление.'),
        teacherId: value => (value ? '' : 'Выберите преподавателя.'),
        ageMin: value => (inRange(value, 0, 100) ? '' : 'Целое число от 0 до 100.'),
        ageMax: value => (!inRange(value, 0, 120) ? 'Целое число от 0 до 120.'
            : Number(value) < Number(e.ageMin.value) ? 'Не меньше минимального возраста.' : ''),
        duration: value => (inRange(value, 15, 300) ? '' : 'От 15 до 300 минут.'),
        capacity: value => (inRange(value, 1, 200) ? '' : 'От 1 до 200 человек.'),
        price: value => (value === '' || Number(value) >= 0 ? '' : 'Стоимость не может быть отрицательной.'),
        description: value => (value.length >= 10 ? '' : 'Описание: не короче 10 символов.')
    });
    if (!valid) return;

    const result = await act('admin.php?action=club_save', {
        id: Number(e.id.value) || 0,
        name: e.name.value.trim(),
        description: e.description.value.trim(),
        directionId: Number(e.directionId.value),
        teacherId: Number(e.teacherId.value),
        ageMin: e.ageMin.value,
        ageMax: e.ageMax.value,
        duration: e.duration.value,
        capacity: e.capacity.value,
        price: e.price.value,
        status: e.status.value
    });
    if (result === true) clubForm.reset();
    else {
        showServerErrors(clubForm, result.fields);
        setFormMessage(message, result.message, true);
    }
});

clubForm.addEventListener('reset', () => {
    clubForm.elements.id.value = '';
    document.querySelector('#club-form-title').textContent = 'Добавить кружок';
    setFormMessage(document.querySelector('#club-message'), '');
    clearFormErrors(clubForm);
});

// Лимит мест по умолчанию — меньшее из двух: вместимость группы кружка и вместимость аудитории
function fillLessonCapacity() {
    const e = lessonForm.elements;
    const club = data?.clubs.find(item => Number(item.id) === Number(e.clubId.value));
    const room = data?.rooms.find(item => Number(item.id) === Number(e.roomId.value));
    if (club && room) e.capacity.value = Math.min(Number(club.capacity), Number(room.capacity));
}
lessonForm.elements.roomId.addEventListener('change', fillLessonCapacity);

// При выборе кружка подставляем лимит мест и время окончания
lessonForm.elements.clubId.addEventListener('change', () => {
    fillLessonCapacity();
});
lessonForm.elements.start.addEventListener('change', () => {
    const e = lessonForm.elements;
    const club = data?.clubs.find(item => Number(item.id) === Number(e.clubId.value));
    if (!club || !e.start.value || e.end.value) return;
    // Окончание = начало + длительность занятия кружка
    const [hours, minutes] = e.start.value.split(':').map(Number);
    const total = Math.min(hours * 60 + minutes + Number(club.duration), 23 * 60 + 59);
    e.end.value = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
});

lessonForm.addEventListener('submit', async event => {
    event.preventDefault();
    const e = lessonForm.elements;
    const message = document.querySelector('#lesson-message');
    setFormMessage(message, '');
    const room = data.rooms.find(item => Number(item.id) === Number(e.roomId.value));
    const club = data.clubs.find(item => Number(item.id) === Number(e.clubId.value));

    const valid = checkForm(lessonForm, {
        clubId: value => (value ? '' : 'Выберите кружок.'),
        roomId: value => (value ? '' : 'Выберите аудиторию.'),
        date: value => (!value ? 'Укажите дату.' : value < todayIso() ? 'Дата не может быть в прошлом.' : ''),
        start: value => (value ? '' : 'Укажите время начала.'),
        end: value => (!value ? 'Укажите время окончания.' : value <= e.start.value ? 'Окончание должно быть позже начала.' : ''),
        capacity: value => (!inRange(value, 1, 1000) ? 'Не меньше 1 места.'
            : room && Number(value) > Number(room.capacity) ? `В аудитории только ${room.capacity} мест.`
            : club && Number(value) > Number(club.capacity) ? `В группе кружка только ${club.capacity} мест.` : '')
    });
    if (!valid) return;

    const result = await act('admin.php?action=lesson_save', {
        id: Number(e.id.value) || 0,
        clubId: Number(e.clubId.value),
        roomId: Number(e.roomId.value),
        date: e.date.value,
        start: e.start.value,
        end: e.end.value,
        capacity: e.capacity.value
    });
    if (result === true) lessonForm.reset();
    else {
        showServerErrors(lessonForm, result.fields);
        setFormMessage(message, result.message, true);
    }
});

lessonForm.addEventListener('reset', () => {
    lessonForm.elements.id.value = '';
    document.querySelector('#lesson-form-title').textContent = 'Добавить занятие';
    setFormMessage(document.querySelector('#lesson-message'), '');
    clearFormErrors(lessonForm);
});

authReady.then(loadAdmin);
