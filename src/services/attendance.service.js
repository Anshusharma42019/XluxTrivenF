import API from '../api';

let todayStatusCache = null;
let todayStatusTimestamp = 0;

const attCacheMap = new Map();
const inFlightMap = new Map();
const ATT_SWR_PREFIX = 'att_swr_';

function readStorage(key) {
  try {
    const raw = sessionStorage.getItem(ATT_SWR_PREFIX + key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function writeStorage(key, data, timestamp) {
  try {
    sessionStorage.setItem(ATT_SWR_PREFIX + key, JSON.stringify({ data, timestamp }));
  } catch (_) {
    try {
      Object.keys(sessionStorage).forEach(k => {
        if (k.startsWith(ATT_SWR_PREFIX)) sessionStorage.removeItem(k);
      });
      sessionStorage.setItem(ATT_SWR_PREFIX + key, JSON.stringify({ data, timestamp }));
    } catch (__) {}
  }
}

export const clearAttendanceCache = () => {
  todayStatusCache = null;
  attCacheMap.clear();
  inFlightMap.clear();
  try {
    Object.keys(sessionStorage).forEach(k => {
      if (k.startsWith(ATT_SWR_PREFIX)) sessionStorage.removeItem(k);
    });
  } catch (_) {}
};

function buildCacheKey(url, params = {}) {
  const clean = {};
  if (params && typeof params === 'object') {
    Object.keys(params).sort().forEach(k => {
      if (params[k] !== undefined && params[k] !== null && params[k] !== '') clean[k] = params[k];
    });
  }
  const qs = new URLSearchParams(clean).toString();
  return qs ? `${url}?${qs}` : url;
}

export const getCachedAttendanceItem = (url, params = {}) => {
  const cacheKey = buildCacheKey(url, params);
  const mem = attCacheMap.get(cacheKey);
  if (mem) return mem.data;
  const stored = readStorage(cacheKey);
  if (stored) {
    attCacheMap.set(cacheKey, stored);
    return stored.data;
  }
  return null;
};

function cachedAttGet(url, params = {}, options = {}) {
  const { bypass = false, ttl = 120000, staleTime = 20000 } = options;
  const cacheKey = buildCacheKey(url, params);
  const now = Date.now();

  let cached = attCacheMap.get(cacheKey);
  if (!cached) {
    const stored = readStorage(cacheKey);
    if (stored) {
      cached = stored;
      attCacheMap.set(cacheKey, stored);
    }
  }

  if (!bypass && cached && (now - cached.timestamp < ttl)) {
    if (now - cached.timestamp > staleTime && !inFlightMap.has(cacheKey)) {
      const bg = API.get(url, { params })
        .then(r => {
          attCacheMap.set(cacheKey, { data: r.data.data, timestamp: Date.now() });
          writeStorage(cacheKey, r.data.data, Date.now());
          return r.data.data;
        })
        .catch(() => {})
        .finally(() => inFlightMap.delete(cacheKey));
      inFlightMap.set(cacheKey, bg);
    }
    return Promise.resolve(cached.data);
  }

  if (!bypass && inFlightMap.has(cacheKey)) {
    return inFlightMap.get(cacheKey);
  }

  const p = API.get(url, { params })
    .then(r => {
      attCacheMap.set(cacheKey, { data: r.data.data, timestamp: Date.now() });
      writeStorage(cacheKey, r.data.data, Date.now());
      return r.data.data;
    })
    .finally(() => inFlightMap.delete(cacheKey));

  inFlightMap.set(cacheKey, p);
  return p;
}

export const checkIn = (data = {}) => {
  clearAttendanceCache();
  return API.post('/attendance/check-in', data).then(r => {
    todayStatusCache = r.data.data;
    todayStatusTimestamp = Date.now();
    return r.data.data;
  });
};

export const checkOut = (data = {}) => {
  clearAttendanceCache();
  return API.post('/attendance/check-out', data).then(r => {
    todayStatusCache = r.data.data;
    todayStatusTimestamp = Date.now();
    return r.data.data;
  });
};

export const getTodayStatus = (refresh = false) => {
  const now = Date.now();
  if (!refresh && todayStatusCache && (now - todayStatusTimestamp < 45000)) {
    return Promise.resolve(todayStatusCache);
  }
  return API.get('/attendance/today').then(r => {
    todayStatusCache = r.data.data;
    todayStatusTimestamp = Date.now();
    return r.data.data;
  });
};

export const getMyAttendance = (params, refresh = false) => cachedAttGet('/attendance/me', params, { bypass: refresh });
export const getAllAttendance = (params, refresh = false) => cachedAttGet('/attendance', params, { bypass: refresh });
export const updateAttendance = (id, data) => {
  clearAttendanceCache();
  return API.patch(`/attendance/${id}`, data).then(r => r.data.data);
};
export const fetchAllStaffCommissions = (month, year, refresh = false) =>
  cachedAttGet('/dashboard/all-staff-commissions', { month, year }, { bypass: refresh, ttl: 300000, staleTime: 60000 });
export const saveCommissionOverride = (data) => {
  clearAttendanceCache();
  return API.post('/dashboard/save-commission-override', data).then(r => r.data.data);
};
