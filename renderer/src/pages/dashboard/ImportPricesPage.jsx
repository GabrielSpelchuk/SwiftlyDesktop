import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { priceImportApi, productApi } from '../../api/services';
import { Button } from '../../components/common/Button';
import { Spinner } from '../../components/common/Spinner';
import { toast } from 'react-toastify';
import './ImportPricesPage.css';

const money = (value) =>
  new Intl.NumberFormat('uk-UA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

const STATUS = {
  ready: { label: 'Готово', className: 'import-status--ready' },
  not_found: { label: 'Не знайдено', className: 'import-status--missing' },
  error: { label: 'Помилка', className: 'import-status--error' },
};

export function ImportPricesPage() {
  const fileRef = useRef(null);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    productApi
      .getMine()
      .then(({ data }) => setProducts(data || []))
      .catch(() => toast.error('Не вдалось завантажити товари'))
      .finally(() => setLoading(false));
  }, []);

  const runPreview = async (text) => {
    const source = String(text ?? csv).trim();

    if (!source) {
      toast.warn('Спочатку оберіть CSV-файл або вставте текст');
      return null;
    }

    setPreviewing(true);

    try {
      const { data } = await priceImportApi.preview(source);
      setPreview(data);
      return data;
    } catch (error) {
      const message = error.response?.data?.message;
      toast.error(Array.isArray(message) ? message[0] : message || 'Не вдалось перевірити файл');
      return null;
    } finally {
      setPreviewing(false);
    }
  };

  const handleFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';

    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      toast.error('Файл завеликий. Максимум — 2 МБ.');
      return;
    }

    const reader = new FileReader();

    reader.onload = () => {
      const text = String(reader.result ?? '');
      setCsv(text);
      setFileName(file.name);
      setPreview(null);
      runPreview(text);
    };

    reader.onerror = () => toast.error('Не вдалось прочитати файл');
    reader.readAsText(file, 'utf-8');
  };

  const handleApply = async () => {
    if (!preview || preview.summary.ready === 0) return;

    const confirmed = window.confirm(
      `Оновити ціни для ${preview.summary.ready} товарів? Роздрібні ціни магазинів перерахуються автоматично.`,
    );

    if (!confirmed) return;

    setApplying(true);

    try {
      const { data } = await priceImportApi.apply(csv);
      toast.success(`Оновлено товарів: ${data.updated}`);
      await Promise.all([
        runPreview(csv),
        productApi.getMine().then(({ data: list }) => setProducts(list || [])),
      ]);
    } catch (error) {
      const message = error.response?.data?.message;
      toast.error(Array.isArray(message) ? message[0] : message || 'Не вдалось застосувати імпорт');
    } finally {
      setApplying(false);
    }
  };

  const downloadTemplate = () => {
    const rows = products
      .filter((product) => product.sku)
      .map((product) => `${product.sku};${product.wholesalePrice};${product.stock}`);
    const content = ['sku;price;stock', ...rows].join('\r\n');

    // BOM потрібен, щоб Excel правильно відкрив кирилицю.
    const blob = new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = 'swiftly-price-template.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const clearFile = () => {
    setCsv('');
    setFileName('');
    setPreview(null);
  };

  if (loading) return <Spinner />;

  return (
    <div className="import-page container">
      <div className="import-page__header">
        <div>
          <div className="dashboard__tag">ПОСТАЧАЛЬНИК</div>
          <h1 className="dashboard__title">Імпорт цін</h1>
          <p className="import-page__hint">
            Оновіть гуртові ціни та залишки з CSV-прайсу. Товари зіставляються
            за артикулом (SKU), роздрібні ціни магазинів перераховуються
            автоматично.
          </p>
        </div>
        <Link to="/dashboard/supplier">
          <Button variant="secondary">← До панелі</Button>
        </Link>
      </div>

      <div className="import-grid">
        <section className="import-card">
          <div className="import-card__title">1. Файл прайсу</div>

          <div className="import-drop">
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleFile}
              hidden
            />
            <div className="import-drop__icon">📄</div>
            <div>
              <strong>{fileName || 'Оберіть CSV-файл'}</strong>
              <p>
                Роздільник <code>;</code> або <code>,</code>, десяткова кома
                підтримується. Кодування — UTF-8.
              </p>
            </div>
            <Button variant="secondary" onClick={() => fileRef.current?.click()}>
              Обрати файл
            </Button>
          </div>

          <div className="import-paste">
            <label htmlFor="csv-text">Або вставте текст CSV</label>
            <textarea
              id="csv-text"
              rows={7}
              value={csv}
              placeholder={'sku;price;stock\nWH-1001;47,50;25\nWH-1002;92;12'}
              onChange={(event) => {
                setCsv(event.target.value);
                setFileName('');
                setPreview(null);
              }}
            />
            <div className="import-paste__actions">
              <Button variant="ghost" size="sm" onClick={downloadTemplate}>
                Завантажити шаблон
              </Button>
              {(csv || preview) && (
                <Button variant="ghost" size="sm" onClick={clearFile}>
                  Очистити
                </Button>
              )}
            </div>
          </div>

          <Button onClick={() => runPreview(csv)} loading={previewing}>
            Перевірити файл
          </Button>

          <div className="import-format">
            <div className="import-format__title">Підтримувані заголовки</div>
            <ul>
              <li><code>sku</code> / <code>артикул</code> / <code>код</code> — обов’язково</li>
              <li><code>price</code> / <code>ціна</code> / <code>гуртова ціна</code> — обов’язково</li>
              <li><code>stock</code> / <code>кількість</code> / <code>залишок</code> — необов’язково</li>
            </ul>
            <p>
              Якщо залишок не вказано, він не змінюється. Ціна має бути
              додатною. Дублікати SKU у файлі позначаються як помилка.
            </p>
          </div>
        </section>

        <section className="import-card import-card--result">
          <div className="import-card__title">2. Перевірка та оновлення</div>

          {!preview ? (
            <div className="import-empty">
              <div className="import-empty__icon">📊</div>
              <strong>Ще немає перевіреного файлу</strong>
              <p>Оберіть CSV або вставте текст і натисніть «Перевірити файл».</p>
            </div>
          ) : (
            <>
              <div className="import-summary">
                <div className="import-summary__item">
                  <span>Усього рядків</span>
                  <strong>{preview.summary.total}</strong>
                </div>
                <div className="import-summary__item import-summary__item--ok">
                  <span>Буде оновлено</span>
                  <strong>{preview.summary.ready}</strong>
                </div>
                <div className="import-summary__item import-summary__item--warn">
                  <span>Не знайдено</span>
                  <strong>{preview.summary.notFound}</strong>
                </div>
                <div className="import-summary__item import-summary__item--bad">
                  <span>Помилки</span>
                  <strong>{preview.summary.errors}</strong>
                </div>
              </div>

              <div className="import-table-wrap">
                <div className="import-table">
                  <div className="import-table__head">
                    <span>Рядок</span>
                    <span>SKU</span>
                    <span>Товар</span>
                    <span className="import-table__num">Було</span>
                    <span className="import-table__num">Стане</span>
                    <span className="import-table__num">Залишок</span>
                    <span>Статус</span>
                  </div>
                  {preview.rows.map((row) => {
                    const status = STATUS[row.status] || STATUS.error;

                    return (
                      <div className="import-table__row" key={`${row.line}-${row.sku}`}>
                        <span className="import-table__muted">{row.line}</span>
                        <span className="import-table__sku">{row.sku || '—'}</span>
                        <span className="import-table__name" title={row.name || row.message || ''}>
                          {row.name || row.message || '—'}
                        </span>
                        <span className="import-table__num import-table__muted">
                          {row.currentPrice === null ? '—' : money(row.currentPrice)}
                        </span>
                        <span className="import-table__num">
                          {row.price === null ? '—' : money(row.price)}
                        </span>
                        <span className="import-table__num import-table__muted">
                          {row.stock === null ? '—' : row.stock}
                        </span>
                        <span className={`import-status ${status.className}`}>
                          {status.label}
                          {row.status !== 'ready' && row.message && (
                            <em title={row.message}>{row.message}</em>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="import-apply">
                <div>
                  <strong>Оновлення незворотне</strong>
                  <p>Старі гуртові ціни буде замінено новими з файлу.</p>
                </div>
                <Button
                  onClick={handleApply}
                  loading={applying}
                  disabled={preview.summary.ready === 0}
                >
                  Оновити {preview.summary.ready} товарів
                </Button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
