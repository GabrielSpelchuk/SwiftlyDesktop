import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { storeApi, storeProductsApi } from '../../api/services';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { Spinner } from '../../components/common/Spinner';
import { toast } from 'react-toastify';
import { formatPrice } from '../../utils/format';
import './Dashboard.css';

/**
 * Товари магазину дропшипера.
 *
 * API повертає два різні формати:
 *   - /store-products/assigned/:storeId — StoreProduct (зв'язок + вкладений product);
 *   - /store-products/available/:storeId — Product (сам товар постачальника).
 * Тому призначені товари нормалізуємо до плаского вигляду, щоб рендер
 * нижче працював з однаковими полями.
 */
function normalizeAssigned(rows) {
  return (rows || [])
    .map((link) => {
      const product = link.product || {};

      return {
        id: link.productId || product.id,
        storeProductId: link.id,
        name: product.name || '',
        sku: product.sku || null,
        category: product.category || null,
        wholesalePrice: product.wholesalePrice ?? null,
        retailPrice: link.retailPrice ?? null,
        virtualStock: link.virtualStock ?? 0,
        incomingStock: link.incomingStock ?? 0,
        reorderPoint: link.reorderPoint ?? 0,
      };
    })
    .filter((product) => product.id);
}

function normalizeAvailable(rows) {
  return (rows || []).map((product) => ({
    id: product.id,
    name: product.name || '',
    sku: product.sku || null,
    category: product.category || null,
    wholesalePrice: product.wholesalePrice ?? null,
    supplierStock: product.stock ?? 0,
  }));
}

export function StoreProductsPage() {
  const [store, setStore] = useState(null);
  const [assignedProducts, setAssignedProducts] = useState([]);
  const [availableProducts, setAvailableProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState('assigned');
  const [priceInputs, setPriceInputs] = useState({});
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    let cancelled = false;

    const loadStore = async () => {
      try {
        const { data } = await storeApi.getMine();

        if (cancelled) return;

        setStore(data);

        if (data?.id) {
          await loadProducts(data.id);
        }
      } catch (err) {
        if (!cancelled && err.response?.status !== 404) {
          toast.error('Не вдалося завантажити магазин');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadStore();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadProducts = async (storeId) => {
    setLoading(true);

    try {
      const [assigned, available] = await Promise.all([
        storeProductsApi.getAssigned(storeId),
        storeProductsApi.getAvailable(storeId),
      ]);

      setAssignedProducts(normalizeAssigned(assigned.data));
      setAvailableProducts(normalizeAvailable(available.data));
    } catch (err) {
      toast.error('Не вдалося завантажити товари');
    } finally {
      setLoading(false);
    }
  };

  const handleAssign = async (product) => {
    if (!store) return;

    const rawPrice = priceInputs[product.id];
    const retailPrice = rawPrice === '' || rawPrice === undefined ? undefined : Number(rawPrice);

    if (retailPrice !== undefined && (!Number.isFinite(retailPrice) || retailPrice < 0)) {
      toast.error('Вкажіть коректну роздрібну ціну');
      return;
    }

    setBusyId(product.id);

    try {
      await storeProductsApi.assign(store.id, {
        productIds: [product.id],
        retailPrice,
      });

      setPriceInputs((current) => {
        const next = { ...current };
        delete next[product.id];
        return next;
      });

      toast.success('Товар додано до магазину');
      await loadProducts(store.id);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Помилка призначення товару');
    } finally {
      setBusyId(null);
    }
  };

  const handleUnassign = async (product) => {
    if (!store) return;
    if (!window.confirm(`Приховати «${product.name}» у магазині?`)) return;

    setBusyId(product.id);

    try {
      await storeProductsApi.unassign(store.id, product.id);
      toast.success('Товар приховано');
      await loadProducts(store.id);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Помилка приховування товару');
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateVirtualStock = async (product) => {
    if (!store) return;

    const value = window.prompt('Новий віртуальний залишок:', String(product.virtualStock));
    if (value === null) return;

    const virtualStock = Number.parseInt(value, 10);
    if (!Number.isFinite(virtualStock) || virtualStock < 0) {
      toast.error('Залишок має бути невід’ємним числом');
      return;
    }

    setBusyId(product.id);

    try {
      await storeProductsApi.updateVirtualStock(store.id, product.id, { virtualStock });
      toast.success('Залишок оновлено');
      await loadProducts(store.id);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Помилка оновлення залишку');
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateRetailPrice = async (product) => {
    if (!store) return;

    const value = window.prompt(
      'Роздрібна ціна в магазині (порожнє поле — ціна за націнкою магазину):',
      product.retailPrice !== null ? String(product.retailPrice) : '',
    );
    if (value === null) return;

    const trimmed = value.trim();
    const retailPrice = trimmed === '' ? null : Number(trimmed);

    if (retailPrice !== null && (!Number.isFinite(retailPrice) || retailPrice < 0)) {
      toast.error('Вкажіть коректну роздрібну ціну');
      return;
    }

    setBusyId(product.id);

    try {
      await storeProductsApi.updateVirtualStock(store.id, product.id, { retailPrice });
      toast.success('Ціну оновлено');
      await loadProducts(store.id);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Помилка оновлення ціни');
    } finally {
      setBusyId(null);
    }
  };

  const sources = activeTab === 'assigned' ? assignedProducts : availableProducts;
  const query = search.trim().toLowerCase();
  const filteredProducts = sources.filter((product) =>
    product.name.toLowerCase().includes(query),
  );

  if (loading) return <Spinner />;

  return (
    <div className="dashboard container">
      <div className="dashboard__header">
        <div>
          <div className="dashboard__tag">ДРОПШИПЕР</div>
          <h1 className="dashboard__title">Товари магазину</h1>
        </div>
        <Link to="/dashboard/dropshipper"><Button variant="secondary">← Назад до панелі</Button></Link>
      </div>

      {store ? (
        <>
          <div style={{ marginBottom: 20, padding: 16, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 }}>
            <strong>{store.name}</strong>
            {store.slug ? <span style={{ color: 'var(--text-secondary)' }}> · /{store.slug}</span> : null}
          </div>

          <div className="dashboard__tabs" style={{ marginBottom: 20 }}>
            <button
              type="button"
              className={'dashboard__tab ' + (activeTab === 'assigned' ? 'dashboard__tab--active' : '')}
              onClick={() => setActiveTab('assigned')}
            >
              У магазині ({assignedProducts.length})
            </button>
            <button
              type="button"
              className={'dashboard__tab ' + (activeTab === 'available' ? 'dashboard__tab--active' : '')}
              onClick={() => setActiveTab('available')}
            >
              Доступні для додавання ({availableProducts.length})
            </button>
          </div>

          <div style={{ marginBottom: 16 }}>
            <Input
              placeholder="Пошук за назвою..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              style={{ maxWidth: 320 }}
            />
          </div>

          {activeTab === 'assigned' && assignedProducts.length === 0 && (
            <div className="dashboard__empty">
              <p>У вашому магазині ще немає товарів</p>
              <p style={{ color: 'var(--text-secondary)', fontSize: 14, marginTop: 8 }}>
                Перейдіть на вкладку «Доступні для додавання» і додайте товари
              </p>
            </div>
          )}

          {activeTab === 'available' && availableProducts.length === 0 && (
            <div className="dashboard__empty">
              <p>Немає доступних товарів для додавання</p>
              <p style={{ color: 'var(--text-secondary)', fontSize: 14, marginTop: 8 }}>
                Постачальник ще не додав товарів або всі товари вже у вашому магазині
              </p>
            </div>
          )}

          <div className="products-table">
            <div className="products-table__head" style={{ gridTemplateColumns: '2fr 1fr 1fr 1.4fr auto' }}>
              <span>Товар</span>
              <span>Категорія</span>
              <span>Оптова ціна</span>
              {activeTab === 'assigned' ? <span>Роздрібна ціна / залишок</span> : <span>На складі постачальника</span>}
              <span>Дії</span>
            </div>

            {filteredProducts.length === 0 ? (
              <div className="products-table__row" style={{ gridTemplateColumns: '2fr 1fr 1fr 1.4fr auto', justifyContent: 'center', padding: '40px', color: 'var(--text-muted)' }}>
                {search ? 'Нічого не знайдено' : activeTab === 'assigned' ? 'Товари не знайдено' : 'Нічого не знайдено'}
              </div>
            ) : (
              filteredProducts.map((product) => (
                <div key={product.id} className="products-table__row" style={{ gridTemplateColumns: '2fr 1fr 1fr 1.4fr auto', alignItems: 'center' }}>
                  <div>
                    <strong>{product.name || 'Без назви'}</strong>
                    {product.sku && <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>SKU: {product.sku}</div>}
                  </div>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{product.category?.name || '—'}</span>
                  <span>{product.wholesalePrice !== null ? formatPrice(product.wholesalePrice) : '—'}</span>

                  {activeTab === 'assigned' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <strong>
                        {product.retailPrice !== null
                          ? formatPrice(product.retailPrice)
                          : <span style={{ color: 'var(--text-secondary)', fontWeight: 400 }}>за націнкою магазину</span>}
                      </strong>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        Залишок: {product.virtualStock}
                        {product.incomingStock > 0 ? ` · очікується: ${product.incomingStock}` : ''}
                      </div>
                    </div>
                  ) : (
                    <span>{product.supplierStock}</span>
                  )}

                  <div style={{ display: 'flex', gap: 8 }}>
                    {activeTab === 'assigned' ? (
                      <>
                        <Button size="sm" variant="secondary" disabled={busyId === product.id} onClick={() => handleUpdateRetailPrice(product)}>
                          Ціна
                        </Button>
                        <Button size="sm" variant="secondary" disabled={busyId === product.id} onClick={() => handleUpdateVirtualStock(product)}>
                          Залишок
                        </Button>
                        <Button size="sm" variant="danger" disabled={busyId === product.id} onClick={() => handleUnassign(product)}>
                          Приховати
                        </Button>
                      </>
                    ) : (
                      <>
                        <Input
                          type="number"
                          min="0"
                          step="1"
                          placeholder="Роздрібна ціна"
                          value={priceInputs[product.id] ?? ''}
                          onChange={(event) => setPriceInputs((current) => ({ ...current, [product.id]: event.target.value }))}
                          style={{ width: 150 }}
                        />
                        <Button size="sm" disabled={busyId === product.id} onClick={() => handleAssign(product)}>
                          {busyId === product.id ? 'Додаємо...' : 'Додати'}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      ) : (
        <div style={{ maxWidth: 560, padding: '32px', border: '1px solid var(--border)', borderRadius: '12px', background: 'var(--surface)' }}>
          <div className="dashboard__tag" style={{ marginBottom: 16 }}>ДРОПШИПЕР</div>
          <h2 style={{ marginBottom: 16 }}>Магазин не створено</h2>
          <p style={{ marginBottom: 16, lineHeight: 1.6, color: 'var(--text-secondary)' }}>
            У вас ще немає магазину. Створіть його в налаштуваннях, щоб додавати товари.
          </p>
          <Link to="/dashboard/dropshipper/store">
            <Button variant="primary">Створити магазин</Button>
          </Link>
        </div>
      )}
    </div>
  );
}
