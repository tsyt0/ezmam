'use strict';

// Страница оплаты занятия (pay.html?lesson=5).
// Оплата учебная: карта проверяется только в браузере. На сервер уходят лишь последние
// 4 цифры номера — по ним платёж показывается в записях и оформляется возврат при отмене.

const payForm = document.querySelector('#pay-form');
const payMessage = document.querySelector('#pay-message');
const lessonId = Number(new URLSearchParams(location.search).get('lesson'));
let payLesson = null;

function showPayError(message) {
    document.querySelector('#pay-layout').hidden = true;
    const box = document.querySelector('#pay-error');
    box.textContent = message;
    box.hidden = false;
}

async function loadLesson() {
    if (!lessonId) {
        showPayError('Занятие не выбрано. Вернитесь к списку кружков.');
        return;
    }
    try {
        payLesson = (await api('enrollments.php?action=lesson&id=' + lessonId)).lesson;
    } catch (error) {
        showPayError(error.message);
        return;
    }
    if (payLesson.free === 0) {
        showPayError('На это занятие не осталось свободных мест.');
        return;
    }

    const rows = [
        ['Кружок', payLesson.club],
        ['Дата', formatDateWithDay(payLesson.date)],
        ['Время', `${payLesson.start}–${payLesson.end}`],
        ['Аудитория', payLesson.room],
        ['Преподаватель', payLesson.teacher]
    ];
    document.querySelector('#pay-summary').innerHTML =
        rows.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('');
    document.querySelector('#pay-total').textContent = formatPrice(payLesson.price);
    document.querySelector('#pay-submit').textContent = `Оплатить ${formatPrice(payLesson.price)}`;
    document.querySelector('#pay-layout').hidden = false;
}

// ---------- Маски ввода ----------

// Номер карты: только цифры, группами по четыре — '2200 1234 5678 9010'
payForm.elements.number.addEventListener('input', event => {
    const digits = event.target.value.replace(/\D/g, '').slice(0, 16);
    event.target.value = digits.replace(/(\d{4})(?=\d)/g, '$1 ');
    document.querySelector('#preview-number').textContent =
        digits.padEnd(16, '•').replace(/(.{4})(?=.)/g, '$1 ');
});

// Срок действия: 'ММ/ГГ', косая черта ставится сама
payForm.elements.expiry.addEventListener('input', event => {
    const digits = event.target.value.replace(/\D/g, '').slice(0, 4);
    const deleting = event.inputType && event.inputType.startsWith('delete');
    event.target.value = digits.length > 2 || (digits.length === 2 && !deleting)
        ? digits.slice(0, 2) + '/' + digits.slice(2)
        : digits;
    document.querySelector('#preview-expiry').textContent = event.target.value || 'ММ/ГГ';
});

payForm.elements.cvc.addEventListener('input', event => {
    event.target.value = event.target.value.replace(/\D/g, '').slice(0, 3);
});

// Владелец: латинские буквы, как на карте
payForm.elements.holder.addEventListener('input', event => {
    event.target.value = event.target.value.toUpperCase().replace(/[^A-Z \-]/g, '');
    document.querySelector('#preview-holder').textContent = event.target.value || 'ИМЯ ФАМИЛИЯ';
});

// ---------- Проверки ----------

// Алгоритм Луна — контрольная сумма, по которой проверяют номера банковских карт:
// каждая вторая цифра справа удваивается (если получилось больше 9, вычитается 9),
// сумма всех цифр должна делиться на 10.
function luhnValid(digits) {
    let sum = 0;
    for (let i = 0; i < digits.length; i++) {
        let digit = Number(digits[digits.length - 1 - i]);
        if (i % 2 === 1) {
            digit *= 2;
            if (digit > 9) digit -= 9;
        }
        sum += digit;
    }
    return sum % 10 === 0;
}

const payChecks = {
    number(value) {
        const digits = value.replace(/\D/g, '');
        if (digits.length !== 16) return 'Введите 16 цифр номера карты.';
        return luhnValid(digits) ? '' : 'Номер карты введён с ошибкой.';
    },
    holder: value => (/^[A-Z]{2,}([ \-][A-Z]{2,})+$/.test(value.trim()) ? '' : 'Имя и фамилия латинскими буквами, как на карте.'),
    expiry(value) {
        const match = value.match(/^(\d{2})\/(\d{2})$/);
        if (!match || Number(match[1]) < 1 || Number(match[1]) > 12) return 'Укажите срок в формате ММ/ГГ.';
        // Карта действует до конца указанного месяца
        const end = new Date(2000 + Number(match[2]), Number(match[1]), 1);
        return end > new Date() ? '' : 'Срок действия карты истёк.';
    },
    cvc: value => (/^\d{3}$/.test(value) ? '' : 'Три цифры с оборота карты.')
};

function checkPayField(name) {
    const message = payChecks[name](payForm.elements[name].value);
    setFieldError(payForm, name, message);
    return !message;
}

for (const name of Object.keys(payChecks)) {
    payForm.elements[name].addEventListener('blur', () => setTimeout(() => {
        if (payForm.elements[name].value) checkPayField(name);
    }, 200));
}

// ---------- Оплата ----------
payForm.addEventListener('submit', async event => {
    event.preventDefault();
    setFormMessage(payMessage, '');
    const valid = Object.keys(payChecks).map(checkPayField).every(Boolean);
    if (!valid) {
        payForm.querySelector('.is-invalid')?.focus();
        return;
    }

    const button = document.querySelector('#pay-submit');
    button.disabled = true;
    button.textContent = 'Проводим оплату…';
    // Имитация обращения к банку
    await new Promise(resolve => setTimeout(resolve, 1200));

    try {
        // Полный номер, срок и CVC не передаются — только последние 4 цифры карты
        const cardLast4 = payForm.elements.number.value.replace(/\D/g, '').slice(-4);
        await api('enrollments.php?action=create', { lessonId, cardLast4 });
    } catch (error) {
        setFormMessage(payMessage, error.message + ' Деньги не списаны.', true);
        button.disabled = false;
        button.textContent = `Оплатить ${formatPrice(payLesson.price)}`;
        return;
    }

    payForm.reset();
    document.querySelector('#pay-layout').hidden = true;
    document.querySelector('#pay-back').hidden = true;
    document.querySelector('#pay-done-text').textContent =
        `Оплачено ${formatPrice(payLesson.price)}. Вы записаны на «${payLesson.club}» ${formatDateWithDay(payLesson.date)} в ${payLesson.start}. Заявка ожидает подтверждения администратора. Если запись будет отменена, деньги автоматически вернутся на карту.`;
    document.querySelector('#pay-done').hidden = false;
});

authReady.then(loadLesson);
