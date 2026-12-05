import api from '../api';
const BASE = '/shipmaxx';

const shipmaxxCacheMap = new Map();
const inFlightMap = new Map();
const SHIPMAXX_SWR_PREFIX = 'shipmaxx_swr_';

function readStorage(key) {
  try {
    const raw = sessionStorage.getItem(SHIPMAXX_SWR_PREFIX + key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function writeStorage(key, data, timestamp) {
  try {
    sessionStorage.setItem(SHIPMAXX_SWR_PREFIX + key, JSON.stringify({ data, timestamp }));
  } catch (_) {
    try {
      Object.keys(sessionStorage).forEach(k => {
        if (k.startsWith(SHIPMAXX_SWR_PREFIX)) sessionStorage.removeItem(k);
      });
      sessionStorage.setItem(SHIPMAXX_SWR_PREFIX + key, JSON.stringify({ data, timestamp }));
    } catch (__) {}
  }
}

export const clearShipmaxxCache = () => {
  shipmaxxCacheMap.clear();
  inFlightMap.clear();
  try {
    Object.keys(sessionStorage).forEach(k => {
      if (k.startsWith(SHIPMAXX_SWR_PREFIX)) sessionStorage.removeItem(k);
    });
  } catch (_) {}
};

function cachedShipmaxxGet(url, params = {}, options = {}) {
  const { bypass = false, ttl = 60000, staleTime = 20000 } = options;
  const queryString = new URLSearchParams(params).toString();
  const cacheKey = queryString ? `${url}?${queryString}` : url;
  const now = Date.now();

  let cached = shipmaxxCacheMap.get(cacheKey);
  if (!cached) {
    const stored = readStorage(cacheKey);
    if (stored) {
      cached = stored;
      shipmaxxCacheMap.set(cacheKey, stored);
    }
  }

  if (!bypass && cached && (now - cached.timestamp < ttl)) {
    if (now - cached.timestamp > staleTime && !inFlightMap.has(cacheKey)) {
      const bgPromise = api.get(url, { params })
        .then(r => {
          shipmaxxCacheMap.set(cacheKey, { data: r.data, timestamp: Date.now() });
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
      shipmaxxCacheMap.set(cacheKey, { data: r.data, timestamp: Date.now() });
      writeStorage(cacheKey, r.data, Date.now());
      return r;
    })
    .finally(() => inFlightMap.delete(cacheKey));

  inFlightMap.set(cacheKey, promise);
  return promise;
}

// ── Auth ──────────────────────────────────────────────────────────────────────
export const login = (email, password, api_key, base_url) => api.post(`${BASE}/auth/login`, { email, password, api_key, base_url });

// ── Orders ────────────────────────────────────────────────────────────────────
export const getOrders          = (params, refresh = false) => cachedShipmaxxGet(`${BASE}/orders`, params, { bypass: refresh });
export const getOrder           = (order_id)       => api.get(`${BASE}/orders/${order_id}`);
export const createOrder        = (body)           => { clearShipmaxxCache(); return api.post(`${BASE}/orders/create`, body); };
export const updateOrder        = (order_id, body) => { clearShipmaxxCache(); return api.put(`${BASE}/orders/${order_id}`, body); };
export const getDeliveredOrders = (params, refresh = false) => cachedShipmaxxGet(`${BASE}/orders/delivered`, params, { bypass: refresh });
export const getDeliveredOrdersFromSchema  = (params, refresh = false) => cachedShipmaxxGet(`${BASE}/orders/delivered-schema`, params, { bypass: refresh });
export const getInTransitOrdersFromSchema  = (params, refresh = false) => cachedShipmaxxGet(`${BASE}/orders/in-transit-schema`, params, { bypass: refresh });
export const searchOrderByPhone = (phone)          => api.get(`${BASE}/orders/search-by-phone`, { params: { phone } });
export const getNextBillSeq     = ()               => api.get(`${BASE}/orders/next-bill-seq`);
export const createManualBill   = (body)           => api.post(`${BASE}/orders/manual-bill`, body);
export const updateManualBill   = (id, body)       => api.put(`${BASE}/orders/manual-bill/${id}`, body);
export const deleteOrder        = (id)             => api.delete(`${BASE}/orders/${id}`);

export const createShipment = (body) => api.post(`${BASE}/shipping/create-shipment`, body);
export const trackShipment  = (awb)  => api.get(`${BASE}/shipping/track-shipment`, { params: { awb } });
export const generateLabel  = (awb)  => api.get(`${BASE}/shipping/generate-label`, { params: { awb }, responseType: 'blob' });
export const downloadLabel  = (awb)  => api.get(`${BASE}/shipping/download-label`, { params: { awb }, responseType: 'blob' });
export const getManifest    = (awb)  => api.get(`${BASE}/shipping/manifest/${awb}`, { responseType: 'blob' });
export const cancelShipment = (body) => api.post(`${BASE}/shipping/cancel-shipment`, body);
export const checkServiceability = (body) => api.post(`${BASE}/shipping/serviceability`, body);
export const getShipments   = (params) => api.get(`${BASE}/shipping/shipments`, { params });
export const getShipmentById = (shipment_id) => api.get(`${BASE}/shipping/shipments/${shipment_id}`);

// ── Warehouses ────────────────────────────────────────────────────────────────
export const getWarehouses   = (params) => api.get(`${BASE}/warehouses`, { params });
export const createWarehouse = (body)   => api.post(`${BASE}/warehouses/create`, body);

// ── Invoice ───────────────────────────────────────────────────────────────────
export const getInvoice = (order_id) => api.get(`${BASE}/invoice/${order_id}`, { responseType: 'blob' });

// ── NDR & NDR Notes ───────────────────────────────────────────────────────────
export const getNdrStats   = (params, refresh = false) => cachedShipmaxxGet(`${BASE}/ndr/stats`, params, { bypass: refresh });
export const getNdrList    = (params, refresh = false) => cachedShipmaxxGet(`${BASE}/ndr`, params, { bypass: refresh });
export const ndrAction     = (ndr_id, body) => { clearShipmaxxCache(); return api.post(`${BASE}/ndr/${ndr_id}/action`, body); };
export const ndrBulkAction = (body)   => { clearShipmaxxCache(); return api.post(`${BASE}/ndr/bulk-action`, body); };

export const getNdrNotes   = (params)   => api.get(`${BASE}/ndr/notes`, { params });
export const createNdrNote = (body)     => api.post(`${BASE}/ndr/notes`, body);
export const updateNdrNote = (id, body) => api.put(`${BASE}/ndr/notes/${id}`, body);
export const deleteNdrNote = (id)       => api.delete(`${BASE}/ndr/notes/${id}`);

// ── Stats & Board ─────────────────────────────────────────────────────────────
export const getDeliveredStats = (params, refresh = false) => cachedShipmaxxGet(`${BASE}/orders/stats`, params, { bypass: refresh });
export const getStatusOrders   = (params, refresh = false) => cachedShipmaxxGet(`${BASE}/orders/status`, params, { bypass: refresh });

// ── Sync & Import ─────────────────────────────────────────────────────────────
export const syncShipmaxx  = ()          => api.post(`${BASE}/orders/sync`, {}, { timeout: 5 * 60 * 1000 });
export const importByIds   = (order_ids) => api.post(`${BASE}/orders/import-by-ids`, { order_ids });

// ── Order Notes ───────────────────────────────────────────────────────────────
export const saveOrderNote = (id, text, type = 'general', section = '') => api.post(`${BASE}/orders/${id}/notes`, { text, type, section });
export const getOrderActivity = (id) => api.get(`${BASE}/orders/${id}/activity`);
export const updateOrderContact = (id, body) => api.patch(`${BASE}/orders/${id}/contact`, body);
export const updateDeliveredDate = (id, delivered_at) => api.patch(`${BASE}/orders/${id}/delivered-date`, { delivered_at });

// ── Follow-ups ────────────────────────────────────────────────────────────────
export const getOrdersWithFollowUps  = (params) => api.get(`${BASE}/orders/with-followups`, { params });
export const getCompletedFollowUps   = (params) => api.get(`${BASE}/orders/completed-followups`, { params });
export const completeFollowUp        = (id, body) => api.post(`${BASE}/orders/${id}/complete-followup`, body);
export const addFollowUp             = (id, body) => api.post(`${BASE}/orders/${id}/follow-up`, body);
export const setNextFollowUp         = (id, body) => api.patch(`${BASE}/orders/${id}/next-follow-up`, body);
export const updateFollowupRelief    = (id, body) => api.patch(`${BASE}/orders/${id}/followup-relief`, body);
export const createManualFollowup    = (body)     => api.post(`${BASE}/orders/manual-followup`, body);

// ── Verification ──────────────────────────────────────────────────────────────
export const sendToVerification = (id, body = {}) => api.post(`${BASE}/orders/${id}/send-to-verification`, body);

export const toggleNotInterested = (id, not_interested = true, reason = '') => api.patch(`${BASE}/orders/${id}/not-interested`, { not_interested, reason });

// ── Weight Disputes ───────────────────────────────────────────────────────────
export const getWeightDisputes        = (params)       => api.get(`${BASE}/weight-disputes`, { params });
export const getWeightDisputeHistory  = (id)           => api.get(`${BASE}/weight-disputes/${id}/history`);
export const acceptWeightDispute      = (id)           => api.post(`${BASE}/weight-disputes/${id}/accept`);
export const rejectWeightDispute      = (id, data)     => api.post(`${BASE}/weight-disputes/${id}/reject`, data);

