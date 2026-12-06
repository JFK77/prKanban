// Initialize login modal functions early
window.showLoginModal = null;
window.hideLoginModal = null;

document.addEventListener('DOMContentLoaded', function() {
    const loginModal = document.getElementById('login-modal');
    const loginEmailInput = document.getElementById('login-email');
    const loginPasswordInput = document.getElementById('login-password');
    const loginSubmitBtn = document.getElementById('login-submit-btn');
    const loginCancelBtn = document.getElementById('login-cancel-btn');
    const loginErrorMessage = document.getElementById('login-error-message');
    const loginErrorText = document.getElementById('login-error-text');
    const loginLoading = document.getElementById('login-loading');
    const loginEmailError = document.getElementById('login-email-error');
    const loginPasswordError = document.getElementById('login-password-error');

    // Show login modal
    window.showLoginModal = function() {
        loginEmailInput.value = '';
        loginPasswordInput.value = '';
        loginErrorMessage.classList.add('hidden');
        loginEmailError.classList.add('hidden');
        loginPasswordError.classList.add('hidden');
        loginLoading.classList.add('hidden');
        loginSubmitBtn.disabled = false;
        loginSubmitBtn.classList.remove('opacity-50');
        loginSubmitBtn.classList.remove('cursor-not-allowed');
        loginModal.classList.remove('hidden');
        loginEmailInput.focus();
    };

    // Hide login modal
    window.hideLoginModal = function() {
        loginModal.classList.add('hidden');
    };

    // Validate email format
    function validateEmail(email) {
        const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        return re.test(email);
    }

    // Handle login submission
    async function handleLoginSubmit() {
        // Clear previous errors
        loginErrorMessage.classList.add('hidden');
        loginEmailError.classList.add('hidden');
        loginPasswordError.classList.add('hidden');

        // Get values
        const email = loginEmailInput.value.trim();
        const password = loginPasswordInput.value;

        // Validate inputs
        let hasError = false;

        if (!email) {
            loginEmailError.textContent = window.i18n.text('auth.emailRequired', 'Email-Adresse ist erforderlich');
            loginEmailError.classList.remove('hidden');
            hasError = true;
        } else if (!validateEmail(email)) {
            loginEmailError.textContent = window.i18n.text('auth.emailInvalid', 'Ungültige Email-Adresse');
            loginEmailError.classList.remove('hidden');
            hasError = true;
        }

        if (!password) {
            loginPasswordError.textContent = window.i18n.text('auth.passwordRequired', 'Passwort ist erforderlich');
            loginPasswordError.classList.remove('hidden');
            hasError = true;
        } else if (password.length < 6) {
            loginPasswordError.textContent = window.i18n.text('auth.passwordLength', 'Passwort muss mindestens 6 Zeichen lang sein');
            loginPasswordError.classList.remove('hidden');
            hasError = true;
        }

        if (hasError) return;

        // Show loading state
        loginLoading.classList.remove('hidden');
        loginSubmitBtn.disabled = true;
        loginSubmitBtn.classList.add('opacity-50');
        loginSubmitBtn.classList.add('cursor-not-allowed');

        try {
            const user = await window.AuthAPI.login(email, password);
            window.setAuthenticatedUser(user);
            window.i18n.setUser(user);
            window.updateConnectionUI();
            await window.loadTasksFromCloud();
            await window.deepLinks.restore();
            window.showToast(window.i18n.text('auth.loginSuccess', 'Erfolgreich angemeldet!'), 'success');
            hideLoginModal();
        } catch (error) {
            console.error('Login failed:', error);
            if (error.code === 'ACCOUNT_LOCKED')
                loginErrorText.textContent = window.i18n.text('auth.accountLocked', 'Das Konto ist vorübergehend gesperrt.');
            else if (error.code === 'ACCOUNT_INACTIVE')
                loginErrorText.textContent = window.i18n.text('auth.accountInactive', 'Das Konto ist deaktiviert.');
            else if (error.code === 'INVALID_CREDENTIALS')
                loginErrorText.textContent = window.i18n.text('auth.loginFailed', 'Anmeldung fehlgeschlagen. Bitte überprüfen Sie Ihre Anmeldedaten.');
            else
                loginErrorText.textContent = error.message || window.i18n.text('auth.loginFailed', 'Anmeldung fehlgeschlagen. Bitte überprüfen Sie Ihre Anmeldedaten.');
            loginErrorMessage.classList.remove('hidden');
            loginLoading.classList.add('hidden');
            loginSubmitBtn.disabled = false;
            loginSubmitBtn.classList.remove('opacity-50');
            loginSubmitBtn.classList.remove('cursor-not-allowed');
        }
    }

    // Event listeners
    loginSubmitBtn.addEventListener('click', handleLoginSubmit);
    loginCancelBtn.addEventListener('click', hideLoginModal);

    // Enter key to submit
    loginEmailInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') loginPasswordInput.focus();
    });
    loginPasswordInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') handleLoginSubmit();
    });
});
