import API from '../api';

const taskCacheMap = new Map();
const inFlightMap = new Map();
const TASK_SWR_PREFIX = 'task_swr_';

function readStorage(key) {
  try {
    const raw = sessionStorage.getItem(TASK_SWR_PREFIX + key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function writeStorage(key, data, timestamp) {
  try {
    sessionStorage.setItem(TASK_SWR_PREFIX + key, JSON.stringify({ data, timestamp }));
  } catch (_) {
    try {
      Object.keys(sessionStorage).forEach(k => {
        if (k.startsWith(TASK_SWR_PREFIX)) sessionStorage.removeItem(k);
      });
      sessionStorage.setItem(TASK_SWR_PREFIX + key, JSON.stringify({ data, timestamp }));
    } catch (__) {}
  }
}

export const clearTaskCache = () => {
  taskCacheMap.clear();
  inFlightMap.clear();
  try {
    Object.keys(sessionStorage).forEach(k => {
      if (k.startsWith(TASK_SWR_PREFIX)) sessionStorage.removeItem(k);
    });
  } catch (_) {}
};

function cachedTaskGet(url, params = {}, options = {}) {
  const { bypass = false, ttl = 60000, staleTime = 15000 } = options;
  const cleanParams = {};
  if (params && typeof params === 'object') {
    Object.keys(params).forEach(k => {
      if (params[k] !== undefined && params[k] !== null && params[k] !== '') cleanParams[k] = params[k];
    });
  }
  const queryString = new URLSearchParams(cleanParams).toString();
  const cacheKey = queryString ? `${url}?${queryString}` : url;
  const now = Date.now();

  let cached = taskCacheMap.get(cacheKey);
  if (!cached) {
    const stored = readStorage(cacheKey);
    if (stored) {
      cached = stored;
      taskCacheMap.set(cacheKey, stored);
    }
  }

  // Instant SWR return (<0.05ms)
  if (!bypass && cached && (now - cached.timestamp < ttl)) {
    if (now - cached.timestamp > staleTime && !inFlightMap.has(cacheKey)) {
      const bgPromise = API.get(url, { params: cleanParams })
        .then(r => {
          const freshData = r.data.data;
          taskCacheMap.set(cacheKey, { data: freshData, timestamp: Date.now() });
          writeStorage(cacheKey, freshData, Date.now());
          return freshData;
        })
        .catch(() => {})
        .finally(() => inFlightMap.delete(cacheKey));
      inFlightMap.set(cacheKey, bgPromise);
    }
    return Promise.resolve(cached.data);
  }

  if (!bypass && inFlightMap.has(cacheKey)) {
    return inFlightMap.get(cacheKey);
  }

  const promise = API.get(url, { params })
    .then(r => {
      const data = r.data.data;
      taskCacheMap.set(cacheKey, { data, timestamp: Date.now() });
      writeStorage(cacheKey, data, Date.now());
      return data;
    })
    .finally(() => inFlightMap.delete(cacheKey));

  inFlightMap.set(cacheKey, promise);
  return promise;
}

export const getTasks = (params, refresh = false) => cachedTaskGet('/tasks', params, { bypass: refresh });
export const getTask = (id) => API.get(`/tasks/${id}`).then(r => r.data.data);
export const getTaskByLead = (leadId) => API.get(`/tasks/by-lead/${leadId}`).then(r => r.data.data);
export const getDailyTasks = (params, refresh = false) => cachedTaskGet('/tasks/daily', params, { bypass: refresh });
export const createTask = (data) => { clearTaskCache(); return API.post('/tasks', data).then(r => r.data.data); };
export const updateTask = (id, data) => { clearTaskCache(); return API.patch(`/tasks/${id}`, data).then(r => r.data.data); };
export const deleteTask = (id) => { clearTaskCache(); return API.delete(`/tasks/${id}`); };
export const addTaskNote = (id, text) => API.post(`/tasks/${id}/notes`, { text }).then(r => r.data.data);

export const getCnpRecords = (params, refresh = false) => cachedTaskGet('/cnp', params, { bypass: refresh });
export const getCnpButtonReplies = (params, refresh = false) => cachedTaskGet('/cnp/button-replies', params, { bypass: refresh });
export const incrementCnpCount = (id) => { clearTaskCache(); return API.patch(`/cnp/${id}/increment`).then(r => r.data.data); };
export const deleteCnpRecord = (id) => { clearTaskCache(); return API.delete(`/cnp/${id}`); };

export const getCachedTaskItem = (url, params = {}) => {
  const cleanParams = {};
  if (params && typeof params === 'object') {
    Object.keys(params).forEach(k => {
      if (params[k] !== undefined && params[k] !== null && params[k] !== '') cleanParams[k] = params[k];
    });
  }
  const queryString = new URLSearchParams(cleanParams).toString();
  const cacheKey = queryString ? `${url}?${queryString}` : url;
  const mem = taskCacheMap.get(cacheKey);
  if (mem) return mem.data;
  const stored = readStorage(cacheKey);
  if (stored) {
    taskCacheMap.set(cacheKey, stored);
    return stored.data;
  }
  return null;
};

export const getVerificationRecords = (params, refresh = false) => cachedTaskGet('/verification', params, { bypass: refresh });
export const getOnHoldVerificationRecords = (params, refresh = false) => cachedTaskGet('/verification/on-hold', params, { bypass: refresh });
export const syncVerificationRecords = () => API.post('/verification/sync').then(r => {
  if (r.data?.synced > 0 || r.data?.data?.synced > 0) clearTaskCache();
  return r.data;
});
export const updateVerificationStatus = (id, status, onHoldUntil, onHoldReason) => { clearTaskCache(); return API.patch(`/verification/${id}`, { status, ...(onHoldUntil && { onHoldUntil }), ...(onHoldReason && { onHoldReason }) }).then(r => r.data.data); };
export const updateVerificationRecord = (id, data) => { clearTaskCache(); return API.patch(`/verification/${id}`, data).then(r => r.data.data); };
export const deleteVerificationRecord = (id) => { clearTaskCache(); return API.delete(`/verification/${id}`); };
export const addVerificationNote = (id, text) => API.post(`/verification/${id}/notes`, { text }).then(r => r.data.data);

export const getReadyToShipments = (params, refresh = false) => cachedTaskGet('/ready-to-shipment', params, { bypass: refresh });
export const getReadyToShipmentStats = (params, refresh = false) => cachedTaskGet('/ready-to-shipment/stats', params, { bypass: refresh });
