'use strict';

// Страница «Кружки и клубы»: каталог из базы данных, поиск, фильтры,
// окно с расписанием кружка и запись на занятие.

const clubsList = document.querySelector('#clubs-list');
const filtersForm = document.querySelector('#clubs-filters');
const clubsCount = document.querySelector('#clubs-count');
const detailsModal = document.querySelector('#clubs-details-modal');

let allClubs = [];      // все кружки, полученные с сервера
let openedClubId = null; // кружок, открытый в окне

// ---------- Загрузка данных ----------
async function loadCatalog() {
    try {
        const data = await api('catalog.php');
        allClubs = data.clubs;
        fillSelect(filtersForm.elements.direction, data.directions);
        fillSelect(filtersForm.elements.teacher, data.teachers);
        restoreFiltersFromUrl();
        renderClubs();
        openClubFromHash();
    } catch (error) {
        clubsList.innerHTML = `<p class="clubs-empty clubs-empty_error">${esc(error.message)}</p>`;
    }
}

// Добавляет в выпадающий список варианты из справочника, сохраняя первый пункт «Все …»
function fillSelect(select, items) {
    const selected = select.value;
    select.length = 1;
    for (const item of items) {
        select.add(new Option(item.name, item.id));
    }
    select.value = selected;
}

// ---------- Расчёты по кружку ----------

// Сумма свободных мест на всех предстоящих занятиях кружка
function freePlaces(club) {
    return club.lessons.reduce((sum, lesson) => sum + lesson.free, 0);
}

// Ближайшее занятие (список занятий уже отсортирован сервером по дате)
function nearestLesson(club) {
    return club.lessons[0] || null;
}

function ageLabel(club) {
    return club.ageMax >= 100 ? `от ${club.ageMin} лет` : `${club.ageMin}–${club.ageMax} лет`;
}

// Дни недели, по которым идут занятия: 'вт, сб'
function weekdaysLabel(club) {
    const days = [...new Set(club.lessons.map(lesson => parseDate(lesson.date).getDay()))];
    days.sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)); // неделя начинается с понедельника
    return days.map(day => WEEKDAYS_SHORT[day]).join(', ');
}

// ---------- Поиск и фильтрация ----------
// Возвращает кружки, подходящие под все заданные условия, в выбранном порядке.
function filterClubs() {
    const f = filtersForm.elements;
    const words = f.query.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const direction = Number(f.direction.value);
    const teacher = Number(f.teacher.value);
    const age = f.age.value === '' ? null : Number(f.age.value);
    const weekday = f.weekday.value === '' ? null : Number(f.weekday.value);

    const result = allClubs.filter(club => {
        // Поиск: каждое введённое слово должно встретиться в названии, описании,
        // направлении или имени преподавателя
        const text = `${club.name} ${club.description} ${club.direction} ${club.teacher}`.toLowerCase();
        if (!words.every(word => text.includes(word))) return false;

        if (direction && club.directionId !== direction) return false;
        if (teacher && club.teacherId !== teacher) return false;
        if (age !== null && (age < club.ageMin || age > club.ageMax)) return false;
        if (weekday !== null && !club.lessons.some(lesson => parseDate(lesson.date).getDay() === weekday)) return false;
        if (f.onlyFree.checked && (club.status !== 'Доступен' || freePlaces(club) === 0)) return false;
        if (f.onlyFreeOfCharge.checked && club.price !== null) return false;
        return true;
    });

    const byName = (a, b) => a.name.localeCompare(b.name, 'ru');
    const sorters = {
        name: byName,
        // Кружки без занятий — в конец списка
        date: (a, b) => (nearestLesson(a)?.date || '9999').localeCompare(nearestLesson(b)?.date || '9999') || byName(a, b),
        price: (a, b) => (a.price || 0) - (b.price || 0) || byName(a, b),
        free: (a, b) => freePlaces(b) - freePlaces(a) || byName(a, b)
    };
    return result.sort(sorters[f.sort.value] || byName);
}

// ---------- Отрисовка каталога ----------
function renderClubs() {
    const clubs = filterClubs();
    clubsCount.textContent = clubs.length === allClubs.length
        ? `Всего кружков: ${allClubs.length}`
        : `Найдено: ${clubs.length} из ${allClubs.length}`;
    saveFiltersToUrl();

    if (!clubs.length) {
        clubsList.innerHTML = `<div class="clubs-empty">
            <p>По заданным условиям кружки не найдены.</p>
            <button class="clubs-filters__reset" type="button" data-reset-filters>Сбросить фильтры</button>
        </div>`;
        return;
    }
    clubsList.innerHTML = clubs.map(clubCard).join('');
}

function clubCard(club) {
    const free = freePlaces(club);
    const lesson = nearestLesson(club);
    const days = weekdaysLabel(club);

    let places;
    let placesClass = '';
    if (club.status !== 'Доступен') {
        places = 'Набор временно закрыт';
        placesClass = ' clubs-card__places_closed';
    } else if (!lesson) {
        places = 'Занятия пока не назначены';
        placesClass = ' clubs-card__places_closed';
    } else if (free === 0) {
        places = 'Свободных мест нет';
        placesClass = ' clubs-card__places_closed';
    } else {
        places = `${free} ${plural(free, 'свободное место', 'свободных места', 'свободных мест')} · ближайшее занятие ${formatDateWithDay(lesson.date)} в ${lesson.start}`;
    }

    return `<article class="clubs-card" data-club-card data-id="${club.id}">
        <div class="clubs-card__image" aria-hidden="true">
            <img src="img/clubs-placeholder.svg" alt="">
        </div>
        <div class="clubs-card__content">
            <span class="clubs-card__direction">${esc(club.direction)}</span>
            <h2>${esc(club.name)}</h2>
            <p class="clubs-card__schedule">${esc(ageLabel(club))} · ${club.duration} мин · ${esc(formatPrice(club.price))}${days ? ' · ' + esc(days) : ''}</p>
            <p class="clubs-card__description">${esc(club.description)}</p>
            <p class="clubs-card__teacher">Преподаватель: ${esc(club.teacher)}</p>
            <p class="clubs-card__places${placesClass}">${esc(places)}</p>
            <div class="clubs-card__actions">
                <button class="clubs-more" type="button" data-club-open="${club.id}">Подробнее</button>
            </div>
        </div>
    </article>`;
}

// ---------- Фильтры в адресе страницы ----------
// Выбранные условия записываются в адрес (clubs.html?direction=1&age=10),
// поэтому ссылкой на результат поиска можно поделиться, а после обновления страницы фильтр сохраняется.
function saveFiltersToUrl() {
    const params = new URLSearchParams();
    for (const element of filtersForm.elements) {
        if (!element.name) continue;
        if (element.type === 'checkbox') {
            if (element.checked) params.set(element.name, '1');
        } else if (element.value && !(element.name === 'sort' && element.value === 'name')) {
            params.set(element.name, element.value.trim());
        }
    }
    const query = params.toString();
    history.replaceState(null, '', location.pathname + (query ? '?' + query : '') + location.hash);
}

function restoreFiltersFromUrl() {
    const params = new URLSearchParams(location.search);
    for (const element of filtersForm.elements) {
        if (!element.name || !params.has(element.name)) continue;
        if (element.type === 'checkbox') element.checked = true;
        else element.value = params.get(element.name);
    }
}

filtersForm.addEventListener('input', renderClubs);
filtersForm.addEventListener('submit', event => event.preventDefault());
filtersForm.addEventListener('reset', () => setTimeout(renderClubs)); // значения сбрасываются после события

// ---------- Окно кружка ----------
function openClub(clubId) {
    const club = allClubs.find(item => item.id === Number(clubId));
    if (!club) return;
    openedClubId = club.id;

    document.querySelector('#clubs-details-title').textContent = club.name;
    document.querySelector('#clubs-details-direction').textContent = club.direction;
    document.querySelector('#clubs-details-description').textContent = club.description;
    document.querySelector('#clubs-details-age').textContent = ageLabel(club);
    document.querySelector('#clubs-details-duration').textContent = `${club.duration} минут`;
    document.querySelector('#clubs-details-price').textContent = formatPrice(club.price);
    document.querySelector('#clubs-details-teacher').textContent = club.teacher;
    document.querySelector('#clubs-details-teacher-spec').textContent = club.teacherSpec;
    document.querySelector('#clubs-details-teacher-avatar').textContent = club.teacher.charAt(0);
    document.querySelector('#clubs-details-count').textContent =
        `${club.lessons.length} ${plural(club.lessons.length, 'занятие', 'занятия', 'занятий')}`;
    document.querySelector('#clubs-details-lessons').innerHTML = lessonsList(club);

    detailsModal.classList.add('is-open');
    detailsModal.setAttribute('aria-hidden', 'false');
    document.documentElement.classList.add('clubs-details-open');
    document.body.classList.add('clubs-details-open');
    history.replaceState(null, '', location.pathname + location.search + '#club-' + club.id);
}

function lessonsList(club) {
    if (club.status !== 'Доступен') {
        return '<p class="lesson-list__empty">Набор в этот кружок временно закрыт.</p>';
    }
    if (!club.lessons.length) {
        return '<p class="lesson-list__empty">Предстоящих занятий пока нет. Загляните позже.</p>';
    }
    return club.lessons.map(lesson => {
        const full = lesson.free === 0;
        const percent = Math.round((lesson.capacity - lesson.free) / lesson.capacity * 100);
        return `<div class="lesson-row${full ? ' lesson-row_full' : ''}">
            <div class="lesson-row__when">
                <strong>${esc(formatDate(lesson.date))}</strong>
                <span>${esc(WEEKDAYS[parseDate(lesson.date).getDay()])}, ${esc(lesson.start)}–${esc(lesson.end)}</span>
            </div>
            <div class="lesson-row__where">Аудитория ${esc(lesson.room)}${lesson.status === 'Перенесено' ? ' · <em>перенесено</em>' : ''}</div>
            <div class="lesson-row__places">
                <span>${full ? 'Мест нет' : `Свободно ${lesson.free} из ${lesson.capacity}`}</span>
                <span class="lesson-row__bar" aria-hidden="true"><i style="width:${percent}%"></i></span>
            </div>
            <button class="lesson-row__join" type="button" data-lesson-join="${lesson.id}"${full ? ' disabled' : ''}>${full ? 'Мест нет' : club.price ? 'Записаться и оплатить' : 'Записаться'}</button>
        </div>`;
    }).join('');
}

function closeClub() {
    openedClubId = null;
    detailsModal.classList.remove('is-open');
    detailsModal.setAttribute('aria-hidden', 'true');
    document.documentElement.classList.remove('clubs-details-open');
    document.body.classList.remove('clubs-details-open');
    history.replaceState(null, '', location.pathname + location.search);
}

// Адрес вида clubs.html#club-5 сразу открывает окно кружка (используется после входа)
function openClubFromHash() {
    const match = location.hash.match(/^#club-(\d+)$/);
    if (match) openClub(match[1]);
}

// ---------- Запись на занятие ----------
async function joinLesson(lessonId, button) {
    const club = allClubs.find(item => item.id === openedClubId);
    const lesson = club.lessons.find(item => item.id === Number(lessonId));

    // Гостю предлагаем войти или зарегистрироваться; после входа он вернётся в это же окно
    if (!currentUser) {
        rememberReturnPage('clubs.html#club-' + club.id);
        closeClubKeepHash();
        openLoginModal('Чтобы записаться на занятие, войдите в аккаунт или зарегистрируйтесь.');
        return;
    }
    if (currentUser.role !== 'Посетитель') {
        toast('Записываться на занятия могут только посетители.', true);
        return;
    }

    // Платное занятие — переход на страницу оплаты; запись создаётся после неё
    if (club.price) {
        location.href = 'pay.html?lesson=' + lesson.id;
        return;
    }

    const question = `Записаться на занятие?\n\n${club.name}\n${formatDateWithDay(lesson.date)}, ${lesson.start}–${lesson.end}\nАудитория ${lesson.room}\nЗанятие бесплатное`;
    if (!confirm(question)) return;

    button.disabled = true;
    try {
        const data = await api('enrollments.php?action=create', { lessonId: lesson.id });
        toast(data.message);
    } catch (error) {
        toast(error.message, true);
    }
    // В любом случае перечитываем каталог: число свободных мест могло измениться
    await reloadKeepingModal();
}

function closeClubKeepHash() {
    detailsModal.classList.remove('is-open');
    detailsModal.setAttribute('aria-hidden', 'true');
    document.documentElement.classList.remove('clubs-details-open');
    document.body.classList.remove('clubs-details-open');
}

async function reloadKeepingModal() {
    const clubId = openedClubId;
    try {
        allClubs = (await api('catalog.php')).clubs;
    } catch (error) {
        toast(error.message, true);
        return;
    }
    renderClubs();
    if (clubId) openClub(clubId);
}

// ---------- Обработка нажатий ----------
document.addEventListener('click', event => {
    const openButton = event.target.closest('[data-club-open]');
    if (openButton) {
        openClub(openButton.dataset.clubOpen);
        return;
    }
    const joinButton = event.target.closest('[data-lesson-join]');
    if (joinButton) {
        joinLesson(joinButton.dataset.lessonJoin, joinButton);
        return;
    }
    if (event.target.closest('[data-clubs-details-close]')) closeClub();
    if (event.target.closest('[data-reset-filters]')) filtersForm.reset();
});

document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && openedClubId) closeClub();
});

// Каталог загружается после того, как стало известно, кто вошёл
authReady.then(loadCatalog);
