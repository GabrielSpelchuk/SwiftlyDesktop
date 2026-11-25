import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { storeApi, ownProductsApi } from '../../api/services';
import { Input } from '../../components/common/Input';
import { Button } from '../../components/common/Button';
import { Spinner } from '../../components/common/Spinner';
import { toast } from 'react-toastify';
import './OwnProductsPage.css';

export function OwnProductsPage() {
  const navigate = useNavigate();
  const [store, setStore] = useState(null);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({
    name: '',
    description: '',
    retailPrice: '',
    stock: '',
    categoryId: '',
    images: [],
    sku: '',
  });
  const [categories, setCategories] = useState([]);

  // Load store and own products
  const load = async () => {
    try {
      const [{ data: storeData }, { data: productsData }, { data: categoriesData }] = await Promise.all([
        storeApi.getMine(),
        ownProductsApi.getAll(),
        ownProductsApi.getCategories(),
      ]);
      setStore(storeData);
      setProducts(productsData);
      setCategories(categoriesData);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Не вдалося завантажити дані');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const resetForm = () => {
    setForm({
      name: '',
      description: '',
      retailPrice: '',
      stock: '',
      categoryId: '',
      images: [],
      sku: '',
    });
    setEditingId(null);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    const retailPrice = Number(form.retailPrice);
    const stock = Number(form.stock) || 0;

    if (!Number.isFinite(retailPrice) || retailPrice <= 0) {
      toast.error('Роздрібна ціна має бути додатним числом');
      return;
    }

    const payload = {
      name: form.name.trim(),
      description: form.description?.trim() || '',
      retailPrice,
      stock,
      categoryId: form.categoryId || null,
      images: form.images || [],
      sku: form.sku?.trim() || null,
    };

    setSaving(true);

    try {
      if (editingId) {
        await ownProductsApi.update(editingId, payload);
        toast.success('Товар оновлено');
      } else {
        await ownProductsApi.create(payload);
        toast.success('Товар створено');
      }
      resetForm();
      load();
    } catch (error) {
      const message = error.response?.data?.message;
      toast.error(Array.isArray(message) ? message[0] : message || 'Помилка збереження');
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (product) => {
    setEditingId(product.id);
    setForm({
      name: product.name,
      description: product.description || '',
      retailPrice: String(product.retailPrice),
      stock: String(product.stock || 0),
      categoryId: product.categoryId || '',
      images: product.images || [],
      sku: product.sku || '',
    });
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Видалити цей товар? Він стане недоступним для продажу.')) return;

    try {
      await ownProductsApi.remove(id);
      toast.success('Товар видалено');
      load();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Помилка видалення');
    }
  };

  const handleImageUrlChange = (event) => {
    const url = event.target.value.trim();
    if (url && !form.images.includes(url)) {
      setForm((f) => ({ ...f, images: [...f.images, url] }));
      event.target.value = '';
    }
  };

  const removeImage = (index) => {
    setForm((f) => ({ ...f, images: f.images.filter((_, i) => i !== index) }));
  };

  if (loading) return <Spinner />;

  if (!store) {
    return (
      <div className="own-products-page container">
        <h1 className="dashboard__title">Власні товари</h1>
        <p className="store-page__hint">
          Магазин створюється автоматично після схвалення заявки дропшипера.
        </p>
      </div>
    );
  }

  return (
    <div className="own-products-page container">
      <div className="own-products-page__header">
        <div>
          <div className="dashboard__tag">МОЇ ТОВАРИ</div>
          <h1 className="dashboard__title">Власні товари магазину «{store.name}»</h1>
          <p className="store-page__hint">
            Це товари, які ви створюєте самі (не від постачальників). Ви задаєте роздрібну ціну безпосередньо.
            Прибуток = повна роздрібна ціна (гуртової ціни від постачальника немає).
          </p>
        </div>
      </div>

      {/* Form */}
      <div className="own-products-page__card">
        <div className="own-products-page__card-title">
          {editingId ? 'Редагування товару' : 'Новий власний товар'}
        </div>

        <form onSubmit={handleSubmit} className="own-products-page__form">
          <Input
            label="Назва *"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            required
            placeholder="Наприклад: Чохол для iPhone 15 Pro"
          />

          <div className="form-field">
            <label className="field__label">Опис</label>
            <textarea
              className="field__textarea"
              rows={3}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Опис товару для покупців"
            />
          </div>

          <div className="form-row">
            <Input
              label="Роздрібна ціна (₴) *"
              type="number"
              min="0.01"
              step="0.01"
              value={form.retailPrice}
              onChange={(e) => setForm((f) => ({ ...f, retailPrice: e.target.value }))}
              required
              placeholder="0.00"
            />
            <Input
              label="Залишок (шт.)"
              type="number"
              min="0"
              step="1"
              value={form.stock}
              onChange={(e) => setForm((f) => ({ ...f, stock: e.target.value }))}
              placeholder="0"
            />
          </div>

          <div className="form-field">
            <label className="field__label">Категорія</label>
            <select
              className="field__select"
              value={form.categoryId}
              onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}
            >
              <option value="">— Не обрано —</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label className="field__label">SKU (артикул, опціонально)</label>
            <Input
              value={form.sku}
              onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))}
              placeholder="WH-1001"
            />
          </div>

          <div className="form-field">
            <label className="field__label">Зображення (посилання)</label>
            <div className="image-inputs">
              <div className="image-url-row">
                <input
                  type="url"
                  placeholder="https://example.com/image.jpg"
                  onKeyDown={(e) => e.key === 'Enter' && handleImageUrlChange(e)}
                  onBlur={handleImageUrlChange}
                  className="field__input"
                />
              </div>
              {form.images.length > 0 && (
                <div className="image-previews">
                  {form.images.map((url, index) => (
                    <div key={index} className="image-preview">
                      <img src={url} alt={`Image ${index + 1}`} />
                      <button
                        type="button"
                        className="image-preview__remove"
                        onClick={() => removeImage(index)}
                        aria-label="Видалити зображення"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="form-actions">
            <Button type="submit" loading={saving} variant={editingId ? 'secondary' : 'primary'}>
              {editingId ? 'Зберегти зміни' : 'Створити товар'}
            </Button>
            {editingId && (
              <Button type="button" variant="ghost" onClick={resetForm}>
                Скасувати
              </Button>
            )}
          </div>
        </form>
      </div>

      {/* List */}
      <div className="own-products-page__card">
        <div className="own-products-page__card-title">Список ваших товарів</div>

        {products.length === 0 ? (
          <div className="own-products-page__empty">
            <p>Власних товарів ще немає</p>
            <p className="store-page__hint">Створіть перший товар формою вище</p>
          </div>
        ) : (
          <div className="own-products-page__table-wrap">
            <table className="own-products-page__table">
              <thead>
                <tr>
                  <th>Зображення</th>
                  <th>Назва</th>
                  <th>Категорія</th>
                  <th>SKU</th>
                  <th>Ціна (роздріб)</th>
                  <th>Залишок</th>
                  <th>Статус</th>
                  <th>Дії</th>
                </tr>
              </thead>
              <tbody>
                {products.map((product) => (
                  <tr key={product.id}>
                    <td>
                      {product.images?.[0] ? (
                        <img src={product.images[0]} alt="" className="product-thumb" />
                      ) : (
                        <span className="product-thumb--empty">—</span>
                      )}
                    </td>
                    <td className="product-name">{product.name}</td>
                    <td>{product.category?.name || '—'}</td>
                    <td>{product.sku || '—'}</td>
                    <td className="product-price">{product.retailPrice.toFixed(2)} ₴</td>
                    <td>{product.stock} шт.</td>
                    <td>
                      <span className={`status-badge ${product.isActive ? 'active' : 'inactive'}`}>
                        {product.isActive ? 'Активний' : 'Прихований'}
                      </span>
                    </td>
                    <td className="product-actions">
                      <Button size="sm" variant="secondary" onClick={() => startEdit(product)}>
                        ✏️
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => handleDelete(product.id)}>
                        🗑
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}