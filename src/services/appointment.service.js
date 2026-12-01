import API from '../api';

const apptCacheMap = new Map();
const inFlightMap = new Map();
const APPT_SWR_PREFIX = 'appt_swr_';

function readStorage(key) {
  try {
    const raw = sessionStorage.getItem(APPT_SWR_PREFIX + key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function writeStorage(key, data, timestamp) {
  try {
    sessionStorage.setItem(APPT_SWR_PREFIX + key, JSON.stringify({ data, timestamp }));
  } catch (_) {
    try {
      Object.keys(sessionStorage).forEach(k => {
        if (k.startsWith(APPT_SWR_PREFIX)) sessionStorage.removeItem(k);
      });
      sessionStorage.setItem(APPT_SWR_PREFIX + key, JSON.stringify({ data, timestamp }));
    } catch (__) {}
  }
}

export const clearAppointmentCache = () => {
  apptCacheMap.clear();
  inFlightMap.clear();
  try {
    Object.keys(sessionStorage).forEach(k => {
      if (k.startsWith(APPT_SWR_PREFIX)) sessionStorage.removeItem(k);
    });
  } catch (_) {}
};

export const getCachedAppointments = (params = {}) => {
  const cleanParams = {};
  if (params && typeof params === 'object') {
    Object.keys(params).forEach(k => {
      if (params[k] !== undefined && params[k] !== null && params[k] !== '') cleanParams[k] = params[k];
    });
  }
  const queryString = new URLSearchParams(cleanParams).toString();
  const cacheKey = queryString ? `/appointments?${queryString}` : '/appointments';
  const mem = apptCacheMap.get(cacheKey);
  if (mem) return mem.data;
  const stored = readStorage(cacheKey);
  if (stored) {
    apptCacheMap.set(cacheKey, stored);
    return stored.data;
  }
  return null;
};

export const getAppointments = async (params = {}, refresh = false) => {
  const queryString = new URLSearchParams(params).toString();
  const cacheKey = queryString ? `/appointments?${queryString}` : '/appointments';
  const now = Date.now();

  let cached = apptCacheMap.get(cacheKey);
  if (!cached) {
    const stored = readStorage(cacheKey);
    if (stored) {
      cached = stored;
      apptCacheMap.set(cacheKey, stored);
    }
  }

  if (!refresh && cached && (now - cached.timestamp < 60000)) {
    if (now - cached.timestamp > 15000 && !inFlightMap.has(cacheKey)) {
      const bg = API.get('/appointments', { params })
        .then(r => {
          apptCacheMap.set(cacheKey, { data: r.data.data, timestamp: Date.now() });
          writeStorage(cacheKey, r.data.data, Date.now());
          return r.data.data;
        })
        .catch(() => {})
        .finally(() => inFlightMap.delete(cacheKey));
      inFlightMap.set(cacheKey, bg);
    }
    return cached.data;
  }

  if (!refresh && inFlightMap.has(cacheKey)) {
    return inFlightMap.get(cacheKey);
  }

  const p = API.get('/appointments', { params })
    .then(r => {
      apptCacheMap.set(cacheKey, { data: r.data.data, timestamp: Date.now() });
      writeStorage(cacheKey, r.data.data, Date.now());
      return r.data.data;
    })
    .finally(() => inFlightMap.delete(cacheKey));

  inFlightMap.set(cacheKey, p);
  return p;
};

export const createAppointment = async (body) => {
  clearAppointmentCache();
  const { data } = await API.post('/appointments', body);
  return data.data;
};

export const updateAppointment = async (id, body) => {
  clearAppointmentCache();
  const { data } = await API.patch(`/appointments/${id}`, body);
  return data.data;
};

export const deleteAppointment = async (id) => {
  clearAppointmentCache();
  await API.delete(`/appointments/${id}`);
};

export const getAvailability = async (date, timeSlot) => {
  const { data } = await API.get('/appointments/availability', { params: { date, timeSlot } });
  return data.data;
};

export const getBookedSlots = async (date, doctorName) => {
  const { data } = await API.get('/appointments/booked-slots', { params: { date, doctorName } });
  return data.data;
};

export const addFieldNote = async (id, text) => {
  const { data } = await API.post(`/appointments/${id}/field-notes`, { text });
  return data.data;
};

export const searchByPhone = async (phone) => {
  const clean = phone.replace(/\D/g, '');
  let result = null;

  // 1. Search leads
  try {
    const { data } = await API.get('/leads/search-phone', { params: { phone: clean } });
    const leads = data?.data || [];
    if (leads.length) {
      const l = leads[0];
      result = {
        patientName: l.name || '',
        email: l.email || '',
        address: l.address || '',
        houseNo: l.houseNo || '',
        cityVillage: l.cityVillage || '',
        postOffice: l.postOffice || '',
        landmark: l.landmark || '',
        district: l.district || '',
        state: l.state || '',
        pincode: l.pincode || '',
        problem: l.problem || '',
        age: l.age || '',
        weight: l.weight || '',
        patientType: 'old',
      };
    }
  } catch (e) { console.warn('lead search failed', e?.message); }

  // 2. Search previous appointments (merge missing fields)
  if (!result || !result.cityVillage || !result.age || !result.weight) {
    try {
      const { data } = await API.get('/appointments', { params: { search: clean, limit: 5 } });
      const appts = data?.data?.appointments || [];
      if (appts.length) {
        const a = appts[0];
        result = {
          patientName: result?.patientName || a.patientName || '',
          email: result?.email || a.email || '',
          address: result?.address || a.address || '',
          houseNo: result?.houseNo || a.houseNo || '',
          cityVillage: result?.cityVillage || a.cityVillage || '',
          postOffice: result?.postOffice || a.postOffice || '',
          landmark: result?.landmark || a.landmark || '',
          district: result?.district || a.district || '',
          state: result?.state || a.state || '',
          pincode: result?.pincode || a.pincode || '',
          problem: result?.problem || a.problem || '',
          age: result?.age || a.age || '',
          weight: result?.weight || a.weight || '',
          medicineDeliveryDate: a.medicineDeliveryDate ? new Date(a.medicineDeliveryDate).toISOString().split('T')[0] : '',
          patientType: 'old',
        };
      }
    } catch (e) { console.warn('appointment search failed', e?.message); }
  }

  // 3. Search Shiprocket orders (always run to get medicineDeliveryDate + fill missing address)
  try {
    const { data } = await API.get('/shiprocket/orders/search-by-phone', { params: { phone: clean } });
    if (data?.data) {
      const o = data.data;
      const deliveryDate = o.deliveredAt ? new Date(o.deliveredAt).toISOString().split('T')[0] : '';
      result = {
        patientName: result?.patientName || o.patientName || '',
        email: result?.email || o.email || '',
        address: result?.address || o.address || '',
        houseNo: result?.houseNo || o.houseNo || '',
        cityVillage: result?.cityVillage || o.city || '',
        postOffice: result?.postOffice || o.postOffice || '',
        landmark: result?.landmark || o.landmark || '',
        district: result?.district || o.district || '',
        state: result?.state || o.state || '',
        pincode: result?.pincode || String(o.pincode || ''),
        problem: result?.problem || '',
        age: result?.age || o.age || '',
        weight: result?.weight || o.weight || '',
        medicineDeliveryDate: result?.medicineDeliveryDate || deliveryDate,
        patientType: 'old',
      };
    }
  } catch (e) { console.warn('shiprocket search failed', e?.message); }

  return result;
};
