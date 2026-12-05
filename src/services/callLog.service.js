import API from '../api';

const callCacheMap = new Map();
const inFlightMap = new Map();
const CALL_SWR_PREFIX = 'call_swr_';

function readStorage(key) {
  try {
    const raw = sessionStorage.getItem(CALL_SWR_PREFIX + key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function writeStorage(key, data, timestamp) {
  try {
    sessionStorage.setItem(CALL_SWR_PREFIX + key, JSON.stringify({ data, timestamp }));
  } catch (_) {
    try {
      Object.keys(sessionStorage).forEach(k => {
        if (k.startsWith(CALL_SWR_PREFIX)) sessionStorage.removeItem(k);
      });
      sessionStorage.setItem(CALL_SWR_PREFIX + key, JSON.stringify({ data, timestamp }));
    } catch (__) {}
  }
}

export const clearCallLogCache = () => {
  callCacheMap.clear();
  inFlightMap.clear();
  try {
    Object.keys(sessionStorage).forEach(k => {
      if (k.startsWith(CALL_SWR_PREFIX)) sessionStorage.removeItem(k);
    });
  } catch (_) {}
};

function cachedCallGet(url, params = {}, options = {}) {
  const { bypass = false, ttl = 60000, staleTime = 15000 } = options;
  const cleanParams = {};
  if (params && typeof params === 'object') {
    Object.keys(params).forEach(k => {
      if (params[k] !== undefined && params[k] !== null && params[k] !== '' && params[k] !== 'undefined' && params[k] !== 'null') {
        cleanParams[k] = params[k];
      }
    });
  }
  const queryString = new URLSearchParams(cleanParams).toString();
  const cacheKey = queryString ? `${url}?${queryString}` : url;
  const now = Date.now();

  let cached = callCacheMap.get(cacheKey);
  if (!cached) {
    const stored = readStorage(cacheKey);
    if (stored) {
      cached = stored;
      callCacheMap.set(cacheKey, stored);
    }
  }

  if (!bypass && cached && (now - cached.timestamp < ttl)) {
    if (now - cached.timestamp > staleTime && !inFlightMap.has(cacheKey)) {
      const bgPromise = API.get(url, { params: cleanParams })
        .then(r => {
          callCacheMap.set(cacheKey, { data: r.data, timestamp: Date.now() });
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

  const promise = API.get(url, { params: cleanParams })
    .then(r => {
      callCacheMap.set(cacheKey, { data: r.data, timestamp: Date.now() });
      writeStorage(cacheKey, r.data, Date.now());
      return r;
    })
    .finally(() => inFlightMap.delete(cacheKey));

  inFlightMap.set(cacheKey, promise);
  return promise;
}

export const syncCallLogs = (logs) => {
  clearCallLogCache();
  return API.post('/call-logs/sync', { logs });
};

export const getCallingStats = (params, refresh = false) => {
  return cachedCallGet('/call-logs/stats', params, { bypass: refresh });
};

export const getCallLogs = (params, refresh = false) => {
  return cachedCallGet('/call-logs', params, { bypass: refresh });
};

export const getLeadCallingHistory = (phone) => {
  return API.get(`/call-logs/lead/${phone}`);
};

export const getPendingMissedCalls = (params, refresh = false) => {
  return cachedCallGet('/call-logs/missed', params, { bypass: refresh });
};

export const resolveMissedCall = async (id) => {
  const res = await API.patch(`/call-logs/missed/${id}/resolve`);
  clearCallLogCache();
  return res;
};
