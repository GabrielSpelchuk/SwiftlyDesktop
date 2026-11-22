/**
 * Мобільна сторінка реєстрації покупця за посиланням магазину.
 *
 * Сторінка відкривається лише за адресою /s/<slug>/<token>/register:
 * storefront-сервер уже перевірив slug і секретний токен, тому акаунт
 * буде прив’язаний саме до цього магазину. Жодних зовнішніх ресурсів —
 * сторінка працює офлайн у локальній мережі.
 */
export function renderCustomerRegisterPage(storeName: string): string {
  return `<!doctype html>
<html lang="uk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0A0A0A">
<title>Реєстрація покупця · ${escapeHtml(storeName)}</title>
<style>
  :root{
    --bg:#0A0A0A; --surface:#141414; --surface-2:#1C1C1C; --border:#2A2A2A;
    --text:#F1EDE6; --muted:#8A8580; --accent:#F5A623; --accent-ink:#161006;
    --danger:#E0503A; --success:#4CAF7D;
  }
  *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
  html,body{margin:0;padding:0}
  body{
    background:var(--bg); color:var(--text);
    font-family:'Segoe UI',system-ui,-apple-system,Roboto,sans-serif;
    font-size:15px; line-height:1.45;
    min-height:100vh; padding:20px 16px 40px;
  }
  button,input{font:inherit}
  button{border:0;background:none;color:inherit;cursor:pointer}
  a{color:var(--accent);text-decoration:none}
  .wrap{max-width:430px;margin:0 auto}
  .brand{
    display:flex;align-items:center;gap:8px;margin:4px 0 22px;
    font-size:11px;letter-spacing:.16em;text-transform:uppercase;
    color:var(--accent);font-weight:700;
  }
  .brand .mark{font-size:15px;letter-spacing:0}
  .card{
    background:var(--surface);border:1px solid var(--border);
    border-radius:16px;padding:22px 18px;
  }
  .eyebrow{
    margin:0 0 6px;color:var(--muted);font-size:10.5px;font-weight:700;
    letter-spacing:.14em;text-transform:uppercase;
  }
  h1{font-size:23px;line-height:1.2;margin:0 0 8px;letter-spacing:-.02em}
  .lead{margin:0 0 20px;color:var(--muted);font-size:13px;line-height:1.55}
  .field{display:flex;flex-direction:column;gap:6px;margin-bottom:13px}
  .field label{font-size:12px;color:var(--muted);font-weight:600}
  .field input{
    width:100%;background:var(--surface-2);border:1px solid var(--border);
    border-radius:10px;padding:12px 13px;color:var(--text);font-size:15px;
    outline:none;
  }
  .field input:focus{border-color:var(--accent)}
  .field input::placeholder{color:#5f5a55}
  .optional{font-weight:400;color:#6b6660}
  .submit{
    width:100%;margin-top:6px;padding:13px 16px;border-radius:10px;
    background:var(--accent);color:var(--accent-ink);font-weight:800;
    font-size:14px;letter-spacing:.01em;
  }
  .submit:disabled{opacity:.6;cursor:default}
  .error{
    margin:10px 0 0;padding:10px 12px;border-radius:9px;
    background:rgba(224,80,58,.12);border:1px solid rgba(224,80,58,.4);
    color:#f0a494;font-size:12.5px;
  }
  .note{
    margin:16px 2px 0;color:#6b6660;font-size:11.5px;line-height:1.55;
  }
  .back{
    display:inline-block;margin-top:18px;color:var(--muted);font-size:12.5px;
  }
  .success{text-align:center;padding:12px 2px 4px}
  .success .ico{
    width:54px;height:54px;margin:0 auto 14px;border-radius:50%;
    display:flex;align-items:center;justify-content:center;
    background:rgba(76,175,125,.14);border:1px solid rgba(76,175,125,.45);
    color:var(--success);font-size:25px;
  }
  .success h2{font-size:20px;margin:0 0 8px}
  .success p{margin:0 0 8px;color:var(--muted);font-size:13px;line-height:1.6}
  .success .store{color:var(--text);font-weight:700}
  .success .button{
    display:inline-block;margin-top:14px;padding:11px 18px;border-radius:9px;
    background:var(--surface-2);border:1px solid var(--border);
    color:var(--text);font-size:13px;font-weight:600;
  }
</style>
</head>
<body>
<main class="wrap">
  <div class="brand"><span class="mark">▲</span> Swiftly · реєстрація покупця</div>

  <section class="card" id="formCard">
    <p class="eyebrow">Ваш магазин</p>
    <h1>${escapeHtml(storeName)}</h1>
    <p class="lead">
      Створіть акаунт покупця. Він автоматично прив’яжеться до цього
      магазину — інший магазин обрати неможливо.
    </p>

    <form id="registerForm" novalidate>
      <div class="field">
        <label for="name">Ім’я та прізвище</label>
        <input id="name" name="name" autocomplete="name" maxlength="100"
          placeholder="Олена Ковальчук" required>
      </div>

      <div class="field">
        <label for="email">Email</label>
        <input id="email" name="email" type="email" inputmode="email"
          autocomplete="email" maxlength="120" placeholder="you@example.com" required>
      </div>

      <div class="field">
        <label for="phone">Телефон <span class="optional">(необов’язково)</span></label>
        <input id="phone" name="phone" type="tel" inputmode="tel"
          autocomplete="tel" maxlength="30" placeholder="+380…">
      </div>

      <div class="field">
        <label for="password">Пароль</label>
        <input id="password" name="password" type="password"
          autocomplete="new-password" minlength="6" maxlength="100"
          placeholder="Щонайменше 6 символів" required>
      </div>

      <div class="field">
        <label for="confirm">Повторіть пароль</label>
        <input id="confirm" name="confirm" type="password"
          autocomplete="new-password" minlength="6" maxlength="100"
          placeholder="Ще раз" required>
      </div>

      <button class="submit" type="submit" id="submit">Створити акаунт</button>
      <div class="error" id="error" hidden></div>
    </form>

    <p class="note">
      Акаунт потрібен для історії замовлень у застосунку Swiftly.
      Замовляти на вітрині можна й без реєстрації.
    </p>
    <a class="back" id="backLink" href="#">← Повернутися до вітрини</a>
  </section>

  <section class="card success" id="successCard" hidden>
    <div class="ico">✓</div>
    <h2>Акаунт створено</h2>
    <p>
      Ваш профіль прив’язано до магазину
      <span class="store">${escapeHtml(storeName)}</span>.
    </p>
    <p id="successHint">
      Тепер увійдіть у застосунку Swiftly з цим email і паролем.
    </p>
    <a class="button" id="successLink" href="#">Повернутися до вітрини</a>
  </section>
</main>

<script>
(function () {
  var BASE = location.pathname.replace(/\\/register\\/?$/, '');
  var form = document.getElementById('registerForm');
  var formCard = document.getElementById('formCard');
  var successCard = document.getElementById('successCard');
  var errorBox = document.getElementById('error');
  var submit = document.getElementById('submit');
  var successHint = document.getElementById('successHint');

  document.getElementById('backLink').href = BASE;
  document.getElementById('successLink').href = BASE;

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function clearError() {
    errorBox.textContent = '';
    errorBox.hidden = true;
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    clearError();

    var name = String(document.getElementById('name').value || '').trim();
    var email = String(document.getElementById('email').value || '').trim();
    var phone = String(document.getElementById('phone').value || '').trim();
    var password = String(document.getElementById('password').value || '');
    var confirm = String(document.getElementById('confirm').value || '');

    if (name.length < 3) {
      showError('Вкажіть ім’я та прізвище (щонайменше 3 символи)');
      return;
    }

    if (!/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(email)) {
      showError('Вкажіть коректний email');
      return;
    }

    if (password.length < 6) {
      showError('Пароль має містити щонайменше 6 символів');
      return;
    }

    if (password !== confirm) {
      showError('Паролі не збігаються');
      return;
    }

    submit.disabled = true;
    submit.textContent = 'Створюємо акаунт…';

    fetch(BASE + '/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: name,
        email: email,
        phone: phone || undefined,
        password: password
      })
    })
      .then(function (response) {
        return response.json()
          .catch(function () { return {}; })
          .then(function (data) {
            return { ok: response.ok, data: data };
          });
      })
      .then(function (result) {
        if (!result.ok) {
          var message = result.data && result.data.message;
          showError(Array.isArray(message) ? message[0] : (message || 'Не вдалося створити акаунт'));
          submit.disabled = false;
          submit.textContent = 'Створити акаунт';
          return;
        }

        if (result.data && result.data.activationRequired) {
          successHint.textContent =
            'Перевірте пошту та активуйте акаунт за посиланням із листа.';
        }

        formCard.hidden = true;
        successCard.hidden = false;
        window.scrollTo(0, 0);
      })
      .catch(function () {
        showError('Немає зв’язку з магазином. Перевірте Wi-Fi і спробуйте ще раз.');
        submit.disabled = false;
        submit.textContent = 'Створити акаунт';
      });
  });
})();
</script>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
