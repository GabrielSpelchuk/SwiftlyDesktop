import React, { useState, useEffect, useCallback } from 'react';
import { productApi, storeApi } from '../../api/services';
import { ProductCard } from '../../components/catalog/ProductCard';
import { ProductFilters } from '../../components/catalog/ProductFilters';
import { Spinner } from '../../components/common/Spinner';
import { Button } from '../../components/common/Button';
import { useAuth } from '../../hooks/useAuth';
import './CatalogPage.css';

export function CatalogPage() {
  const [products, setProducts] = useState([]);
  const [meta, setMeta] = useState({ total: 0, totalPages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [stores, setStores] = useState([]);
  const [storesLoaded, setStoresLoaded] = useState(false);
  const [filters, setFilters] = useState({ search: '', categoryId: '', minPrice: '', maxPrice: '', page: 1, storeId: '' });
  const { isLoading: isAuthLoading, isApprovedDropshipper, isSupplier, isAdmin } = useAuth();

  // Адмін бачить каталог кожного магазину окремо — завантажуємо список.
  useEffect(() => {
    if (!isAdmin) {
      setStores([]);
      setStoresLoaded(true);
      return undefined;
    }

    let active = true;
    setStoresLoaded(false);
    storeApi.getAll()
      .then(({ data }) => { if (active) setStores(Array.isArray(data) ? data : []); })
      .catch(() => { if (active) setStores([]); })
      .finally(() => { if (active) setStoresLoaded(true); });

    return () => { active = false; };
  }, [isAdmin]);

  // За замовчуванням відкриваємо перший магазин, а не суміш товарів
  // усіх магазинів. Далі адмін перемикається селектом у шапці.
  useEffect(() => {
    if (!isAdmin || !storesLoaded || stores.length === 0) return;
    if (!filters.storeId) {
      setFilters((f) => ({ ...f, storeId: stores[0].id }));
    }
  }, [isAdmin, storesLoaded, stores, filters.storeId]);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const { data } = await productApi.getAll(filters);
      setProducts(data.products ?? []);
      setMeta({ total: data.total ?? 0, totalPages: data.totalPages ?? 1 });
    } catch (err) {
      // Раніше помилку ковтали мовчки, тому "Товарів не знайдено"
      // було наслідком 400 від бекенда, а не порожнім результатом.
      console.error('Catalog load failed:', err.response?.status, err.response?.data);
      setProducts([]);
      setMeta({ total: 0, totalPages: 1 });
    } finally {
      setIsLoading(false);
    }
  }, [filters]);

  // Не вантажимо товари, доки не зрозуміло, хим є користувач.
  // Інакше запит іде без токена, бекенд повертає товари без гуртових
  // цін, а після відновлення сесії картки вже не перезавантажуються.
  useEffect(() => {
    if (isAuthLoading) return;
    // Адмін: чекаємо список магазинів і вибір, щоб не показувати
    // спочатку товари всіх магазинів разом.
    if (isAdmin && (!storesLoaded || (stores.length > 0 && !filters.storeId))) return;
    load();
  }, [load, isAuthLoading, isAdmin, storesLoaded, stores.length, filters.storeId]);

  // Якщо роль змінилась уже після завантаження (refresh завершився пізніше) —
  // перезавантажуємо, щоб отримати повний набір цін.
  const canSeeWholesale = isApprovedDropshipper || isSupplier || isAdmin;
  const [lastRole, setLastRole] = useState(canSeeWholesale);

  useEffect(() => {
    if (lastRole !== canSeeWholesale) {
      setLastRole(canSeeWholesale);
      load();
    }
  }, [canSeeWholesale, lastRole, load]);

  return (
    <div className="catalog-page container">
      <div className="catalog-page__header">
        <h1 className="catalog-page__title">Каталог товарів</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          {isAdmin && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-secondary)' }}>
              Магазин:
              <select
                value={filters.storeId || stores[0]?.id || ''}
                onChange={(e) => setFilters((f) => ({ ...f, storeId: e.target.value, page: 1 }))}
                disabled={stores.length === 0}
                style={{
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                  borderRadius: 6,
                  padding: '7px 10px',
                  fontSize: 13,
                  maxWidth: 260,
                }}
              >
                {stores.length === 0 && <option value="">Немає магазинів</option>}
                {stores.map((store) => (
                  <option key={store.id} value={store.id}>
                    {store.name} · /{store.slug}
                  </option>
                ))}
              </select>
            </label>
          )}
          <span className="catalog-page__count">{meta.total} товарів</span>
        </div>
      </div>

      <div className="catalog-page__layout">
        <ProductFilters filters={filters} onChange={setFilters} />

        <div className="catalog-page__main">
          {isLoading || isAuthLoading ? (
            <Spinner />
          ) : products.length === 0 ? (
            <div className="catalog-page__empty">
              <div className="catalog-page__empty-icon">◻</div>
              <p>Товарів не знайдено</p>
            </div>
          ) : (
            <>
              <div className="catalog-page__grid">
                {products.map((p) => (
                  <ProductCard key={p.id} product={p} storeId={isAdmin ? filters.storeId : undefined} />
                ))}
              </div>

              {meta.totalPages > 1 && (
                <div className="catalog-page__pagination">
                  <Button
                    variant="secondary" size="sm"
                    disabled={filters.page <= 1}
                    onClick={() => setFilters(f => ({ ...f, page: f.page - 1 }))}
                  >← Назад</Button>
                  <span className="catalog-page__page-info">{filters.page} / {meta.totalPages}</span>
                  <Button
                    variant="secondary" size="sm"
                    disabled={filters.page >= meta.totalPages}
                    onClick={() => setFilters(f => ({ ...f, page: f.page + 1 }))}
                  >Далі →</Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
