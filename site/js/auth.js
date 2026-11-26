'use strict';

// Авторизация на стороне страницы: кто вошёл, защита страниц по ролям,
// формы входа и регистрации (отдельные страницы и окна в шапке), выход.
// Данные о пользователе хранятся на сервере в сессии; страница узнаёт их запросом auth.php?action=me.

const LOGIN_RULES = { email: 'email', password: 'loginPassword' };
const REGISTER_RULES = {
    firstName: 'firstName',
    lastName: 'lastName',
    email: 'email',
    phone: 'phone',
    birthday: 'birthday',
    password: 'password',
    confirm: 'confirm',
    consent: 'consent'
};

// Текущий пользователь (null — гость). Заполняется после ответа сервера.
let currentUser = null;

// Обещание, которое выполняется, когда стало известно, кто вошёл.
// Скрипты страниц ждут его: authReady.then(user => { ... })
const authReady = api('auth.php?action=me')
    .then(data => {
        currentUser = data.user;
        return currentUser;
    })
    .catch(error => {
        toast(error.message, true);
        return null;
    })
    .then(user => {
        if (!guardPage(user)) return new Promise(() => {}); // идёт переход на другую страницу
        updateHeader(user);
        document.documentElement.classList.add('auth-ready');
        return user;
    });

// ---------- Защита страниц ----------
// У страницы в теге <body> указано, кому она доступна:
//   data-access="guest"   — только тем, кто не вошёл (вход, регистрация);
//   data-access="visitor" — посетителю; "teacher" — преподавателю; "admin" — администратору;
//   data-access="user"    — любому вошедшему.
// Это удобство для пользователя; сами данные защищает сервер, проверяя роль в каждом запросе.
function guardPage(user) {
    const access = document.body.dataset.access;
    if (!access) return true;

    if (access === 'guest') {
        // Уже авторизованный пользователь не может открыть форму входа ещё раз
        if (user) {
            location.replace(user.cabinet);
            return false;
        }
        return true;
    }

    if (!user) {
        const page = location.pathname.split('/').pop() || 'index.html';
        location.replace('login.html?next=' + encodeURIComponent(page));
        return false;
    }

    const allowed = {
        user: true,
        visitor: user.role === 'Посетитель',
        teacher: user.role === 'Преподаватель',
        admin: user.role === 'Администратор'
    }[access];

    if (!allowed) {
        location.replace(user.cabinet); // чужой кабинет — отправляем в свой
        return false;
    }
    return true;
}

// ---------- Шапка сайта ----------
function updateHeader(user) {
    // Вошедшему пользователю вместо «Войти» показываем его имя — ссылку на личный кабинет.
    // Выход находится в самом кабинете.
    document.querySelectorAll('.header__login').forEach(link => {
        link.textContent = user ? user.firstName : 'Войти';
        link.href = user ? user.cabinet : '#login-modal';
        link.title = user ? `${user.role}: ${user.email}` : '';
        link.setAttribute('aria-label', user ? 'Личный кабинет' : 'Войти в аккаунт');
    });

    // Пункты «Мои записи» и «Личный кабинет» ведут в кабинет, соответствующий роли
    if (user && user.role !== 'Посетитель') {
        document.querySelectorAll('a[data-auth-required]').forEach(link => {
            link.setAttribute('href', user.cabinet);
        });
    }
}

// ---------- Переходы после входа ----------
function rememberReturnPage(page) {
    sessionStorage.setItem('authReturnTo', page);
}

function goAfterLogin(user) {
    const fromQuery = new URLSearchParams(location.search).get('next');
    const saved = sessionStorage.getItem('authReturnTo');
    sessionStorage.removeItem('authReturnTo');
    const next = saved || fromQuery;
    // Возврат на запрошенную страницу — только посетителю и только на страницу этого сайта;
    // сотрудники всегда попадают в свой кабинет
    const safe = next && /^[a-zA-Z0-9_-]+\.html(#[\w-]*)?$/.test(next);
    const target = user.role === 'Посетитель' && safe ? next : user.cabinet;
    if (target.split('#')[0] === (location.pathname.split('/').pop() || 'index.html')) {
        location.hash = target.split('#')[1] || '';
        location.reload();
    } else {
        location.href = target;
    }
}

async function logout() {
    try {
        await api('auth.php?action=logout', {});
    } catch (error) {
        toast(error.message, true);
        return;
    }
    sessionStorage.removeItem('authReturnTo');
    location.href = 'index.html';
}

// ---------- Окна входа и регистрации в шапке ----------
const loginModal = document.querySelector('#login-modal');
const registerModal = document.querySelector('#register-modal');

function openModal(modal) {
    if (!modal) return;
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('login-modal-open');
    modal.querySelector('input')?.focus();
}

function closeModal(modal) {
    if (!modal) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    if (!document.querySelector('.login-modal.is-open, .register-modal.is-open')) {
        document.body.classList.remove('login-modal-open');
    }
}

// Открывает окно входа; message — пояснение, зачем нужен вход
function openLoginModal(message = '') {
    if (currentUser) return; // повторная авторизация запрещена
    if (!loginModal) {
        location.href = 'login.html';
        return;
    }
    closeModal(registerModal);
    setFormMessage(loginModal.querySelector('.login-modal__message'), message);
    openModal(loginModal);
}

function openRegisterModal() {
    if (currentUser) return;
    if (!registerModal) {
        location.href = 'register.html';
        return;
    }
    closeModal(loginModal);
    openModal(registerModal);
}

document.addEventListener('click', event => {
    const loginLink = event.target.closest('[data-login-open]');
    if (loginLink) {
        if (currentUser) return; // у вошедшего это обычная ссылка на кабинет
        event.preventDefault();
        openLoginModal();
        return;
    }
    if (event.target.closest('[data-register-open]')) {
        event.preventDefault();
        openRegisterModal();
        return;
    }
    if (event.target.closest('[data-switch-to-login]')) {
        event.preventDefault();
        openLoginModal();
        return;
    }
    if (event.target.closest('[data-login-close]')) closeModal(loginModal);
    if (event.target.closest('[data-register-close]')) closeModal(registerModal);

    if (event.target.closest('#logout-link, #admin-logout, [data-logout]')) {
        event.preventDefault();
        logout();
        return;
    }

    // Ссылки на личные страницы: гостю вместо перехода показываем окно входа
    const protectedLink = event.target.closest('a[data-auth-required]');
    if (protectedLink && !currentUser) {
        event.preventDefault();
        rememberReturnPage(protectedLink.getAttribute('href'));
        openLoginModal('Войдите в аккаунт, чтобы открыть этот раздел.');
    }
});

document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
        closeModal(loginModal);
        closeModal(registerModal);
    }
});

// Кнопки «показать пароль»
document.querySelectorAll('.login-modal__eye, .register-modal__eye').forEach(button => {
    button.addEventListener('click', () => {
        const input = button.parentElement.querySelector('input');
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        button.setAttribute('aria-label', show ? 'Скрыть пароль' : 'Показать пароль');
        button.title = show ? 'Скрыть пароль' : 'Показать пароль';
    });
});

document.querySelectorAll('.login-modal__forgot, #forgot-link').forEach(link => {
    link.addEventListener('click', event => {
        event.preventDefault();
        const form = link.closest('form');
        setFormMessage(form.querySelector('.login-modal__message, .form-message'),
            'Для восстановления пароля обратитесь к администратору культурного центра.');
    });
});

document.querySelector('.register-modal__policy')?.addEventListener('click', event => {
    event.preventDefault();
    setFormMessage(registerModal.querySelector('.register-modal__message'),
        'Согласие необходимо для создания аккаунта и обработки данных, указанных в форме.');
});

// ---------- Отправка форм ----------
// Одна и та же логика обслуживает форму на отдельной странице и форму в окне шапки.

function setupLoginForm(form, messageElement) {
    if (!form) return;
    attachLiveValidation(form, LOGIN_RULES);

    form.addEventListener('submit', async event => {
        event.preventDefault();
        setFormMessage(messageElement, '');
        if (!validateForm(form, LOGIN_RULES)) return;

        const button = form.querySelector('[type="submit"]');
        button.disabled = true;
        try {
            const data = await api('auth.php?action=login', {
                email: form.elements.email.value.trim().toLowerCase(),
                password: form.elements.password.value,
                remember: form.elements.remember?.checked || false
            });
            setFormMessage(messageElement, 'Вход выполнен. Открываем личный кабинет…');
            goAfterLogin(data.user);
        } catch (error) {
            showServerErrors(form, error.fields);
            setFormMessage(messageElement, error.message, true);
            // Сервер ответил, что вход уже выполнен (например, в соседней вкладке)
            if (error.status === 409) setTimeout(() => location.reload(), 1500);
            button.disabled = false;
        }
    });
}

function setupRegisterForm(form, messageElement) {
    if (!form) return;
    attachLiveValidation(form, REGISTER_RULES);
    attachPhoneMask(form.elements.phone);
    if (form.elements.birthday) form.elements.birthday.max = todayIso();

    form.addEventListener('submit', async event => {
        event.preventDefault();
        setFormMessage(messageElement, '');
        if (!validateForm(form, REGISTER_RULES)) {
            setFormMessage(messageElement, 'Исправьте отмеченные поля.', true);
            return;
        }

        const button = form.querySelector('[type="submit"]');
        button.disabled = true;
        try {
            const data = await api('auth.php?action=register', {
                firstName: form.elements.firstName.value.trim(),
                lastName: form.elements.lastName.value.trim(),
                email: form.elements.email.value.trim().toLowerCase(),
                phone: form.elements.phone.value.trim(),
                birthday: form.elements.birthday.value,
                password: form.elements.password.value,
                confirm: form.elements.confirm.value,
                consent: form.elements.consent.checked
            });
            setFormMessage(messageElement, 'Регистрация прошла успешно. Открываем личный кабинет…');
            goAfterLogin(data.user);
        } catch (error) {
            showServerErrors(form, error.fields);
            setFormMessage(messageElement, error.message, true);
            button.disabled = false;
        }
    });
}

setupLoginForm(document.querySelector('#header-login-form'), loginModal?.querySelector('.login-modal__message'));
setupLoginForm(document.querySelector('#login-form'), document.querySelector('#login-message'));
setupRegisterForm(document.querySelector('#header-register-form'), registerModal?.querySelector('.register-modal__message'));
setupRegisterForm(document.querySelector('#register-form'), document.querySelector('#register-message'));
