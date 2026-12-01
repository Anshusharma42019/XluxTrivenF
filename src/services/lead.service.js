import API from '../api';

const leadCacheMap = new Map();
const inFlightMap = new Map();
const LEAD_SWR_PREFIX = 'leads_swr_';

function readStorage(key) {
  try {
    const raw = sessionStorage.getItem(LEAD_SWR_PREFIX + key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function writeStorage(key, data, timestamp) {
  try {
    sessionStorage.setItem(LEAD_SWR_PREFIX + key, JSON.stringify({ data, timestamp }));
  } catch (_) {
    try {
      Object.keys(sessionStorage).forEach(k => {
        if (k.startsWith(LEAD_SWR_PREFIX)) sessionStorage.removeItem(k);
      });
      sessionStorage.setItem(LEAD_SWR_PREFIX + key, JSON.stringify({ data, timestamp }));
    } catch (__) {}
  }
}

export const clearLeadCache = () => {
  leadCacheMap.clear();
  inFlightMap.clear();
  try {
    Object.keys(sessionStorage).forEach(k => {
      if (k.startsWith(LEAD_SWR_PREFIX)) sessionStorage.removeItem(k);
    });
  } catch (_) {}
};

export const getCachedLeads = (params = {}) => {
  const cleanParams = {};
  Object.keys(params).forEach(k => {
    if (params[k] !== undefined && params[k] !== null && params[k] !== '') cleanParams[k] = params[k];
  });
  const queryString = new URLSearchParams(cleanParams).toString();
  const cacheKey = queryString ? `/leads?${queryString}` : '/leads';
  const mem = leadCacheMap.get(cacheKey);
  if (mem) return mem.data;
  const stored = readStorage(cacheKey);
  if (stored) {
    leadCacheMap.set(cacheKey, stored);
    return stored.data;
  }
  return null;
};

export const getLeads = (params = {}, options = {}) => {
  const { bypass = false, ttl = 60000, staleTime = 15000 } = options;
  const queryString = new URLSearchParams(params).toString();
  const cacheKey = queryString ? `/leads?${queryString}` : '/leads';
  const now = Date.now();

  let cached = leadCacheMap.get(cacheKey);
  if (!cached) {
    const stored = readStorage(cacheKey);
    if (stored) {
      cached = stored;
      leadCacheMap.set(cacheKey, stored);
    }
  }

  // Instant SWR return (<0.05ms)
  if (!bypass && cached && (now - cached.timestamp < ttl)) {
    if (now - cached.timestamp > staleTime && !inFlightMap.has(cacheKey)) {
      const bgPromise = API.get('/leads', { params })
        .then(r => {
          const freshData = r.data.data;
          leadCacheMap.set(cacheKey, { data: freshData, timestamp: Date.now() });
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

  const promise = API.get('/leads', { params })
    .then(r => {
      const data = r.data.data;
      leadCacheMap.set(cacheKey, { data, timestamp: Date.now() });
      writeStorage(cacheKey, data, Date.now());
      return data;
    })
    .finally(() => inFlightMap.delete(cacheKey));

  inFlightMap.set(cacheKey, promise);
  return promise;
};
export const exportLeads = (params) => API.get('/leads/export', { params }).then(r => r.data.data);
export const getLead = (id) => API.get(`/leads/${id}`).then(r => r.data.data);
export const createLead = (data) => { clearLeadCache(); return API.post('/leads', data).then(r => r.data.data); };
export const updateLead = (id, data) => { clearLeadCache(); return API.patch(`/leads/${id}`, data).then(r => r.data.data); };
export const deleteLead = (id) => { clearLeadCache(); return API.delete(`/leads/${id}`); };
export const assignLead = (id, assignedTo) => { clearLeadCache(); return API.patch(`/leads/${id}/assign`, { assignedTo }).then(r => r.data.data); };
export const addLeadNote = (id, text) => API.post(`/leads/${id}/notes`, { text }).then(r => r.data.data);
export const deleteLeadNote = (id, noteId) => API.delete(`/leads/${id}/notes/${noteId}`).then(r => r.data.data);
export const markCNP = (id) => { clearLeadCache(); return API.patch(`/leads/${id}/cnp`).then(r => r.data.data); };
export const unmarkCNP = (id) => { clearLeadCache(); return API.patch(`/leads/${id}/uncnp`).then(r => r.data.data); };
export const searchByPhone = (phone) => API.get('/leads/search-phone', { params: { phone } }).then(r => r.data.data);
export const globalSearch = (q) => API.get('/search', { params: { q } }).then(r => r.data.data);
export const createCallAgain = (leadId, notes) => { clearLeadCache(); return API.post('/call-again', { leadId, notes }).then(r => r.data.data); };
export const getCachedCallAgains = (params = {}) => {
  const cleanParams = {};
  if (params && typeof params === 'object') {
    Object.keys(params).forEach(k => {
      if (params[k] !== undefined && params[k] !== null && params[k] !== '') cleanParams[k] = params[k];
    });
  }
  const queryString = new URLSearchParams(cleanParams).toString();
  const cacheKey = queryString ? `/call-again?${queryString}` : '/call-again';
  const mem = leadCacheMap.get(cacheKey);
  if (mem) return mem.data;
  const stored = readStorage(cacheKey);
  if (stored) {
    leadCacheMap.set(cacheKey, stored);
    return stored.data;
  }
  return null;
};
export const getCallAgains = (params = {}, refresh = false) => {
  const cleanParams = {};
  if (params && typeof params === 'object') {
    Object.keys(params).forEach(k => {
      if (params[k] !== undefined && params[k] !== null && params[k] !== '') cleanParams[k] = params[k];
    });
  }
  const queryString = new URLSearchParams(cleanParams).toString();
  const cacheKey = queryString ? `/call-again?${queryString}` : '/call-again';
  const now = Date.now();
  let cached = leadCacheMap.get(cacheKey);
  if (!cached) {
    const stored = readStorage(cacheKey);
    if (stored) { cached = stored; leadCacheMap.set(cacheKey, stored); }
  }
  if (!refresh && cached && (now - cached.timestamp < 60000)) {
    if (now - cached.timestamp > 15000 && !inFlightMap.has(cacheKey)) {
      const bg = API.get('/call-again', { params: cleanParams }).then(r => {
        const d = r.data.data;
        leadCacheMap.set(cacheKey, { data: d, timestamp: Date.now() });
        writeStorage(cacheKey, d, Date.now());
        return d;
      }).catch(() => {}).finally(() => inFlightMap.delete(cacheKey));
      inFlightMap.set(cacheKey, bg);
    }
    return Promise.resolve(cached.data);
  }
  if (!refresh && inFlightMap.has(cacheKey)) return inFlightMap.get(cacheKey);
  const p = API.get('/call-again', { params: cleanParams }).then(r => {
    const d = r.data.data;
    leadCacheMap.set(cacheKey, { data: d, timestamp: Date.now() });
    writeStorage(cacheKey, d, Date.now());
    return d;
  }).finally(() => inFlightMap.delete(cacheKey));
  inFlightMap.set(cacheKey, p);
  return p;
};
export const updateCallAgain = (id, data) => { clearLeadCache(); return API.patch(`/call-again/${id}`, data).then(r => r.data.data); };
export const distributeUnassigned = () => { clearLeadCache(); return API.post('/leads/distribute-unassigned').then(r => r.data); };
export const distributeAbsentSalesLeads = () => { clearLeadCache(); return API.post('/leads/distribute-absent').then(r => r.data); };
export const sendLeadWhatsApp = (leadId, message, templateName, languageCode, attachment) => {
  if (attachment) {
    const formData = new FormData();
    formData.append('leadId', leadId);
    formData.append('message', message || '');
    if (templateName) formData.append('templateName', templateName);
    if (languageCode) formData.append('languageCode', languageCode);
    formData.append('useStandardChat', 'true');
    formData.append('media', attachment);
    return API.post('/interakt/send-message', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }).then(r => r.data.data);
  }
  return API.post('/interakt/send-message', { 
    leadId, 
    message, 
    templateName, 
    languageCode, 
    useStandardChat: !templateName // Force standard chat if no template is provided
  }).then(r => r.data.data);
};

export const getInteraktTemplates = () => API.get('/interakt/templates').then(r => r.data.data?.templates || []);

// Bulk Messaging
export const sendBulkMessage = (status, templateName) => API.post('/leads/bulk-message', { status, templateName }).then(r => r.data.data);
export const getBulkMessageLogs = () => API.get('/leads/bulk-message/logs').then(r => r.data.data);
export const getBulkMessageBatchDetails = (batchId) => API.get(`/leads/bulk-message/logs/${batchId}`).then(r => r.data.data);
export const getBulkMessageBatchStatus = (batchId) => API.get(`/leads/bulk-message/${batchId}/status`).then(r => r.data.data);
export const retryBulkMessageBatch = (batchId) => API.post(`/leads/bulk-message/${batchId}/retry`).then(r => r.data.data);
