'use strict';

// Кабинет преподавателя: свои занятия, списки участников и отметка посещаемости.

const lessonsBox = document.querySelector('#teacher-lessons');
let teacherLessons = [];
let teacherTab = 'upcoming';

const ATTENDANCE = ['Присутствовал', 'Отсутствовал', 'Уважительная причина'];

async function loadTeacher() {
    try {
        const data = await api('teacher.php');
        teacherLessons = data.lessons;
        document.querySelector('#teacher-name').textContent = data.teacher.name;
        document.querySelector('#teacher-spec').textContent =
            `${data.teacher.spec}. Расписание ваших занятий, списки участников и отметка посещаемости.`;
        renderTeacher();
    } catch (error) {
        lessonsBox.innerHTML = `<p class="teacher-empty">${esc(error.message)}</p>`;
    }
}

// Занятие считается предстоящим, пока оно не началось и не закрыто
const isUpcoming = lesson => !lesson.started && ['Запланировано', 'Перенесено'].includes(lesson.status);

function renderTeacher() {
    const upcoming = teacherLessons.filter(isUpcoming);
    const past = teacherLessons.filter(lesson => !isUpcoming(lesson));

    const confirmed = lesson => lesson.people.filter(person => person.status === 'Подтверждена');

    document.querySelectorAll('[data-teacher-tab]').forEach(tab =>
        tab.classList.toggle('is-active', tab.dataset.teacherTab === teacherTab));

    // Предстоящие — от ближайшего, прошедшие — от последнего
    const list = teacherTab === 'upcoming' ? [...upcoming].reverse() : past;
    if (!list.length) {
        lessonsBox.innerHTML = `<p class="teacher-empty">${teacherTab === 'upcoming' ? 'Предстоящих занятий нет.' : 'Прошедших занятий нет.'}</p>`;
        return;
    }

    lessonsBox.innerHTML = list.map(lesson => {
        const taken = confirmed(lesson).length;
        const rows = lesson.people.length ? lesson.people.map(person => {
            let attendance = '—';
            if (lesson.started && person.status === 'Подтверждена' && lesson.status !== 'Отменено') {
                attendance = `<select data-attendance="${person.id}">
                    <option value="">Не отмечено</option>
                    ${ATTENDANCE.map(status => `<option${status === person.attendance ? ' selected' : ''}>${status}</option>`).join('')}
                </select>`;
            }
            return `<tr>
                <td>${esc(person.name)}</td>
                <td>${esc(person.phone)}</td>
                <td>${esc(person.status === 'Подтверждена' ? 'Подтверждена' : 'Ожидает подтверждения')}</td>
                <td>${attendance}</td>
            </tr>`;
        }).join('') : '<tr><td colspan="4">На это занятие пока никто не записан.</td></tr>';

        return `<article class="teacher-lesson">
            <header>
                <div>
                    <h2>${esc(lesson.club)}</h2>
                    <p>${esc(formatDateWithDay(lesson.date))}, ${esc(lesson.start)}–${esc(lesson.end)} · аудитория ${esc(lesson.room)}</p>
                </div>
                <div class="teacher-lesson__meta">
                    <span class="status-pill status-pill_${lesson.status === 'Отменено' ? 'bad' : lesson.status === 'Завершено' ? 'done' : 'ok'}">${esc(lesson.status)}</span>
                    <span>Подтверждено ${taken} из ${esc(lesson.capacity)}</span>
                </div>
            </header>
            <div class="admin-table-wrap">
                <table class="admin-table">
                    <thead><tr><th>Участник</th><th>Телефон</th><th>Запись</th><th>Посещаемость</th></tr></thead>
                    <tbody>${rows}</tbody>
                </table>
            </div>
        </article>`;
    }).join('');
}

document.addEventListener('click', event => {
    const tab = event.target.closest('[data-teacher-tab]');
    if (!tab) return;
    teacherTab = tab.dataset.teacherTab;
    renderTeacher();
});

document.addEventListener('change', async event => {
    const select = event.target.closest('[data-attendance]');
    if (!select || !select.value) return;
    try {
        const result = await api('teacher.php?action=attendance', {
            enrollmentId: Number(select.dataset.attendance),
            status: select.value
        });
        toast(result.message);
    } catch (error) {
        toast(error.message, true);
    }
    loadTeacher();
});

authReady.then(loadTeacher);
