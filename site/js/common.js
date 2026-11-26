'use strict';

// Общие функции для всех страниц: обращение к серверу, сообщения,
// форматирование дат и проверка полей форм.

// ---------- Обращение к API ----------
// api('auth.php?action=login', { email, password }) — POST с данными в JSON;
// api('catalog.php') — GET. При ошибке выбрасывает исключение с текстом
// сообщения (error.message) и ошибками по полям формы (error.fields).
async function api(path, body) {
    let response;
    try {
        response = await fetch('api/' + path, body === undefined
            ? { credentials: 'same-origin' }
            : {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            });
    } catch (networkError) {
        throw new Error('Нет связи с сервером. Проверьте, что сайт открыт через веб-сервер (http://localhost/...).');
    }

    let data = null;
    try {
        data = await response.json();
    } catch (parseError) {
        throw new Error('Сервер вернул некорректный ответ. Проверьте, что PHP запущен.');
    }

    if (!response.ok || !data.ok) {
        const error = new Error(data.error || 'Произошла ошибка.');
        error.fields = data.fields || {};
        error.status = response.status;
        throw error;
    }
    return data;
}

// ---------- Вывод текста и дат ----------

// Экранирование: любые данные из базы вставляются в страницу только через эту функцию,
// чтобы введённый кем-то HTML-код не выполнился в чужом браузере.
function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
    ));
}

const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const WEEKDAYS_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

// '2026-12-01' → объект Date (в местном времени)
function parseDate(iso) {
    const [year, month, day] = String(iso).slice(0, 10).split('-').map(Number);
    return new Date(year, month - 1, day);
}

// '2026-12-01' → '01.12.2026'
function formatDate(iso) {
    if (!iso) return '';
    const [year, month, day] = String(iso).slice(0, 10).split('-');
    return `${day}.${month}.${year}`;
}

// '2026-12-01' → '01.12.2026, вт'
function formatDateWithDay(iso) {
    return `${formatDate(iso)}, ${WEEKDAYS_SHORT[parseDate(iso).getDay()]}`;
}

// Сегодняшняя дата в виде '2026-11-26'
function todayIso() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

// Склонение: plural(5, 'место', 'места', 'мест') → 'мест'
function plural(number, one, few, many) {
    const n = Math.abs(number) % 100;
    const n1 = n % 10;
    if (n > 10 && n < 20) return many;
    if (n1 > 1 && n1 < 5) return few;
    if (n1 === 1) return one;
    return many;
}

function formatPrice(price) {
    return price === null || price === undefined || price === ''
        ? 'Бесплатно'
        : `${Number(price).toLocaleString('ru-RU')} ₽`;
}

// ---------- Всплывающее сообщение ----------
let toastTimer = null;
function toast(message, isError = false) {
    let element = document.querySelector('#portal-toast');
    if (!element) {
        element = document.createElement('div');
        element.id = 'portal-toast';
        element.className = 'clubs-toast';
        element.setAttribute('role', 'status');
        document.body.append(element);
    }
    element.textContent = message;
    element.classList.toggle('clubs-toast_error', isError);
    element.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove('visible'), 4500);
}

// ---------- Проверка полей форм ----------
// Каждая функция возвращает текст ошибки или пустую строку, если значение верное.
// Те же проверки повторяются на сервере (api/db.php): проверку в браузере можно обойти.
const validators = {
    firstName: value => checkPersonName(value, 'Укажите имя.'),
    lastName: value => checkPersonName(value, 'Укажите фамилию.'),

    email(value) {
        if (!value) return 'Укажите электронную почту.';
        if (value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
            return 'Некорректный адрес электронной почты.';
        }
        return '';
    },

    phone(value) {
        if (!value) return 'Укажите номер телефона.';
        return phoneDigits(value).length === 10 ? '' : 'Введите номер в формате +7 (900) 000-00-00.';
    },

    birthday(value) {
        if (!value) return ''; // необязательное поле
        if (value > todayIso()) return 'Дата рождения не может быть в будущем.';
        if (value < '1900-01-01') return 'Проверьте год рождения.';
        return '';
    },

    password(value) {
        if (value.length < 6) return 'Пароль должен быть не короче 6 символов.';
        if (!/\p{L}/u.test(value) || !/\d/.test(value)) return 'Пароль должен содержать буквы и цифры.';
        return '';
    },

    // При входе сложность пароля не проверяется — только то, что он введён
    loginPassword: value => (value ? '' : 'Введите пароль.'),

    confirm: (value, form) => (value === form.elements.password.value ? '' : 'Пароли не совпадают.'),

    consent: (value, form) => (form.elements.consent.checked ? '' : 'Необходимо согласие на обработку персональных данных.')
};

function checkPersonName(value, emptyMessage) {
    if (!value) return emptyMessage;
    return /^[A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё \-]{1,79}$/.test(value)
        ? ''
        : 'Допустимы только буквы, пробел и дефис, от 2 до 80 символов.';
}

// Десять цифр номера без кода страны: '+7 (900) 111-22-33' и '8 900 111-22-33' → '9001112233'
function phoneDigits(value) {
    const text = String(value).trim();
    if (text.startsWith('+7')) return text.slice(2).replace(/\D/g, '').slice(0, 10);
    let digits = text.replace(/\D/g, '');
    // Первая цифра 7 или 8 — это код страны, а не часть номера
    if (digits[0] === '7' || digits[0] === '8') digits = digits.slice(1);
    return digits.slice(0, 10);
}

// Маска телефона: приводит номер к виду +7 (900) 111-22-33
function formatPhone(value) {
    const d = phoneDigits(value);
    if (!d) return /\d/.test(value) ? '+7 (' : '';
    let result = '+7 (' + d.slice(0, 3);
    if (d.length >= 3) result += ') ' + d.slice(3, 6);
    if (d.length >= 6) result += '-' + d.slice(6, 8);
    if (d.length >= 8) result += '-' + d.slice(8, 10);
    return result;
}

function attachPhoneMask(input) {
    if (!input) return;
    input.addEventListener('input', event => {
        // При стирании маску не навязываем, иначе скобку и дефис невозможно удалить
        if (event.inputType && event.inputType.startsWith('delete')) return;
        input.value = formatPhone(input.value);
    });
}

// Показывает или убирает текст ошибки под полем формы
function setFieldError(form, name, message) {
    const input = form.elements[name];
    if (!input) return;
    const holder = input.closest('label') || input.parentElement;
    let note = holder.querySelector('.field-error');
    if (!message) {
        input.classList.remove('is-invalid');
        note?.remove();
        return;
    }
    if (!note) {
        note = document.createElement('span');
        note.className = 'field-error';
        holder.append(note);
    }
    note.textContent = message;
    input.classList.add('is-invalid');
}

// Проверяет одно поле по правилу и показывает результат. Возвращает true, если ошибки нет.
function validateField(form, name, rule) {
    const input = form.elements[name];
    if (!input) return true;
    const value = input.type === 'password' ? input.value : input.value.trim();
    const message = validators[rule](value, form);
    setFieldError(form, name, message);
    return !message;
}

// Проверяет всю форму. rules — объект вида { имяПоля: 'имяПравила' }.
function validateForm(form, rules) {
    let firstInvalid = null;
    for (const [name, rule] of Object.entries(rules)) {
        if (!validateField(form, name, rule) && !firstInvalid) firstInvalid = form.elements[name];
    }
    firstInvalid?.focus();
    return !firstInvalid;
}

// Включает проверку «на лету»: поле проверяется, когда пользователь из него уходит,
// а уже показанная ошибка исчезает, как только значение исправлено.
function attachLiveValidation(form, rules) {
    form.noValidate = true; // вместо стандартных подсказок браузера показываем свои сообщения
    for (const [name, rule] of Object.entries(rules)) {
        const input = form.elements[name];
        if (!input) continue;
        // Небольшая задержка нужна, чтобы появившийся текст ошибки не сдвинул форму
        // в момент щелчка по следующему полю или кнопке (иначе щелчок попадёт мимо)
        input.addEventListener('blur', () => setTimeout(() => validateField(form, name, rule), 200));
        input.addEventListener(input.type === 'checkbox' ? 'change' : 'input', () => {
            if (input.classList.contains('is-invalid')) validateField(form, name, rule);
            // При изменении пароля заново сверяем его с повтором
            if (name === 'password' && rules.confirm && form.elements.confirm.value) {
                validateField(form, 'confirm', 'confirm');
            }
        });
    }
}

// Показывает ошибки по полям, которые вернул сервер
function showServerErrors(form, fields) {
    for (const [name, message] of Object.entries(fields || {})) {
        setFieldError(form, name, message);
    }
}

// Общее сообщение формы (под полями): успех или ошибка
function setFormMessage(element, message, isError = false) {
    if (!element) return;
    element.textContent = message;
    element.classList.toggle('error', isError);
    element.classList.toggle('success', Boolean(message) && !isError);
}
