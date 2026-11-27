import React, { useEffect, useState } from 'react';
import { analyticsApi, adminApi, categoryApi, productApi, storeApi } from '../../api/services';
import { StatCard } from '../../components/dashboard/StatCard';
import { Spinner } from '../../components/common/Spinner';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { Badge } from '../../components/common/Badge';
import { formatPrice, ROLE_LABELS, ORDER_STATUS_LABELS, ORDER_SOURCE_LABELS } from '../../utils/format';
import { toast } from 'react-toastify';
import './Dashboard.css';

export function AdminDashboard() {
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [categories, setCategories] = useState([]);
  const [stores, setStores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('stats');
  const [newCategory, setNewCategory] = useState('');
  const [editingCategoryId, setEditingCategoryId] = useState(null);
  const [editingCategoryName, setEditingCategoryName] = useState('');
  const [pendingDropshippers, setPendingDropshippers] = useState([]);

  // Products tab state
  const [products, setProducts] = useState([]);
  const [productsLoading, setProductsLoading] = useState(false);
  const [productsMeta, setProductsMeta] = useState({ total: 0, totalPages: 1, page: 1 });
  const [productFilters, setProductFilters] = useState({
    search: '',
    categoryId: '',
    storeId: '',
    page: 1,
  });

  // Orders tab state
  const [orders, setOrders] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersMeta, setOrdersMeta] = useState({ total: 0, totalPages: 1, page: 1 });
  const [orderFilters, setOrderFilters] = useState({
    source: '',
    status: '',
    search: '',
    page: 1,
  });

  const categoryErrorMessage = (err) =>
    err.response?.data?.message || 'Помилка операції з категорією';

  const loadData = () => {
    Promise.all([
      analyticsApi.getStats(),
      adminApi.getUsers(),
      categoryApi.getAll(),
      adminApi.getPendingDropshippers(),
      storeApi.getAll(),
    ])
      .then(([s, u, c, p, st]) => {
        setStats(s.data);
        setUsers(u.data);
        setCategories(c.data);
        setPendingDropshippers(p.data);
        setStores(st.data || []);
      })
      .finally(() => setLoading(false));
  };

  const loadProducts = () => {
    setProductsLoading(true);
    productApi.getAll({ ...productFilters, limit: 20 })
      .then(({ data }) => {
        setProducts(data.products || []);
        setProductsMeta({
          total: data.total || 0,
          totalPages: data.totalPages || 1,
          page: data.page || 1,
        });
      })
      .catch(() => toast.error('Не вдалося завантажити товари'))
      .finally(() => setProductsLoading(false));
  };

  const loadOrders = () => {
    setOrdersLoading(true);
    adminApi.getOrders({ ...orderFilters, limit: 20 })
      .then(({ data }) => {
        setOrders(data.orders || []);
        setOrdersMeta({
          total: data.total || 0,
          totalPages: data.totalPages || 1,
          page: data.page || 1,
        });
      })
      .catch(() => toast.error('Не вдалося завантажити замовлення'))
      .finally(() => setOrdersLoading(false));
  };

  useEffect(() => { loadData(); }, []);
  useEffect(() => { if (activeTab === 'orders') loadOrders(); }, [activeTab, orderFilters]);

  // Каталог адміна: за замовчуванням відкриваємо перший магазин,
  // а не суміш товарів усіх магазинів. Далі — перемикання селектом.
  useEffect(() => {
    if (activeTab !== 'products' || stores.length === 0) return;
    if (!productFilters.storeId) {
      setProductFilters((f) => ({ ...f, storeId: stores[0].id, page: 1 }));
    }
  }, [activeTab, stores, productFilters.storeId]);

  useEffect(() => {
    if (activeTab !== 'products') return;
    if (stores.length > 0 && !productFilters.storeId) return;
    loadProducts();
  }, [activeTab, productFilters, stores.length]);

  const handleBlock = async (id, blocked) => {
    try {
      if (blocked) await adminApi.unblockUser(id);
      else await adminApi.blockUser(id);
      toast.success(blocked ? 'Розблоковано' : 'Заблоковано');
      loadData();
    } catch { toast.error('Помилка'); }
  };

  const handleDeleteUser = async (id) => {
    if (!window.confirm('Видалити користувача?')) return;
    try {
      await adminApi.deleteUser(id);
      toast.success('Користувача видалено');
      loadData();
    } catch { toast.error('Помилка'); }
  };

  const handleAddCategory = async (e) => {
    e.preventDefault();
    if (!newCategory.trim()) return;
    try {
      await categoryApi.create({ name: newCategory.trim() });
      toast.success('Категорію додано');
      setNewCategory('');
      loadData();
    } catch (err) {
      toast.error(categoryErrorMessage(err));
    }
  };

  const startEditCategory = (category) => {
    setEditingCategoryId(category.id);
    setEditingCategoryName(category.name);
  };

  const cancelEditCategory = () => {
    setEditingCategoryId(null);
    setEditingCategoryName('');
  };

  const handleSaveCategory = async (id) => {
    if (!editingCategoryName.trim()) {
      toast.error('Назва не може бути порожньою');
      return;
    }
    try {
      await categoryApi.update(id, { name: editingCategoryName.trim() });
      toast.success('Категорію оновлено');
      cancelEditCategory();
      loadData();
    } catch (err) {
      toast.error(categoryErrorMessage(err));
    }
  };

  const handleDeleteCategory = async (id) => {
    if (!window.confirm('Видалити категорію? Товари залишаться без категорії.')) return;
    try {
      await categoryApi.remove(id);
      toast.success('Видалено');
      if (editingCategoryId === id) cancelEditCategory();
      loadData();
    } catch (err) {
      toast.error(categoryErrorMessage(err));
    }
  };

  const handleReviewDropshipper = async (userId, status) => {
    const label = status === 'approve' ? 'підтвердити' : 'відхилити';
    if (!window.confirm(`Ви впевнені, що хочете ${label} цього дропшипера?`)) return;
    try {
      const { data } = await adminApi.reviewDropshipper(userId, status);
      toast.success(data.message || 'Готово');
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Помилка');
    }
  };

  const handleOrderFilterChange = (field, value) => {
    setOrderFilters(prev => ({ ...prev, [field]: value, page: 1 }));
  };

  const handleOrderPageChange = (page) => {
    setOrderFilters(prev => ({ ...prev, page }));
  };

  const handleProductFilterChange = (field, value) => {
    setProductFilters(prev => ({ ...prev, [field]: value, page: 1 }));
  };

  const handleProductPageChange = (page) => {
    setProductFilters(prev => ({ ...prev, page }));
  };

  const selectedStore = stores.find((s) => s.id === productFilters.storeId) || null;

  if (loading) return <Spinner />;

  // Render dropshipper list
  const renderDropshippers = () => {
    if (pendingDropshippers.length === 0) {
      return <div className="dashboard__empty">Немає заявок на перевірку</div>;
    }
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {pendingDropshippers.map((d) => (
          <div
            key={d.id}
            style={{
              border: '1px solid var(--border)',
              borderRadius: 10,
              padding: 20,
              background: 'var(--surface)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
              <div>
                <strong>{d.name}</strong>
                <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{d.email}</div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button size="sm" onClick={() => handleReviewDropshipper(d.id, 'approve')}>
                  Підтвердити
                </Button>
                <Button size="sm" variant="danger" onClick={() => handleReviewDropshipper(d.id, 'reject')}>
                  Відхилити
                </Button>
              </div>
            </div>
            <div style={{ display: 'grid', gap: 8, fontSize: 14 }}>
              <div><strong>Телефон:</strong> {d.phone || '—'}</div>
              <div><strong>Канал продажів:</strong> {d.salesChannel || '—'}</div>
              <div>
                <strong>Магазин / сторінка:</strong> {' '}
                {d.shopUrl ? (
                  <span>
                    <a href={d.shopUrl} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>
                      {d.shopUrl}
                    </a>
                  </span>
                ) : (
                  <span>—</span>
                )}
              </div>
              <div>
                <strong>Досвід / докази:</strong>
                <p style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap', color: 'var(--text-secondary)' }}>
                  {d.experience || '—'}
                </p>
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="dashboard container">
      <div className="dashboard__header">
        <div>
          <div className="dashboard__tag">АДМІНІСТРАТОР</div>
          <h1 className="dashboard__title">Панель управління</h1>
        </div>
      </div>

      <div className="dashboard__stats">
        <StatCard label="Всього користувачів" value={stats?.totalUsers || 0} icon="👥" />
        <StatCard label="Всього замовлень" value={stats?.totalOrders || 0} icon="📦" accent />
        <StatCard label="Загальна виручка" value={stats?.revenue ? formatPrice(stats.revenue) : '₴ 0'} icon="💰" />
        <StatCard label="Категорій" value={categories.length} icon="🏷" />
      </div>

      <div className="dashboard__tabs">
        {['stats', 'dropshippers', 'users', 'categories', 'products', 'orders'].map((t) => (
          <button key={t} className={'dashboard__tab ' + (activeTab === t ? 'dashboard__tab--active' : '')} onClick={() => setActiveTab(t)}>
            {
              {
                stats: 'Статистика',
                dropshippers: 'Заявки дропшиперів' + (pendingDropshippers.length ? ' (' + pendingDropshippers.length + ')' : ''),
                users: 'Користувачі',
                categories: 'Категорії',
                products: 'Товари',
                orders: 'Замовлення',
              }[t]
            }
          </button>
        ))}
      </div>

      {activeTab === 'stats' && stats?.usersByRole && (
        <div className="dashboard__section">
          <div className="dashboard__section-title">Користувачі по ролях</div>
          <div className="dashboard__stats">
            {stats.usersByRole.map((r) => (
              <StatCard key={r.role} label={ROLE_LABELS[r.role] || r.role} value={r.count} />
            ))}
          </div>
        </div>
      )}

      {activeTab === 'dropshippers' && (
        <div className="dashboard__section">
          {renderDropshippers()}
        </div>
      )}

      {activeTab === 'users' && (
        <div className="dashboard__section">
          <div className="products-table">
            <div className="products-table__head" style={{ gridTemplateColumns: '1fr 2fr 1fr 1fr 1fr' }}>
              <span>Ім'я</span><span>Email</span><span>Роль</span><span>Статус</span><span>Дії</span>
            </div>
            {users.map((u) => (
              <div key={u.id} className="products-table__row" style={{ gridTemplateColumns: '1fr 2fr 1fr 1fr 1fr' }}>
                <span>{u.name}</span>
                <span style={{ color: 'var(--text-secondary)', fontSize: 12 }}>{u.email}</span>
                <Badge color={u.role === 'admin' ? 'var(--danger)' : u.role === 'supplier' ? 'var(--info)' : u.role === 'dropshipper' ? 'var(--accent)' : 'var(--success)'}>
                  {ROLE_LABELS[u.role]}
                </Badge>
                <span style={{
                  color: u.isBlocked ? 'var(--danger)' : u.role === 'dropshipper' && !u.isApproved ? 'var(--warning)' : 'var(--success)',
                  fontSize: 12,
                }}>
                  {u.isBlocked ? 'Заблокований' : u.role === 'dropshipper' && !u.isApproved ? 'Очікує схвалення' : 'Активний'}
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  {u.role !== 'admin' && (
                    <>
                      <Button size="sm" variant="secondary" onClick={() => handleBlock(u.id, u.isBlocked)}>
                        {u.isBlocked ? 'Розбл.' : 'Блок.'}
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => handleDeleteUser(u.id)}>✕</Button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'categories' && (
        <div className="dashboard__section">
          <form onSubmit={handleAddCategory} className="dashboard__add-form">
            <Input placeholder="Назва категорії" value={newCategory} onChange={e => setNewCategory(e.target.value)} />
            <Button type="submit">Додати</Button>
          </form>
          <div className="products-table" style={{ marginTop: 16 }}>
            <div className="products-table__head" style={{ gridTemplateColumns: '1fr 1fr auto' }}>
              <span>Назва</span><span>Slug</span><span>Дії</span>
            </div>
            {categories.map((c) => (
              <div key={c.id} className="products-table__row" style={{ gridTemplateColumns: '1fr 1fr auto' }}>
                {editingCategoryId === c.id ? (
                  <Input
                    value={editingCategoryName}
                    onChange={(e) => setEditingCategoryName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') { e.preventDefault(); handleSaveCategory(c.id); }
                      if (e.key === 'Escape') cancelEditCategory();
                    }}
                  />
                ) : (
                  <span>{c.name}</span>
                )}
                <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>{c.slug || '—'}</span>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {editingCategoryId === c.id ? (
                    <>
                      <Button size="sm" onClick={() => handleSaveCategory(c.id)}>Зберегти</Button>
                      <Button size="sm" variant="secondary" onClick={cancelEditCategory}>Скасувати</Button>
                    </>
                  ) : (
                    <>
                      <Button size="sm" variant="secondary" onClick={() => startEditCategory(c)}>Редагувати</Button>
                      <Button size="sm" variant="danger" onClick={() => handleDeleteCategory(c.id)}>Видалити</Button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'products' && (
        <div className="dashboard__section">
          <div className="dashboard__section-title">Каталог товарів</div>

          <div className="dashboard__filters" style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 20, alignItems: 'flex-end', padding: 16, background: 'var(--surface-1)', border: '1px solid var(--border)', borderRadius: 8 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label className="field__label">Магазин</label>
              <select
                value={productFilters.storeId || stores[0]?.id || ''}
                onChange={(e) => handleProductFilterChange('storeId', e.target.value)}
                disabled={stores.length === 0}
                style={{ padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--surface)', color: 'var(--text)', minWidth: 220 }}
              >
                {stores.length === 0 && <option value="">Немає магазинів</option>}
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.slug})</option>
                ))}
              </select>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label className="field__label">Категорія</label>
              <select
                value={productFilters.categoryId}
                onChange={(e) => handleProductFilterChange('categoryId', e.target.value)}
                style={{ padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--surface)', color: 'var(--text)', minWidth: 180 }}
              >
                <option value="">Усі</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1, minWidth: 200 }}>
              <label className="field__label">Пошук</label>
              <Input
                placeholder="Пошук за назвою..."
                value={productFilters.search}
                onChange={(e) => handleProductFilterChange('search', e.target.value)}
              />
            </div>
            <Button variant="secondary" onClick={() => setProductFilters({ search: '', categoryId: '', storeId: productFilters.storeId, page: 1 })}>Скинути</Button>
          </div>

          <div className="products-table">
            <div className="products-table__head" style={{ gridTemplateColumns: '1.5fr 1fr 1fr 1fr 1fr 1fr auto' }}>
              <span>Товар</span>
              <span>Категорія</span>
              <span>Оптова ціна</span>
              <span>Роздрібна ціна</span>
              <span>Магазин</span>
              <span>Постачальник</span>
              <span>Дії</span>
            </div>
            {productsLoading ? (
              <div className="products-table__row" style={{ gridTemplateColumns: '1.5fr 1fr 1fr 1fr 1fr 1fr auto', justifyContent: 'center', padding: '40px' }}>
                <Spinner />
              </div>
            ) : products.length === 0 ? (
              <div className="products-table__row" style={{ gridTemplateColumns: '1.5fr 1fr 1fr 1fr 1fr 1fr auto', justifyContent: 'center', padding: '40px', color: 'var(--text-muted)' }}>
                Товарів не знайдено
              </div>
            ) : (
              products.map((p) => (
                <div key={p.id} className="products-table__row" style={{ gridTemplateColumns: '1.5fr 1fr 1fr 1fr 1fr 1fr auto' }}>
                  <div>
                    <strong style={{ fontSize: 13 }}>{p.name}</strong>
                    {p.sku && <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>SKU: {p.sku}</div>}
                  </div>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{p.category?.name || '—'}</span>
                  <span>{p.wholesalePrice !== null ? formatPrice(p.wholesalePrice) : '—'}</span>
                  <span>{p.retailPrice !== null ? formatPrice(p.retailPrice) : '—'}</span>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {selectedStore ? selectedStore.name : '—'}
                  </span>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {p.supplier?.name || '—'}
                  </span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Button size="sm" variant="secondary" onClick={() => toast.info('ID: ' + p.id)}>Деталі</Button>
                  </div>
                </div>
              ))
            )}
          </div>

          {productsMeta.totalPages > 1 && (
            <div className="dashboard__pagination" style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 20 }}>
              {[...Array(productsMeta.totalPages)].map((_, i) => (
                <button
                  key={i + 1}
                  className={i + 1 === productsMeta.page ? 'active' : ''}
                  onClick={() => handleProductPageChange(i + 1)}
                  style={{
                    padding: '6px 12px',
                    border: '1px solid var(--border)',
                    borderRadius: 6,
                    background: i + 1 === productsMeta.page ? 'var(--accent)' : 'var(--surface)',
                    color: i + 1 === productsMeta.page ? 'var(--accent-ink)' : 'var(--text)',
                    cursor: 'pointer',
                  }}
                >
                  {i + 1}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'orders' && (
        <div className="dashboard__section">
          <div className="dashboard__section-title">Замовлення</div>

          <div className="dashboard__filters" style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 20, alignItems: 'flex-end', padding: 16, background: 'var(--surface-1)', border: '1px solid var(--border)', borderRadius: 8 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label className="field__label">Тип замовлення</label>
              <select
                value={orderFilters.source}
                onChange={(e) => handleOrderFilterChange('source', e.target.value)}
                style={{ padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--surface)', color: 'var(--text)' }}
              >
                <option value="">Усі</option>
                <option value="b2c">B2C (роздріб)</option>
                <option value="b2b">B2B (гурт/дропшип)</option>
              </select>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label className="field__label">Статус</label>
              <select
                value={orderFilters.status}
                onChange={(e) => handleOrderFilterChange('status', e.target.value)}
                style={{ padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--surface)', color: 'var(--text)' }}
              >
                <option value="">Усі</option>
                {Object.entries(ORDER_STATUS_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
            </div>
            <div style={{ flex: 1, minWidth: 200 }}>
              <label className="field__label">Пошук (ID, ім'я, телефон)</label>
              <Input
                placeholder="Пошук..."
                value={orderFilters.search}
                onChange={(e) => handleOrderFilterChange('search', e.target.value)}
              />
            </div>
            <Button variant="secondary" onClick={() => setOrderFilters({ source: '', status: '', search: '', page: 1 })}>Скинути</Button>
          </div>

          <div className="products-table">
            <div className="products-table__head" style={{ gridTemplateColumns: '1.5fr 1fr 1fr 1fr 1fr 1fr 1fr auto' }}>
              <span>Замовлення / Покупець</span>
              <span>Тип</span>
              <span>Статус</span>
              <span>Сума</span>
              <span>Дата</span>
              <span>Магазин / Постачальник</span>
              <span>Джерело</span>
              <span>Дії</span>
            </div>
            {ordersLoading ? (
              <div className="products-table__row" style={{ gridTemplateColumns: '1.5fr 1fr 1fr 1fr 1fr 1fr 1fr auto', justifyContent: 'center', padding: '40px' }}>
                <Spinner />
              </div>
            ) : orders.length === 0 ? (
              <div className="products-table__row" style={{ gridTemplateColumns: '1.5fr 1fr 1fr 1fr 1fr 1fr 1fr auto', justifyContent: 'center', padding: '40px', color: 'var(--text-muted)' }}>
                Замовлень не знайдено
              </div>
            ) : (
              orders.map((o) => (
                <div key={o.id} className="products-table__row" style={{ gridTemplateColumns: '1.5fr 1fr 1fr 1fr 1fr 1fr 1fr auto' }}>
                  <div>
                    <strong style={{ fontSize: 13 }}>{o.id.slice(0, 8)}</strong>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      {o.customerName} - {o.customerPhone}
                    </div>
                  </div>
                  <span className={o.source === 'b2c' ? 'order-source--b2c' : 'order-source--b2b'}>
                    {ORDER_SOURCE_LABELS[o.source] || o.source}
                  </span>
                  <Badge color={
                    o.status === 'delivered' ? 'var(--success)' :
                    o.status === 'cancelled' ? 'var(--danger)' :
                    o.status === 'shipped' ? 'var(--info)' :
                    'var(--warning)'
                  }>
                    {ORDER_STATUS_LABELS[o.status] || o.status}
                  </Badge>
                  <span>{formatPrice(o.totalRetail)}</span>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {new Date(o.createdAt).toLocaleDateString('uk-UA')}
                  </span>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {o.store ? o.store.name : o.supplier ? o.supplier.name : '-'}
                  </span>
                  <span className={o.isDropship ? 'order-source--dropship' : ''} style={{ fontSize: 12 }}>
                    {o.isDropship ? 'Дропшип' : o.source === 'b2c' ? 'Вітрина/Каталог' : 'B2B закупівля'}
                  </span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Button size="sm" variant="secondary" onClick={() => toast.info('Деталі: ' + o.id)}>Деталі</Button>
                  </div>
                </div>
              ))
            )}
          </div>

          {ordersMeta.totalPages > 1 && (
            <div className="dashboard__pagination" style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 20 }}>
              <Button
                size="sm"
                variant="secondary"
                disabled={ordersMeta.page <= 1}
                onClick={() => handleOrderPageChange(ordersMeta.page - 1)}
              >
                Назад
              </Button>
              <span style={{ display: 'flex', alignItems: 'center', color: 'var(--text-secondary)' }}>
                Сторінка {ordersMeta.page} з {ordersMeta.totalPages} (всього {ordersMeta.total})
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={ordersMeta.page >= ordersMeta.totalPages}
                onClick={() => handleOrderPageChange(ordersMeta.page + 1)}
              >
                Далі
              </Button>
            </div>
          )}
        </div>
      )}

    </div>
  );
}
