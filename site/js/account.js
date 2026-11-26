'use strict';

// Личный кабинет посетителя: личные данные, уведомления (account.html)
// и список собственных записей с отменой (records.html).

// ---------- Личные данные ----------
const PROFILE_RULES = { firstName: 'firstName', lastName: 'lastName', phone: 'phone', birthday: 'birthday' };
const profileForm = document.querySelector('#profile-form');

function fillProfile(user) {
    document.querySelector('#account-greeting').textContent = user.fullName;
    profileForm.elements.firstName.value = user.firstName;
    profileForm.elements.lastName.value = user.lastName;
    profileForm.elements.email.value = user.email;
    profileForm.elements.phone.value = user.phone;
    profileForm.elements.birthday.value = user.birthday || '';
}

if (profileForm) {
    const message = document.querySelector('#profile-message');
    attachLiveValidation(profileForm, PROFILE_RULES);
    attachPhoneMask(profileForm.elements.phone);
    profileForm.elements.birthday.max = todayIso();

    authReady.then(fillProfile);

    profileForm.addEventListener('submit', async event => {
        event.preventDefault();
        setFormMessage(message, '');
        if (!validateForm(profileForm, PROFILE_RULES)) return;

        const button = profileForm.querySelector('[type="submit"]');
        button.disabled = true;
        try {
            const data = await api('auth.php?action=profile', {
                firstName: profileForm.elements.firstName.value.trim(),
                lastName: profileForm.elements.lastName.value.trim(),
                phone: profileForm.elements.phone.value.trim(),
                birthday: profileForm.elements.birthday.value
            });
            currentUser = data.user;
            fillProfile(data.user);
            updateHeader(data.user);
            setFormMessage(message, data.message);
        } catch (error) {
            showServerErrors(profileForm, error.fields);
            setFormMessage(message, error.message, true);
        }
        button.disabled = false;
    });
}

// ---------- Уведомления (notifications.html) ----------
async function loadNotifications() {
    const list = document.querySelector('#notification-list');
    try {
        const data = await api('auth.php?action=notifications');
        list.innerHTML = data.notifications.length
            ? data.notifications.map(item => `<li class="${item.isRead ? '' : 'is-new'}">
                    <span>${esc(item.message)}</span>
                    <time>${esc(formatDate(item.createdAt))} ${esc(item.createdAt.slice(11))}</time>
                </li>`).join('')
            : '<li class="notification-list__empty">Уведомлений пока нет.</li>';
    } catch (error) {
        list.innerHTML = `<li class="notification-list__empty">${esc(error.message)}</li>`;
    }
}

if (document.querySelector('#notification-list')) {
    authReady.then(user => {
        document.querySelector('#account-greeting').textContent = user.fullName;
        loadNotifications();
    });
}

// ---------- Мои записи ----------
const recordsList = document.querySelector('#records-list');
let myRecords = [];
let selectedTab = 'active';

// К какой вкладке относится запись
function recordTab(record) {
    if (['Отменена', 'Отменена системой', 'Отклонена'].includes(record.status)) return 'cancelled';
    // Занятие прошло или отмечено завершённым — запись уходит в «Завершённые»
    if (record.isPast || record.lessonStatus === 'Завершено') return 'done';
    return 'active';
}

// Статус, понятный посетителю
function recordStatusLabel(record) {
    if (recordTab(record) === 'done') {
        return 'Занятие состоялось';
    }
    return {
        'Новая': 'Ожидает подтверждения',
        'Подтверждена': 'Подтверждена',
        'Отклонена': 'Отклонена',
        'Отменена': 'Отменена вами',
        'Отменена системой': 'Отменена центром'
    }[record.status] || record.status;
}

async function loadRecords() {
    try {
        myRecords = (await api('enrollments.php')).records;
        renderRecords();
    } catch (error) {
        recordsList.innerHTML = `<div class="records-empty"><p>${esc(error.message)}</p></div>`;
    }
}

function renderRecords() {
    // Счётчики на вкладках
    document.querySelectorAll('[data-record-tab]').forEach(tab => {
        const count = myRecords.filter(record => recordTab(record) === tab.dataset.recordTab).length;
        tab.textContent = `${tab.dataset.title} (${count})`;
        tab.classList.toggle('is-active', tab.dataset.recordTab === selectedTab);
        tab.setAttribute('aria-selected', tab.dataset.recordTab === selectedTab);
    });

    const records = myRecords.filter(record => recordTab(record) === selectedTab);
    // Предстоящие — от ближайшего занятия к дальнему, остальные — от свежих к старым
    if (selectedTab === 'active') records.reverse();

    if (!records.length) {
        const text = {
            active: 'У вас пока нет предстоящих записей.',
            done: 'Завершённых записей пока нет.',
            cancelled: 'Отменённых записей пока нет.'
        }[selectedTab];
        recordsList.innerHTML = `<div class="records-empty"><p>${text}</p><a href="clubs.html">Выбрать кружок или клуб</a></div>`;
        return;
    }

    recordsList.innerHTML = records.map(record => {
        const tab = recordTab(record);
        const moved = record.lessonStatus === 'Перенесено' && tab === 'active'
            ? '<p class="record-status record-status_warning">Занятие перенесено — проверьте дату и время</p>' : '';
        const reason = record.reason && tab === 'cancelled' ? `<p>Причина: ${esc(record.reason)}</p>` : '';
        // Сведения об оплате из таблицы payments
        let payment = '';
        if (record.payAmount) {
            payment = record.payStatus === 'Возвращён'
                ? `<p class="record-payment record-payment_refund">Возвращено ${esc(formatPrice(record.payAmount))} на карту •••• ${esc(record.cardLast4)}</p>`
                : `<p class="record-payment">Оплачено ${esc(formatPrice(record.payAmount))} · карта •••• ${esc(record.cardLast4)}</p>`;
        }
        const cancel = tab === 'active'
            ? `<button class="record-cancel" type="button" data-cancel="${record.id}">Отменить запись</button>` : '';

        return `<article class="record-card">
            <div class="record-image" aria-hidden="true">
                <svg viewBox="0 0 48 48"><rect x="8" y="8" width="32" height="32" rx="4" fill="#96999a"/><path d="M13 33l8-9 5 6 4-5 7 8H13Z" fill="#d9d9d9"/><circle cx="19" cy="18" r="3" fill="#d9d9d9"/></svg>
            </div>
            <div class="record-info">
                <h2>${esc(record.club)}</h2>
                <span class="record-type">${esc(record.direction)}</span>
                <p>Дата: ${esc(formatDateWithDay(record.date))}</p>
                <p>Время: ${esc(record.start)}–${esc(record.end)} · аудитория ${esc(record.room)}</p>
                <p>Преподаватель: ${esc(record.teacher)}</p>
                <p class="record-status record-status_${tab}${record.status === 'Подтверждена' ? ' record-status_confirmed' : ''}">Статус: ${esc(recordStatusLabel(record))}</p>
                ${moved}${reason}${payment}
                <p class="record-created">Заявка подана ${esc(formatDate(record.createdAt))}</p>
                ${cancel}
            </div>
        </article>`;
    }).join('');
}

if (recordsList) {
    document.querySelectorAll('[data-record-tab]').forEach(tab => {
        tab.dataset.title = tab.textContent;
        tab.addEventListener('click', () => {
            selectedTab = tab.dataset.recordTab;
            renderRecords();
        });
    });

    recordsList.addEventListener('click', async event => {
        const button = event.target.closest('[data-cancel]');
        if (!button) return;
        const record = myRecords.find(item => item.id === Number(button.dataset.cancel));
        if (!confirm(`Отменить запись на «${record.club}» ${formatDate(record.date)} в ${record.start}?\nМесто освободится для других участников.${record.payAmount ? `\n${formatPrice(record.payAmount)} вернутся на карту •••• ${record.cardLast4}.` : ''}`)) return;

        button.disabled = true;
        try {
            const data = await api('enrollments.php?action=cancel', { enrollmentId: record.id });
            toast(data.message);
        } catch (error) {
            toast(error.message, true);
        }
        loadRecords();
    });

    authReady.then(loadRecords);
}
