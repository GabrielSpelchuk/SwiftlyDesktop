import { api } from './axios';

// ── Auth ──────────────────────────────────────────────
// Реєстрація: клієнтська через storefront-посилання прихована, B2B
// (дропшипер / постачальник) — через головний API.
export const authApi = {
  register: (data) => api.post('/auth/register', data),
  activate: (token) => api.get(`/auth/activate/${token}`),
  login: (data) => api.post('/auth/login', data),
  logout: () => api.post('/auth/logout'),
  refresh: () => api.get('/auth/refresh'),
  forgotPassword: (email) => api.post('/auth/forgot-password', { email }),
  resetPassword: (data) => api.post('/auth/reset-password', data),
};

// ── Users ─────────────────────────────────────────────
export const userApi = {
  getProfile: () => api.get('/users/me'),
  updateProfile: (data) => api.put('/users/me', data),
};

// ── Products ──────────────────────────────────────────
const cleanParams = (params = {}) =>
  Object.fromEntries(
    Object.entries(params).filter(
      ([, value]) => value !== '' && value !== null && value !== undefined,
    ),
  );

export const productApi = {
  getAll: (params) => api.get('/products', { params: cleanParams(params) }),
  getOne: (id, storeId) => api.get(`/products/${id}`, { params: cleanParams({ storeId }) }),
  getMine: () => api.get('/products/my/list'),
  create: (data) => api.post('/products', data),
  update: (id, data) => api.put(`/products/${id}`, data),
  remove: (id) => api.delete(`/products/${id}`),
};

// ── Імпорт гуртових цін із CSV ────────────────────────
export const priceImportApi = {
  preview: (csv) => api.post('/products/import/preview', { csv }),
  apply: (csv) => api.post('/products/import/apply', { csv }),
};

// ── Store (магазин дропшипера) ────────────────────────
export const storeApi = {
  getMine: () => api.get('/stores/mine'),
  updateMine: (data) => api.patch('/stores/mine', data),
  getCurrent: () => api.get('/stores/current'),
  getPublic: (slug) => api.get(`/stores/${slug}/public`),
  getAll: () => api.get('/stores'),
};

// ── Storefront (локальна вітрина по Wi-Fi) ────────────
export const storefrontApi = {
  getStatus: () => api.get('/storefront/status'),
  start: () => api.post('/storefront/start'),
  stop: () => api.post('/storefront/stop'),
};

// ── Store Products (товари магазину дропшипера) ────────
export const storeProductsApi = {
  getAssigned: (storeId) => api.get(`/store-products/assigned/${storeId}`),
  getAvailable: (storeId) => api.get(`/store-products/available/${storeId}`),
  assign: (storeId, data) => api.post(`/store-products/assign/${storeId}`, data),
  updateVirtualStock: (storeId, productId, data) => api.patch(`/store-products/virtual-stock/${storeId}/${productId}`, data),
  unassign: (storeId, productId) => api.post(`/store-products/unassign/${storeId}/${productId}`),
  confirmReceipt: (storeId, data) => api.post(`/store-products/confirm-receipt/${storeId}`, data),
  getReorderAlerts: (storeId) => api.get(`/store-products/reorder-alerts/${storeId}`),
};

// ── Довідники Нової Пошти ─────────────────────────────
export const novaposhtaApi = {
  cities: (q) => api.get('/novaposhta/cities', { params: { q } }),
  warehouses: (params) =>
    api.get('/novaposhta/warehouses', { params: cleanParams(params) }),
};

// ── Categories ────────────────────────────────────────
export const categoryApi = {
  getAll: () => api.get('/categories'),
  create: (data) => api.post('/categories', data),
  update: (id, data) => api.put(`/categories/${id}`, data),
  remove: (id) => api.delete(`/categories/${id}`),
};

// ── Orders ────────────────────────────────────────────
export const orderApi = {
  create: (data) => api.post('/orders', data),
  getMyOrders: () => api.get('/orders'),
  getOne: (id) => api.get(`/orders/${id}`),
  updateStatus: (id, data) => api.patch(`/orders/${id}/status`, data),
};

// ── Cart ──────────────────────────────────────────────
export const cartApi = {
  getCart: () => api.get('/cart'),
  addItem: (data) => api.post('/cart/items', data),
  updateItem: (itemId, quantity) => api.put(`/cart/items/${itemId}`, { quantity }),
  removeItem: (itemId) => api.delete(`/cart/items/${itemId}`),
  clearCart: () => api.delete('/cart'),
};

// ── Analytics ─────────────────────────────────────────
export const analyticsApi = {
  getStats: () => api.get('/analytics/stats'),
};

// ── Admin ─────────────────────────────────────────────
export const adminApi = {
  getUsers: () => api.get('/admin/users'),
  blockUser: (id) => api.patch(`/admin/users/${id}/block`),
  unblockUser: (id) => api.patch(`/admin/users/${id}/unblock`),
  deleteUser: (id) => api.delete(`/admin/users/${id}`),
  getPendingDropshippers: () => api.get('/admin/dropshippers/pending'),
  reviewDropshipper: (userId, status) =>
    api.patch(`/admin/dropshippers/${userId}/review`, { status }),
  getOrders: (params) => api.get('/admin/orders', { params }),
};
