import API from '../api';

const usersCache = new Map();
const USER_SWR_PREFIX = 'users_swr_';

function readStorage(key) {
  try {
    const raw = sessionStorage.getItem(USER_SWR_PREFIX + key);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function writeStorage(key, data, timestamp) {
  try {
    sessionStorage.setItem(USER_SWR_PREFIX + key, JSON.stringify({ data, timestamp }));
  } catch (_) {}
}

export const clearUsersCache = () => {
  usersCache.clear();
  try {
    Object.keys(sessionStorage).forEach(k => {
      if (k.startsWith(USER_SWR_PREFIX)) sessionStorage.removeItem(k);
    });
  } catch (_) {}
};

export const getCachedUsers = (params = {}) => {
  const key = JSON.stringify(params);
  const mem = usersCache.get(key);
  if (mem) return mem.data;
  const stored = readStorage(key);
  if (stored) {
    usersCache.set(key, stored);
    return stored.data;
  }
  return null;
};

export const getUsers = (params = {}, refresh = false) => {
  const key = JSON.stringify(params);
  const now = Date.now();
  let cached = usersCache.get(key);
  if (!cached) {
    const stored = readStorage(key);
    if (stored) {
      cached = stored;
      usersCache.set(key, stored);
    }
  }
  if (!refresh && cached && (now - cached.timestamp < 120000)) {
    return Promise.resolve(cached.data);
  }
  return API.get('/users', { params }).then(r => {
    const data = r.data.data;
    usersCache.set(key, { data, timestamp: Date.now() });
    writeStorage(key, data, Date.now());
    return data;
  });
};

export const createUser = (data) => {
  clearUsersCache();
  return API.post('/users', data).then(r => r.data.data);
};

export const updateUser = (id, data) => {
  clearUsersCache();
  return API.patch(`/users/${id}`, data).then(r => r.data.data);
};

export const deleteUser = (id) => {
  clearUsersCache();
  return API.delete(`/users/${id}`);
};

export const getStaffShipmentCounts = () => API.get('/users/stats/shipment-counts').then(r => r.data.data);
