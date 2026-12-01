import api from '../api';

const BASE = '/shiprocket';

const srCacheMap = new Map();
const inFlightMap = new Map();
const SR_SWR_PREFIX = 'sr_swr_';

function readStorage(key) {
  try {
    const raw = sessionStorage.getItem(SR_SWR_PREFIX + key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function writeStorage(key, data, timestamp) {
  try {
    sessionStorage.setItem(SR_SWR_PREFIX + key, JSON.stringify({ data, timestamp }));
  } catch (_) {
    try {
      Object.keys(sessionStorage).forEach(k => {
        if (k.startsWith(SR_SWR_PREFIX)) sessionStorage.removeItem(k);
      });
      sessionStorage.setItem(SR_SWR_PREFIX + key, JSON.stringify({ data, timestamp }));
    } catch (__) {}
  }
}

export const clearShiprocketCache = () => {
  srCacheMap.clear();
  inFlightMap.clear();
  try {
    Object.keys(sessionStorage).forEach(k => {
      if (k.startsWith(SR_SWR_PREFIX)) sessionStorage.removeItem(k);
    });
  } catch (_) {}
};

function cachedSrGet(url, params = {}, options = {}) {
  const { bypass = false, ttl = 60000, staleTime = 20000 } = options;
  const queryString = new URLSearchParams(params).toString();
  const cacheKey = queryString ? `${url}?${queryString}` : url;
  const now = Date.now();

  let cached = srCacheMap.get(cacheKey);
  if (!cached) {
    const stored = readStorage(cacheKey);
    if (stored) {
      cached = stored;
      srCacheMap.set(cacheKey, stored);
    }
  }

  if (!bypass && cached && (now - cached.timestamp < ttl)) {
    if (now - cached.timestamp > staleTime && !inFlightMap.has(cacheKey)) {
      const bgPromise = api.get(url, { params })
        .then(r => {
          srCacheMap.set(cacheKey, { data: r.data, timestamp: Date.now() });
          writeStorage(cacheKey, r.data, Date.now());
          return r;
        })
        .catch(() => {})
        .finally(() => inFlightMap.delete(cacheKey));
      inFlightMap.set(cacheKey, bgPromise);
    }
    return Promise.resolve({ data: cached.data });
  }

  if (!bypass && inFlightMap.has(cacheKey)) {
    return inFlightMap.get(cacheKey);
  }

  const promise = api.get(url, { params })
    .then(r => {
      srCacheMap.set(cacheKey, { data: r.data, timestamp: Date.now() });
      writeStorage(cacheKey, r.data, Date.now());
      return r;
    })
    .finally(() => inFlightMap.delete(cacheKey));

  inFlightMap.set(cacheKey, promise);
  return promise;
}

// ── Token management ──────────────────────────────────────────────────────────
const TOKEN_KEY = 'sr_token';
const TOKEN_EXP_KEY = 'sr_token_exp';
const TOKEN_TTL = 23 * 60 * 60 * 1000;

export const getSavedToken = () => {
  const exp = localStorage.getItem(TOKEN_EXP_KEY);
  if (exp && Date.now() < Number(exp)) return localStorage.getItem(TOKEN_KEY) || '';
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(TOKEN_EXP_KEY);
  return '';
};

export const saveToken = (t) => {
  localStorage.setItem(TOKEN_KEY, t);
  localStorage.setItem(TOKEN_EXP_KEY, String(Date.now() + TOKEN_TTL));
};

export const getValidToken = async () => {
  const saved = getSavedToken();
  if (saved) return saved;
  const { data } = await login();
  saveToken(data.data.token);
  return data.data.token;
};

// ── Auth ──────────────────────────────────────────────────────────────────────
export const login = () => api.post(`${BASE}/auth/login`);

// ── Orders ────────────────────────────────────────────────────────────────────
export const createOrder = (body) => api.post(`${BASE}/orders/create/adhoc`, body);
export const updateOrder = (body) => api.post(`${BASE}/orders/update/adhoc`, body);
export const cancelOrders = (ids) => api.post(`${BASE}/orders/cancel`, { ids });
export const deleteLocalOrder = (id) => api.delete(`${BASE}/orders/delete/${id}`);
export const getOrders = (params, refresh = false) => cachedSrGet(`${BASE}/orders`, params, { bypass: refresh });
export const getDeliveredOrders = (params, refresh = false) => cachedSrGet(`${BASE}/orders/delivered`, params, { bypass: refresh });
export const getDeliveredOrdersFromSchema = (params) => api.get(`${BASE}/orders/delivered-schema`, { params });
export const getInTransitOrdersFromSchema = (params) => api.get(`${BASE}/orders/in-transit-schema`, { params });
export const getDeliveredOrdersLive = () => api.get(`${BASE}/orders/delivered-live`);
export const getDeliveredStats = (params, refresh = false) => cachedSrGet(`${BASE}/orders/delivered-stats`, params, { bypass: refresh });
export const getStatusOrders = (params) => api.get(`${BASE}/orders/status-details`, { params });
export const getLocalOrderLookup = (params) => api.get(`${BASE}/orders/local-lookup`, { params });
export const syncShiprocket = () => { clearShiprocketCache(); return api.post(`${BASE}/orders/sync`); };
export const backfillDeliveredAt = () => api.post(`${BASE}/orders/backfill-delivered`);
export const debugOrderFields = () => api.get(`${BASE}/orders/debug-fields`);
export const getOrder = (id) => api.get(`${BASE}/orders/show/${id}`);
export const getFollowupCommissionSettings = () => api.get('/commission/settings');
export const updateFollowupCommissionSettings = (body) => api.put('/commission/settings', body);
export const getOrderActivity = (id) => api.get(`${BASE}/orders/${id}/notes`);
export const sendToVerification = (id, body = {}) => { clearShiprocketCache(); return api.post(`${BASE}/orders/${id}/send-to-verification`, body); };
export const getStaffCommissions = (params, refresh = false) => cachedSrGet('/commission/reorder', params, { bypass: refresh });
export const getCommissionRecords = (params, refresh = false) => cachedSrGet('/commission/records', params, { bypass: refresh });
export const getStaffCommissionRecordSummary = (params) => api.get('/commission/records/staff-summary', { params });
export const markStaffCommissionRecordsPaid = (staffId, body) => api.post(`/commission/records/staff/${staffId}/pay-all`, body);
export const markCommissionRecordPaid = (id) => api.patch(`/commission/records/${id}/pay`);
export const reverseCommissionRecord = (id, note) => api.post(`/commission/records/${id}/reverse`, { note });
export const getChainIntegrity = (leadId) => api.get(`/commission/chain/${leadId}/integrity`);

// ── Courier ───────────────────────────────────────────────────────────────────
export const checkServiceability = (params) => api.get(`${BASE}/courier/serviceability`, { params });
export const getCourierListWithCounts = () => api.get(`${BASE}/courier/courierListWithCounts`);
export const assignAWB = (shipment_id, courier_id) =>
  api.post(`${BASE}/courier/assign/awb`, { shipment_id, courier_id });
export const reassignCourier = (body) => api.post(`${BASE}/courier/reassign`, body);

// ── Shipments ─────────────────────────────────────────────────────────────────
export const getShipments = (params) => api.get(`${BASE}/shipments`, { params });
export const getShipment = (id) => api.get(`${BASE}/shipments/${id}`);
export const cancelShipment = (awbs) => api.post(`${BASE}/shipments/cancel`, { awbs });

// ── Label / Manifest ──────────────────────────────────────────────────────────
export const generateLabel = (shipment_id) => api.post(`${BASE}/courier/generate/label`, { shipment_id });
export const generateManifest = (shipment_id) => api.post(`${BASE}/manifests/generate`, { shipment_id });
export const printManifest = (order_ids) => api.post(`${BASE}/manifests/print`, { order_ids });
export const printInvoice = (ids) => api.post(`${BASE}/orders/print/invoice`, { ids });

// ── Pickup ────────────────────────────────────────────────────────────────────
export const generatePickup = (shipment_id) => api.post(`${BASE}/courier/generate/pickup`, { shipment_id });
export const cancelPickup = (body) => api.post(`${BASE}/courier/cancel/pickup`, body);
export const getPickupLocations = () => api.get(`${BASE}/settings/company/pickup`);

// ── Tracking ──────────────────────────────────────────────────────────────────
export const trackByAWB = (awb) => api.get(`${BASE}/courier/track/awb/${awb}`);
export const trackByShipment = (id) => api.get(`${BASE}/courier/track/shipment/${id}`);

// ── Returns ───────────────────────────────────────────────────────────────────
export const createReturn = (body) => api.post(`${BASE}/orders/create/return`, body);
export const getReturns = (params) => api.get(`${BASE}/returns`, { params });

// ── Wallet ────────────────────────────────────────────────────────────────────
export const getWalletBalance = () => api.get(`${BASE}/wallet/balance`);
export const getWalletTransactions = (params) => api.get(`${BASE}/wallet/transactions`, { params });

// ── NDR ───────────────────────────────────────────────────────────────────────
export const getNDR = (params) => api.get(`${BASE}/ndr`, { params });
export const ndrAction = (body) => api.post(`${BASE}/ndr/action`, body);
export const getNdrNotes = (params) => api.get(`${BASE}/ndr/notes`, { params });
export const createNdrNote = (body) => api.post(`${BASE}/ndr/notes`, body);
export const updateNdrNote = (id, body) => api.put(`${BASE}/ndr/notes/${id}`, body);
export const deleteNdrNote = (id) => api.delete(`${BASE}/ndr/notes/${id}`);

// ── Next order ID ─────────────────────────────────────────────────────────────
export const getNextOrderId = () => api.get(`${BASE}/next-order-id`);
export const saveOrderNote = (id, text, type = 'general', section = '') => api.patch(`${BASE}/orders/${id}/notes`, { text, type, section });

export const toggleNotInterested = (id, not_interested) => api.patch(`${BASE}/orders/${id}/not-interested`, { not_interested });
