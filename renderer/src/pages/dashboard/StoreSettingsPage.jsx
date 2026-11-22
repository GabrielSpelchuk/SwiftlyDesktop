import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { storeApi, storefrontApi } from '../../api/services';
import { Input } from '../../components/common/Input';
import { Button } from '../../components/common/Button';
import { Spinner } from '../../components/common/Spinner';
import { StatCard } from '../../components/dashboard/StatCard';
import { formatPrice } from '../../utils/format';
import { toast } from 'react-toastify';
import './StoreSettingsPage.css';

export function StoreSettingsPage() {
  const [store, setStore] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [storefront, setStorefront] = useState(null);
  const [storefrontBusy, setStorefrontBusy] = useState(false);
  const [form, setForm] = useState({
    name: '',
    description: '',
    markupPercent: '',
  });
  const [rules, setRules] = useState([]);

  const load = () =>
    storeApi
      .getMine()
      .then(({ data }) => {
        setStore(data);
        setForm({
          name: data.name || '',
          description: data.description || '',
          markupPercent: String(data.markupPercent ?? ''),
        });
        setRules(
          (data.markupRules || []).map((rule) => ({
            minPrice: String(rule.minPrice ?? ''),
            maxPrice:
              rule.maxPrice === null || rule.maxPrice === undefined
                ? ''
                : String(rule.maxPrice),
            markupPercent: String(rule.markupPercent ?? ''),
          })),
        );
      })
      .catch((error) => {
        toast.error(
          error.response?.data?.message || 'Не вдалось завантажити магазин',
        );
      })
      .finally(() => setLoading(false));

  useEffect(() => {
    load();

    storefrontApi
      .getStatus()
      .then(({ data }) => setStorefront(data))
      .catch(() => {});
  }, []);

  const handleSubmit = async (event) => {
    event.preventDefault();

    const markup = Number(form.markupPercent);

    if (!Number.isFinite(markup) || markup < 0) {
      toast.error('Націнка має бути додатним числом');
      return;
    }

    const parsedRules = [];

    for (let index = 0; index < rules.length; index += 1) {
      const row = rules[index];
      const minPrice = Number(row.minPrice);
      const markupPercent = Number(row.markupPercent);
      const hasMax = String(row.maxPrice).trim() !== '';
      const maxPrice = hasMax ? Number(row.maxPrice) : null;

      if (!Number.isFinite(minPrice) || minPrice < 0) {
        toast.error(`Правило ${index + 1}: вкажіть мінімальну ціну`);
        return;
      }

      if (!Number.isFinite(markupPercent) || markupPercent < 0) {
        toast.error(`Правило ${index + 1}: вкажіть націнку`);
        return;
      }

      if (markupPercent > 500) {
        toast.error(`Правило ${index + 1}: націнка не може перевищувати 500%`);
        return;
      }

      if (maxPrice !== null && (!Number.isFinite(maxPrice) || maxPrice <= minPrice)) {
        toast.error(
          `Правило ${index + 1}: максимальна ціна має бути більшою за мінімальну`,
        );
        return;
      }

      parsedRules.push({ minPrice, maxPrice, markupPercent });
    }

    setSaving(true);

    try {
      await storeApi.updateMine({
        name: form.name.trim(),
        description: form.description.trim(),
        markupPercent: markup,
        markupRules: parsedRules.length > 0 ? parsedRules : null,
      });

      toast.success('Налаштування магазину збережено');
      await load();
    } catch (error) {
      const message = error.response?.data?.message;
      toast.error(
        Array.isArray(message)
          ? message[0]
          : message || 'Помилка збереження',
      );
    } finally {
      setSaving(false);
    }
  };

  const addRule = () =>
    setRules((current) => [
      ...current,
      { minPrice: '', maxPrice: '', markupPercent: '' },
    ]);

  const updateRule = (index, field, value) =>
    setRules((current) =>
      current.map((row, rowIndex) =>
        rowIndex === index ? { ...row, [field]: value } : row,
      ),
    );

  const removeRule = (index) =>
    setRules((current) => current.filter((_, rowIndex) => rowIndex !== index));

  const toggleStorefront = async (start) => {
    setStorefrontBusy(true);

    try {
      const { data } = start
        ? await storefrontApi.start()
        : await storefrontApi.stop();

      setStorefront(data);
      toast.success(start ? 'Вітрину відкрито' : 'Вітрину закрито');
    } catch (error) {
      toast.error(
        error.response?.data?.message || 'Не вдалося змінити стан вітрини',
      );
    } finally {
      setStorefrontBusy(false);
    }
  };

  const copyStorefrontLink = async () => {
    if (!storefront?.primaryUrl) return;

    try {
      await navigator.clipboard.writeText(storefront.primaryUrl);
      toast.success('Посилання скопійовано');
    } catch {
      toast.error('Не вдалося скопіювати посилання');
    }
  };

  const copyRegistrationLink = async () => {
    if (!storefront?.registrationUrl) return;

    try {
      await navigator.clipboard.writeText(storefront.registrationUrl);
      toast.success('Посилання для реєстрації скопійовано');
    } catch {
      toast.error('Не вдалося скопіювати посилання');
    }
  };

  if (loading) return <Spinner />;

  if (!store) {
    return (
      <div className="store-page container">
        <h1 className="store-page__title">Магазин недоступний</h1>
        <p className="store-page__hint">
          Магазин створюється автоматично після схвалення заявки дропшипера.
        </p>
      </div>
    );
  }

  const markup = Number(form.markupPercent) || 0;
  const markupForPrice = (price) => {
    for (const rule of rules) {
      if (String(rule.minPrice).trim() === '') continue;

      const minPrice = Number(rule.minPrice);
      const hasMax = String(rule.maxPrice).trim() !== '';
      const maxPrice = hasMax ? Number(rule.maxPrice) : null;
      const ruleMarkup = Number(rule.markupPercent);

      if (
        Number.isFinite(minPrice) &&
        Number.isFinite(ruleMarkup) &&
        price >= minPrice &&
        (maxPrice === null || (Number.isFinite(maxPrice) && price <= maxPrice))
      ) {
        return ruleMarkup;
      }
    }

    return markup;
  };

  const exampleMarkup = markupForPrice(100);
  const exampleRetail = (100 * (1 + exampleMarkup / 100)).toFixed(2);

  return (
    <div className="store-page container">
      <div className="store-page__header">
        <div>
          <div className="dashboard__tag">МІЙ МАГАЗИН</div>
          <h1 className="dashboard__title">{store.name}</h1>
          <p className="store-page__hint">
            Це ваша вітрина. Покупці бачать лише її — постачальник для них
            анонімний.
          </p>
        </div>
        <Link to="/dashboard/dropshipper">
          <Button variant="secondary">← До панелі</Button>
        </Link>
      </div>

      <div className="dashboard__stats">
        <StatCard
          label="Замовлень магазину"
          value={store.stats?.ordersCount || 0}
          icon="📦"
        />
        <StatCard
          label="Прибуток магазину"
          value={formatPrice(store.stats?.profit || 0)}
          accent
          icon="💰"
        />
        <StatCard
          label="Товарів у каталозі"
          value={store.stats?.catalogSize || 0}
          icon="🏷"
        />
        <StatCard
          label="Базова націнка"
          value={`${store.markupPercent}%`}
          icon="％"
        />
      </div>

      <div className="store-page__grid">
        <form className="store-card" onSubmit={handleSubmit}>
          <div className="store-card__title">Налаштування вітрини</div>

          <Input
            label="Назва магазину"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            required
          />

          <div className="store-field">
            <label className="field__label">Опис</label>
            <textarea
              className="store-field__textarea"
              rows={3}
              value={form.description}
              placeholder="Коротко про ваш магазин"
              onChange={(e) =>
                setForm((f) => ({ ...f, description: e.target.value }))
              }
            />
          </div>

          <Input
            label="Націнка до гуртової ціни (%)"
            type="number"
            min="0"
            max="500"
            step="0.5"
            value={form.markupPercent}
            onChange={(e) =>
              setForm((f) => ({ ...f, markupPercent: e.target.value }))
            }
            required
          />

          <div className="store-preview">
            <span>Приклад:</span> товар із гуртовою ціною{' '}
            <strong>{formatPrice(100)}</strong> продаватиметься за{' '}
            <strong className="store-preview__price">
              {formatPrice(Number(exampleRetail))}
            </strong>
            <span className="store-preview__markup">
              {' '}
              (націнка {exampleMarkup}%)
            </span>
            . Різниця — ваш прибуток.
          </div>

          <div className="store-rules-editor">
            <div className="store-rules-editor__head">
              <div>
                <div className="store-card__title">Правила націнки</div>
                <p className="store-page__hint" style={{ marginTop: 4 }}>
                  Необов’язково. Націнка залежить від гуртової ціни товару:
                  дешевші товари можна продавати з більшою націнкою. Якщо
                  жодне правило не підходить — діє базова націнка.
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={addRule}>
                + Правило
              </Button>
            </div>

            {rules.length === 0 ? (
              <div className="store-rules-editor__empty">
                Правил немає — для всіх товарів діє базова націнка.
              </div>
            ) : (
              <div className="store-rules-editor__list">
                {rules.map((rule, index) => (
                  <div className="rule-row" key={index}>
                    <label className="rule-row__field">
                      <span>Гуртова від, ₴</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={rule.minPrice}
                        onChange={(e) =>
                          updateRule(index, 'minPrice', e.target.value)
                        }
                      />
                    </label>
                    <label className="rule-row__field">
                      <span>до, ₴ (необов’язково)</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={rule.maxPrice}
                        placeholder="без межі"
                        onChange={(e) =>
                          updateRule(index, 'maxPrice', e.target.value)
                        }
                      />
                    </label>
                    <label className="rule-row__field rule-row__field--markup">
                      <span>Націнка, %</span>
                      <input
                        type="number"
                        min="0"
                        max="500"
                        step="0.5"
                        value={rule.markupPercent}
                        onChange={(e) =>
                          updateRule(index, 'markupPercent', e.target.value)
                        }
                      />
                    </label>
                    <button
                      type="button"
                      className="rule-row__remove"
                      onClick={() => removeRule(index)}
                      aria-label="Видалити правило"
                      title="Видалити правило"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <Button type="submit" loading={saving}>
            Зберегти
          </Button>
        </form>

        <div className="store-card store-card--muted">
          <div className="store-card__title">Реєстрація покупців</div>

          {storefront?.registrationUrl ? (
            <>
              <p className="store-page__hint">
                Надішліть покупцю це посилання. Створений акаунт автоматично
                прив’яжеться саме до вашого магазину — інший магазин обрати
                неможливо.
              </p>
              <code className="store-code store-code--link">
                {storefront.registrationUrl}
              </code>
              <Button variant="secondary" onClick={copyRegistrationLink}>
                Копіювати посилання реєстрації
              </Button>
            </>
          ) : (
            <>
              <p className="store-page__hint">
                Посилання для реєстрації покупців з’являється після відкриття
                вітрини. Покупці реєструються лише за ним — випадково
                приєднатися до першого магазину в базі неможливо.
              </p>
              <Button
                variant="secondary"
                loading={storefrontBusy}
                onClick={() => toggleStorefront(true)}
              >
                Відкрити вітрину
              </Button>
            </>
          )}

          <div className="store-card__divider" />

          <div className="store-card__title">Як це працює</div>
          <ul className="store-rules">
            <li>Ви задаєте націнку — роздрібну ціну бачить покупець.</li>
            <li>Постачальник бачить лише гуртову ціну і свої замовлення.</li>
            <li>Прибуток із кожного продажу зараховується вам.</li>
            <li>Постачальник не має публічної вітрини — обійти вас неможливо.</li>
          </ul>
        </div>
      </div>

      <div className="storefront-card">
        <div className="storefront-head">
          <div>
            <div className="store-card__title">Вітрина по Wi-Fi</div>
            <p className="store-page__hint" style={{ marginTop: 6 }}>
              Відкрийте магазин для телефонів у вашій мережі. Покупець сканує
              QR, обирає товари й оформлює замовлення — воно одразу з’явиться
              в цьому застосунку. Хостинг не потрібен.
            </p>
          </div>
          <span
            className={`storefront-badge ${storefront?.active ? 'storefront-badge--on' : ''}`}
          >
            {storefront?.active ? 'Відкрита' : 'Закрита'}
          </span>
        </div>

        {storefront?.active ? (
          <div className="storefront-body">
            <div className="storefront-qr">
              {storefront.qrDataUrl && (
                <img
                  src={storefront.qrDataUrl}
                  alt="QR-код для входу у вітрину"
                  width="200"
                  height="200"
                />
              )}
            </div>

            <div className="storefront-info">
              <p className="store-page__hint" style={{ marginTop: 0 }}>
                Відскануйте QR камерою телефона або відкрийте посилання. Телефон
                має бути в тій самій Wi-Fi мережі, що й комп’ютер.
              </p>

              <code className="storefront-url">{storefront.primaryUrl}</code>

              {storefront.urls?.length > 1 && (
                <details className="storefront-more">
                  <summary>Інші адреси в мережі</summary>
                  <ul>
                    {storefront.urls.map((entry) => (
                      <li key={entry.address}>
                        <span>{entry.label}</span>
                        <code>{entry.url}</code>
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              <div className="storefront-actions">
                <Button variant="secondary" onClick={copyStorefrontLink}>
                  Копіювати посилання
                </Button>
                <Button
                  variant="danger"
                  loading={storefrontBusy}
                  onClick={() => toggleStorefront(false)}
                >
                  Закрити вітрину
                </Button>
              </div>

              {storefront.warning && (
                <div className="storefront-warning">{storefront.warning}</div>
              )}

              <p className="storefront-note">
                Якщо Windows запитає дозвіл для застосунку в мережі — дозвольте
                доступ для приватних мереж. Вітрина працює, лише поки
                застосунок відкритий.
              </p>
            </div>
          </div>
        ) : (
          <div className="storefront-off">
            <div className="storefront-off__icon">📶</div>
            <div>
              <strong>Вітрина зараз закрита</strong>
              <p className="store-page__hint" style={{ marginTop: 4 }}>
                Відкрийте її, щоб приймати замовлення з телефонів у локальній
                мережі.
              </p>
            </div>
            <Button loading={storefrontBusy} onClick={() => toggleStorefront(true)}>
              Відкрити вітрину
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
