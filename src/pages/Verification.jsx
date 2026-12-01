
import { useEffect, useState, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getVerificationRecords, getCachedTaskItem, syncVerificationRecords, updateVerificationStatus, updateVerificationRecord, updateTask, deleteVerificationRecord, getOnHoldVerificationRecords, addVerificationNote } from '../services/task.service';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { updateLead, markCNP, createCallAgain } from '../services/lead.service';
import { getUsers } from '../services/user.service';
import API from '../api';
import Modal from '../components/ui/Modal';

const VerifyIcon = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 01-1.043 3.296 3.745 3.745 0 01-3.296 1.043A3.745 3.745 0 0112 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 01-3.296-1.043 3.745 3.745 0 01-1.043-3.296A3.745 3.745 0 013 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 011.043-3.296 3.746 3.746 0 013.296-1.043A3.746 3.746 0 0112 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 013.296 1.043 3.746 3.746 0 011.043 3.296A3.745 3.745 0 0121 12z" />
  </svg>
);

const PIN_COLORS = [
  'bg-violet-500', 'bg-blue-500', 'bg-emerald-500',
  'bg-rose-500', 'bg-amber-500', 'bg-cyan-500', 'bg-pink-500',
];

const DEPARTMENTS = ['migraine', 'piles'];

const initials = (name = '') =>
  name.split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';

const isOldPatientVerification = (record) =>
  !!(record.lead?.status === 'old' || record.lead?.pending_reorder_source);

const getKitText = (num) => {
  if (!num) return '';
  if (num === 1) return '1st Kit';
  if (num === 2) return '2nd Kit';
  if (num === 3) return '3rd Kit';
  return `${num}th Kit`;
};

// Old-patient verification starts at the second kit, even if the backend sequence is 1.
const getDisplayKit = (record) => {
  const kit = record.kit_number;
  if (!kit) return null;
  if (isOldPatientVerification(record) && kit === 1) {
    return 2;
  }
  return kit;
};

const DetailRow = ({ label, value }) =>
  value ? (
    <div className="flex items-start gap-3 py-2 border-b border-gray-50 last:border-0">
      <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 w-28 shrink-0 mt-0.5">{label}</span>
      <span className="text-sm text-gray-800 font-medium capitalize flex-1">{value}</span>
    </div>
  ) : null;

const SectionHead = ({ label }) => (
  <div className="flex items-center gap-2 mt-4 mb-1">
    <span className="text-[10px] font-extrabold uppercase tracking-widest text-green-500">{label}</span>
    <div className="flex-1 h-px bg-green-100" />
  </div>
);

const inputCls = "w-full border border-gray-200 rounded-xl px-4 py-2 text-sm bg-gray-50 focus:outline-none focus:ring-2 focus:ring-green-400 focus:border-transparent transition";

export default function Verification() {
  const { user } = useAuth();
  const canManage = user?.role === 'admin' || user?.role === 'manager';
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [department, setDepartment] = useState('');
  const initialCachedVerif = getCachedTaskItem('/verification', { page: 1, limit: 15 });
  const [records, setRecords] = useState(() => initialCachedVerif?.records || []);
  const [loading, setLoading] = useState(!initialCachedVerif);
  const [error, setError] = useState('');
  const [updating, setUpdating] = useState(null);
  const [selected, setSelected] = useState(null);
  const [editMode, setEditMode] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [onHoldDate, setOnHoldDate] = useState('');
  const [onHoldReason, setOnHoldReason] = useState('');
  const [showOnHoldPicker, setShowOnHoldPicker] = useState(false);
  const [dayFilter, setDayFilter] = useState('all');
  const [customDate, setCustomDate] = useState('');
  const [search, setSearch] = useState('');
  const [searchText, setSearchText] = useState('');
  const [activeTab, setActiveTab] = useState('pending');
  const [onHoldRecords, setOnHoldRecords] = useState([]);
  const [ohDayFilter, setOhDayFilter] = useState('all');
  const [ohCustomDate, setOhCustomDate] = useState('');
  const [ohSearch, setOhSearch] = useState('');
  const [ohSearchText, setOhSearchText] = useState('');
  const [noteText, setNoteText] = useState('');
  const [noteLoading, setNoteLoading] = useState(false);

  // Debounce search input values
  useEffect(() => {
    const handler = setTimeout(() => {
      setSearch(searchText);
    }, 350);
    return () => clearTimeout(handler);
  }, [searchText]);

  useEffect(() => {
    const handler = setTimeout(() => {
      setOhSearch(ohSearchText);
    }, 350);
    return () => clearTimeout(handler);
  }, [ohSearchText]);
  const [allUsers, setAllUsers] = useState([]);
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [assignTo, setAssignTo] = useState('');
  const [showPatientTypeModal, setShowPatientTypeModal] = useState(false);
  const [selectedPatientType, setSelectedPatientType] = useState('new');

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 15;
  const [totalItems, setTotalItems] = useState(() => initialCachedVerif?.total || 0);
  const [totalPages, setTotalPages] = useState(() => initialCachedVerif?.totalPages || 1);
  const [paymentFilter, setPaymentFilter] = useState('all'); // 'all' | 'online' | 'cod'

  const load = useCallback(async (silent = false) => {
    const params = {
      page: currentPage,
      limit: itemsPerPage,
      ...(department && { department }),
      ...(dayFilter !== 'all' && { dayFilter }),
      ...(customDate && { customDate }),
      ...(search && { search })
    };
    const cached = getCachedTaskItem('/verification', params);
    if (cached && !silent) {
      setRecords(cached.records || []);
      if (activeTab === 'pending') {
        setTotalItems(cached.total || 0);
        setTotalPages(cached.totalPages || 1);
      }
      setLoading(false);
    } else if (!silent && records.length === 0) {
      setLoading(true);
    }
    setError('');
    try {
      const data = await getVerificationRecords(params);
      setRecords(data?.records || []);
      if (activeTab === 'pending') {
        setTotalItems(data?.total || 0);
        setTotalPages(data?.totalPages || 1);
      }
    } catch (e) {
      if (!silent) setError(e?.response?.data?.message || e.message || 'Failed to load');
    } finally { setLoading(false); }
  }, [department, currentPage, dayFilter, customDate, search, activeTab, records.length]);

  const loadOnHold = useCallback(async (silent = false) => {
    if (!silent && onHoldRecords.length === 0) setLoading(true);
    setError('');
    try {
      const params = {
        page: currentPage,
        limit: itemsPerPage,
        ...(department && { department }),
        ...(ohDayFilter !== 'all' && { dayFilter: ohDayFilter }),
        ...(ohCustomDate && { customDate: ohCustomDate }),
        ...(ohSearch && { search: ohSearch })
      };
      const data = await getOnHoldVerificationRecords(params);
      setOnHoldRecords(data?.records || []);
      if (activeTab === 'on_hold') {
        setTotalItems(data?.total || 0);
        setTotalPages(data?.totalPages || 1);
      }
    } catch (e) {
      if (!silent) setError(e?.response?.data?.message || e.message || 'Failed to load');
    } finally { setLoading(false); }
  }, [department, currentPage, ohDayFilter, ohCustomDate, ohSearch, activeTab, onHoldRecords.length]);

  // Sync fresh records quietly in the background
  const runSync = useCallback(() => {
    syncVerificationRecords().catch(() => {});
  }, []);

  // Load correct list on filters or tab change
  useEffect(() => {
    if (activeTab === 'pending') {
      load();
    } else {
      loadOnHold();
    }
  }, [
    activeTab,
    department,
    currentPage,
    dayFilter,
    customDate,
    search,
    ohDayFilter,
    ohCustomDate,
    ohSearch
  ]);

  // Run periodic sync in background (delayed after mount so initial cache stays instant)
  useEffect(() => {
    const startDelay = setTimeout(runSync, 5000);
    const interval = setInterval(runSync, 45000);
    return () => {
      clearTimeout(startDelay);
      clearInterval(interval);
    };
  }, [runSync]);

  const pendingOpenId = searchParams.get('openId');

  useEffect(() => {
    if (pendingOpenId) {
      API.get(`/verification?search=${pendingOpenId}`).then(res => {
        const matching = res.data?.data?.records?.find(r => String(r._id) === pendingOpenId);
        if (matching) {
          setSelected(matching);
          setSearchParams({}, { replace: true });
        }
      }).catch(() => {});
    }
  }, [pendingOpenId, setSearchParams]);

  const refreshActiveTab = useCallback((silent = true) => {
    if (activeTab === 'pending') {
      load(silent);
    } else {
      loadOnHold(silent);
    }
  }, [activeTab, load, loadOnHold]);

  const handleAddNote = async () => {
    const text = noteText.trim();
    if (!text || !selected || noteLoading) return;

    // Optimistic Note Object
    const newNoteObj = { text, createdBy: { name: user?.name || 'You' }, createdAt: new Date() };
    const updatedNotes = [newNoteObj, ...(selected.notes || [])];

    // Instantly update UI and clear input
    setSelected(prev => prev ? { ...prev, notes: updatedNotes } : null);
    const updateInList = (list) => list.map(r => r._id === selected._id ? { ...r, notes: updatedNotes } : r);
    setRecords(updateInList);
    setOnHoldRecords(updateInList);
    setNoteText('');
    setNoteLoading(true);

    try {
      const updated = await addVerificationNote(selected._id, text);
      if (updated?.notes) {
        setSelected(prev => prev ? { ...prev, notes: updated.notes } : null);
        const updateServerInList = (list) => list.map(r => r._id === selected._id ? { ...r, notes: updated.notes } : r);
        setRecords(updateServerInList);
        setOnHoldRecords(updateServerInList);
      }
    } catch (err) {
      console.error('Failed to add verification note:', err);
    } finally {
      setNoteLoading(false);
    }
  };

  useAutoRefresh(refreshActiveTab, 15000);

  useEffect(() => {
    if (canManage) {
      Promise.all([
        getUsers({ role: 'sales' }),
        getUsers({ role: 'support' }),
        getUsers({ role: 'manager' }),
        getUsers({ role: 'admin' })
      ]).then(results => {
        const combined = results.flatMap(r => r.results || []);
        const unique = Array.from(new Map(combined.map(u => [u._id, u])).values());
        setAllUsers(unique);
      }).catch(() => {});
    }
  }, [canManage]);



  const flattenRecord = (r) => {
    const taskData = r.task && typeof r.task === 'object' ? r.task : {};
    // Exclude fields that are already populated on the verification record itself
    // so task's raw ObjectId doesn't override the populated assignedTo/verifiedBy objects
    const filteredTaskData = Object.fromEntries(
      Object.entries(taskData).filter(([k, v]) =>
        v !== null && v !== undefined && v !== '' &&
        !['assignedTo', 'verifiedBy', 'createdBy', '_id', '__v', 'notes'].includes(k)
      )
    );
    return {
      ...r,
      ...filteredTaskData,
      _id: r._id,
      notes: r.notes || [],
      status: r.status,
      lead: r.lead,
      name: r.name || r.lead?.name || r.title,
      phone: r.phone || r.lead?.phone,
      assignedTo: r.assignedTo || r.task?.assignedTo,
      title: r.name || r.title || r.task?.title || r.lead?.name,
      department: r.department || r.task?.department || r.lead?.department,
      payment_method: r.payment_method || r.task?.payment_method || 'cod',
      online_paid_amount: r.online_paid_amount ?? r.task?.online_paid_amount ?? 0,
      transaction_id: r.transaction_id || r.task?.transaction_id || '',
      task: r.task,
      _isPipelineOnly: r._isPipelineOnly,
    };
  };

  const rawActiveList = activeTab === 'on_hold' ? onHoldRecords : records;
  const onlineCount = rawActiveList.filter(r => (r.payment_method || r.task?.payment_method) === 'prepaid' || (r.payment_method || r.task?.payment_method) === 'partial').length;
  const codCount = rawActiveList.filter(r => !(r.payment_method || r.task?.payment_method) || (r.payment_method || r.task?.payment_method) === 'cod').length;

  const activeList = rawActiveList.filter(r => {
    const pm = r.payment_method || r.task?.payment_method || 'cod';
    if (paymentFilter === 'online') {
      return pm === 'prepaid' || pm === 'partial';
    }
    if (paymentFilter === 'cod') {
      return pm === 'cod';
    }
    return true;
  });

  const indexOffset = (currentPage - 1) * itemsPerPage;

  // Reset page when search or tab filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, department, dayFilter, search, ohDayFilter, ohSearch, customDate, ohCustomDate, paymentFilter]);

  const paginatedRecords = activeList;

  const startEdit = () => {
    setEditForm({
      name: selected.lead?.name || selected.name || selected.title || '',
      phone: selected.lead?.phone || selected.phone || '',
      description: selected.description || '',
      problem: selected.problem || selected.lead?.problem || '',
      age: selected.age || '',
      weight: selected.weight || '',
      height: selected.height || '',
      otherProblems: selected.otherProblems || '',
      problemDuration: selected.problemDuration || '',
      cityVillageType: selected.cityVillageType || selected.lead?.cityVillageType || 'city',
      cityVillage: selected.cityVillage || selected.lead?.cityVillage || '',
      houseNo: selected.houseNo || selected.lead?.houseNo || '',
      postOffice: selected.postOffice || selected.lead?.postOffice || '',
      district: selected.district || selected.lead?.district || '',
      landmark: selected.landmark || selected.lead?.landmark || '',
      pincode: selected.pincode || selected.lead?.pincode || '',
      state: selected.state || selected.lead?.state || '',
      reminderAt: selected.reminderAt ? selected.reminderAt.slice(0, 10) : '',
      price: selected.price || '',
      payment_method: selected.payment_method || 'cod',
      online_paid_amount: selected.online_paid_amount ?? (selected.payment_method === 'prepaid' ? (selected.price || '') : ''),
      transaction_id: selected.transaction_id || '',
    });
    setEditMode(true);
  };

  const handleSave = async (e) => {
    if (e) e.preventDefault();
    setSaving(true);
    try {
      const { name, phone } = editForm;

      // 1. Update verification record (passes entire editForm including name & phone)
      const updatedRes = await updateVerificationRecord(selected._id, editForm);
      const updatedData = updatedRes?.data || updatedRes;

      // 2. Also directly update lead if lead ID is available as extra guarantee
      const leadId = selected.lead?._id || (typeof selected.lead === 'string' ? selected.lead : null) || (selected._isPipelineOnly ? selected._id : null);
      if (leadId) {
        await updateLead(leadId, { name, phone }).catch(err => {
          console.warn('[handleSave] Direct updateLead notice:', err.message);
        });
      }

      // 3. Immediately refresh lists in background so neither tab goes stale
      await Promise.all([load(true), loadOnHold(true)]);

      // 4. Update currently selected record view
      const flattened = flattenRecord({ ...selected, ...editForm, ...(updatedData || {}) });
      setSelected({
        ...flattened,
        title: name || flattened.title,
        name: name || flattened.name,
        phone: phone || flattened.phone,
        lead: {
          ...(flattened.lead || selected.lead || {}),
          name: name || flattened.lead?.name,
          phone: phone || flattened.lead?.phone,
        }
      });
      setEditMode(false);
    } catch (err) {
      alert('Save failed: ' + (err.response?.data?.message || err.message || 'Error occurred while saving'));
    } finally {
      setSaving(false);
    }
  };

  const handleStatusUpdate = async (status, holdDate = null, holdReason = null) => {
    setUpdating(selected._id);
    try {
      if (status === 'pending' && !selected.task) {
        const leadId = selected.lead?._id || selected.lead;
        if (leadId) await updateLead(leadId, { status: 'new' });
        setOnHoldRecords(prev => prev.filter(r => r._id !== selected._id));
        setSelected(null);
        return;
      }
      await updateVerificationStatus(selected._id, status, holdDate, holdReason);
      if (status === 'verified' || status === 'on_hold') {
        setRecords(prev => prev.filter(r => r._id !== selected._id));
        setSelected(null);
        if (status === 'on_hold') {
          await loadOnHold();
        }
      } else if (status === 'pending') {
        setOnHoldRecords(prev => prev.filter(r => r._id !== selected._id));
        setSelected(null);
        await load();
      } else {
        setRecords(prev => prev.map(r => r._id === selected._id ? { ...r, status } : r));
        setSelected(prev => prev ? { ...prev, status } : null);
      }
    } catch (err) {
      if (err.response?.status === 404) {
        setRecords(prev => prev.filter(r => r._id !== selected._id));
        setOnHoldRecords(prev => prev.filter(r => r._id !== selected._id));
        setSelected(null);
        await load();
      } else {
        alert(err.response?.data?.message || err.message || 'Update failed');
      }
    } finally {
      setUpdating(null);
    }
  };

  const handleDelete = async (id, e) => {
    if (e) e.stopPropagation();
    if (!confirm('Delete this verification record?')) return;
    try {
      await deleteVerificationRecord(id);
      setRecords(prev => prev.filter(r => r._id !== id));
      setOnHoldRecords(prev => prev.filter(r => r._id !== id));
      if (selected?._id === id) setSelected(null);
    } catch (err) {
      if (err.response?.status === 404) {
        setRecords(prev => prev.filter(r => r._id !== id));
        setOnHoldRecords(prev => prev.filter(r => r._id !== id));
        if (selected?._id === id) setSelected(null);
      } else {
        alert(err.response?.data?.message || err.message || 'Delete failed');
      }
    }
  };

  const handleReadyToShipment = async () => {
    try {
      await updateVerificationStatus(selected._id, 'verified');
      setRecords(prev => prev.filter(r => r._id !== selected._id));
      setSelected(null);
      navigate('/ready-to-shipment');
    } catch (e) { /* ignore */ }
  };

  const handleSelect = async (r) => {
    const isActive = selected?._id === r._id;
    if (isActive) { setSelected(null); return; }
    setSelected(flattenRecord(r));
  };

  const sf = (k, v) => setEditForm(f => ({ ...f, [k]: v }));

  const handlePincodeChange = async (val) => {
    sf('pincode', val);
    if (val.length !== 6) return;
    try {
      const res = await fetch(`${import.meta.env.VITE_API_BASE_URL || 'https://xluxtriven.de/api/v1'}/pincode/${val}`);
      const data = await res.json();
      const result = Array.isArray(data) ? data[0] : data;
      if (result?.Status === 'Success') {
        const office = result.PostOffice?.[0];
        if (office) setEditForm(f => ({ ...f, district: office.District, state: office.State }));
      }
    } catch (e) { /* ignore */ }
  };

  // Avatar color helper — works for both pending and on-hold records
  const getAvatarColor = (id) => {
    const idx = [...records, ...onHoldRecords].findIndex(r => r._id === id);
    return PIN_COLORS[Math.max(0, idx) % PIN_COLORS.length];
  };



  return (
    <div className="flex gap-4 scroll-container-h overflow-hidden animate-slide-up mobile-p-safe">
      {/* ── LEFT PANEL ── */}
      <div className={`flex flex-col gap-4 transition-all duration-300 ${selected ? 'w-full lg:w-[55%]' : 'w-full'} h-full overflow-hidden`}>

        {/* Tabs */}
        <div className="flex gap-2 shrink-0">
          {[['pending', 'Pending'], ['on_hold', 'On Hold']].map(([val, label]) => (
            <button key={val} onClick={() => { setActiveTab(val); setSelected(null); }}
              className={`px-4 py-2 rounded-xl text-xs font-bold border transition-all ${activeTab === val ? 'bg-green-600 text-white border-green-600 shadow-md' : 'bg-white text-gray-400 border-gray-100 hover:bg-gray-50'}`}>
              {label}
              {val === 'on_hold' && onHoldRecords.length > 0 && (
                <span className="ml-1.5 bg-gray-500 text-white text-[9px] px-1.5 py-0.5 rounded-full">{onHoldRecords.length}</span>
              )}
            </button>
          ))}
        </div>

        {/* On Hold Filters */}
        {activeTab === 'on_hold' && (
          <div className="flex items-center gap-3 shrink-0 glass px-4 py-3 rounded-2xl border border-white/50 shadow-sm">
            {[['all', 'All'], ['today', 'Today'], ['yesterday', 'Yesterday']].map(([val, label]) => (
              <button key={val} onClick={() => { setOhDayFilter(val); setOhCustomDate(''); }}
                className={`px-3 py-2 rounded-xl text-xs font-bold border whitespace-nowrap transition-all shrink-0 ${ohDayFilter === val ? 'bg-gray-700 text-white border-gray-700 shadow-md' : 'bg-white text-gray-400 border-gray-100 hover:bg-gray-50'}`}>{label}</button>
            ))}
            <input type="date" value={ohCustomDate} max={new Date().toISOString().slice(0, 10)}
              onChange={e => { setOhCustomDate(e.target.value); setOhDayFilter(e.target.value ? 'custom' : 'all'); }}
              className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer outline-none shrink-0 ${ohDayFilter === 'custom' ? 'bg-gray-700 text-white border-gray-700 shadow-md' : 'bg-white text-gray-400 border-gray-100'}`} />
            <div className="relative flex-1">
              <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-300" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
              </svg>
              <input value={ohSearchText} onChange={e => setOhSearchText(e.target.value)} placeholder="Search name, phone, task..."
                className="w-full pl-9 pr-16 py-2.5 rounded-xl border border-gray-100 bg-white text-sm text-gray-700 placeholder-gray-300 focus:outline-none focus:ring-2 focus:ring-gray-400/20 focus:border-gray-400 transition shadow-sm" />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-gray-300">{totalItems}</span>
            </div>
            <div className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-white text-xs font-bold shadow-md shrink-0 bg-gray-600">
              {totalItems} On Hold
            </div>
            {canManage && (
              <select value={department} onChange={e => setDepartment(e.target.value)}
                className="px-3 py-2.5 rounded-xl border border-gray-100 bg-white text-sm font-bold text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-400/20 transition shadow-sm shrink-0">
                <option value="">All Depts</option>
                {(user?.role === 'admin' || user?.role === 'manager' || !user?.departments?.length ? DEPARTMENTS : user.departments).map(d => <option key={d} value={d}>{d.toUpperCase()}</option>)}
              </select>
            )}
          </div>
        )}

        {/* Pending Filters */}
        <div className={`flex items-center gap-3 shrink-0 glass px-4 py-3 rounded-2xl border border-white/50 shadow-sm ${activeTab === 'on_hold' ? 'hidden' : ''}`}>
          {[['all', 'All'], ['today', 'Today'], ['yesterday', 'Yesterday']].map(([val, label]) => (
            <button key={val} onClick={() => { setDayFilter(val); setCustomDate(''); }}
              className={`px-3 py-2 rounded-xl text-xs font-bold border whitespace-nowrap transition-all shrink-0 ${dayFilter === val ? 'bg-green-600 text-white border-green-600 shadow-md' : 'bg-white text-gray-400 border-gray-100 hover:bg-gray-50'}`}>{label}</button>
          ))}
          <input type="date" value={customDate} max={new Date().toISOString().slice(0, 10)}
            onChange={e => { setCustomDate(e.target.value); setDayFilter(e.target.value ? 'custom' : 'all'); }}
            className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer outline-none shrink-0 ${dayFilter === 'custom' ? 'bg-green-600 text-white border-green-600 shadow-md' : 'bg-white text-gray-400 border-gray-100'}`} />
          <div className="relative flex-1">
            <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-300" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
            </svg>
            <input value={searchText} onChange={e => setSearchText(e.target.value)} placeholder="Search name, phone, task..."
              className="w-full pl-9 pr-16 py-2.5 rounded-xl border border-gray-100 bg-white text-sm text-gray-700 placeholder-gray-300 focus:outline-none focus:ring-2 focus:ring-green-400/20 focus:border-green-400 transition shadow-sm" />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-gray-300">{totalItems}</span>
          </div>
          <div className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-white text-xs font-bold shadow-md shrink-0"
            style={{ background: 'linear-gradient(135deg,#16a34a,#15803d)' }}>
            <VerifyIcon className="w-3.5 h-3.5" />
            {totalItems} Pending ✓
          </div>
          {/* Quick Payment Mode Filters */}
          <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl shrink-0">
            <button type="button" onClick={() => setPaymentFilter('all')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all ${paymentFilter === 'all' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}>
              All
            </button>
            <button type="button" onClick={() => setPaymentFilter('online')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 ${paymentFilter === 'online' ? 'bg-emerald-600 text-white shadow-sm' : 'text-emerald-700 hover:bg-emerald-50'}`}>
              <span>⚡</span> Online Paid
              {onlineCount > 0 && <span className="text-[10px] bg-emerald-700/80 text-white px-1.5 py-0.2 rounded-full">{onlineCount}</span>}
            </button>
            <button type="button" onClick={() => setPaymentFilter('cod')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all ${paymentFilter === 'cod' ? 'bg-amber-600 text-white shadow-sm' : 'text-amber-700 hover:bg-amber-50'}`}>
              COD
              {codCount > 0 && <span className="text-[10px] bg-amber-700/80 text-white px-1.5 py-0.2 rounded-full">{codCount}</span>}
            </button>
          </div>
          {canManage && (
            <select value={department} onChange={e => setDepartment(e.target.value)}
              className="px-3 py-2.5 rounded-xl border border-gray-100 bg-white text-sm font-bold text-gray-700 focus:outline-none focus:ring-2 focus:ring-green-400/20 transition shadow-sm shrink-0">
              <option value="">All Depts</option>
              {(user?.role === 'admin' || user?.role === 'manager' || !user?.departments?.length ? DEPARTMENTS : user.departments).map(d => <option key={d} value={d}>{d.toUpperCase()}</option>)}
            </select>
          )}
        </div>

        {/* List */}
        <div className="flex-1 flex flex-col min-h-0 min-w-0">
          <div className="flex-1 overflow-y-auto pr-1 custom-scrollbar">
            {loading && activeList.length === 0 ? (
              <div className="flex items-center justify-center py-20">
                <div className="w-6 h-6 border-2 border-green-500 border-t-transparent rounded-full animate-spin" />
              </div>
            ) : activeTab === 'on_hold' ? (
              onHoldRecords.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 bg-white rounded-2xl border border-dashed border-gray-200">
                  <p className="text-gray-500 text-sm font-medium">No on hold records</p>
                </div>
              ) : (
                <div className="space-y-2 pb-4">
                  {paginatedRecords.map((r, i) => {
                    const color = PIN_COLORS[(i + indexOffset) % PIN_COLORS.length];
                    const isActive = selected?._id === r._id;
                    const flattened = flattenRecord(r);
                    return (
                      <div key={r._id} onClick={() => handleSelect(r)} className={`relative flex items-center gap-4 px-4 py-3.5 rounded-2xl cursor-pointer transition-all duration-200 border ${isActive ? 'bg-gray-50 border-gray-300 shadow-sm' : 'bg-white border-gray-100 hover:border-gray-300 hover:bg-gray-50/50 hover:shadow-sm'}`}>
                        <div className={`absolute left-0 top-3 bottom-3 w-1 rounded-r-full ${color}`} />
                        <span className="text-[11px] font-bold text-gray-300 w-5 text-center shrink-0 ml-2">{i + 1 + indexOffset}</span>
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-white text-xs font-bold shrink-0 ${color}`}>
                          {initials(flattened.lead?.name || flattened.title)}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-semibold text-gray-800 truncate">{flattened.title}</p>
                            {getDisplayKit(flattened) ? (
                              <span className="text-[8px] font-black px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-700 border border-amber-200 uppercase shrink-0 flex items-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />{getKitText(getDisplayKit(flattened))}
                              </span>
                            ) : (
                              <span className="text-[8px] font-black px-1.5 py-0.5 rounded-md bg-blue-100 text-blue-700 border border-blue-200 uppercase shrink-0 flex items-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />NEW
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            {(flattened.name || flattened.lead?.name) && <span className="text-xs text-gray-500">{flattened.name || flattened.lead?.name}</span>}
                            {(flattened.phone || flattened.lead?.phone) && <span className="text-xs text-gray-400">{flattened.phone || flattened.lead?.phone}</span>}
                          </div>
                          {/* Payment Breakdown on Card */}
                          {flattened.payment_method === 'partial' ? (
                            <div className="flex items-center gap-1.5 mt-1.5 text-[11px] font-bold flex-wrap">
                              <span className="text-gray-900 font-black">₹{Number(flattened.price || 0).toLocaleString('en-IN')}</span>
                              <span className="text-gray-300">·</span>
                              <span className="text-emerald-800 bg-emerald-50 border border-emerald-300/80 px-2 py-0.5 rounded-md font-black shadow-2xs">
                                Paid: ₹{Number(flattened.online_paid_amount || 0).toLocaleString('en-IN')}
                              </span>
                              <span className="text-blue-800 bg-blue-50 border border-blue-300/80 px-2 py-0.5 rounded-md font-black shadow-2xs">
                                COD: ₹{Math.max(0, Number(flattened.price || 0) - Number(flattened.online_paid_amount || 0)).toLocaleString('en-IN')}
                              </span>
                            </div>
                          ) : flattened.payment_method === 'prepaid' ? (
                            <div className="flex items-center gap-1.5 mt-1.5 text-[11px] font-bold flex-wrap">
                              <span className="text-gray-900 font-black">₹{Number(flattened.price || 0).toLocaleString('en-IN')}</span>
                              <span className="text-gray-300">·</span>
                              <span className="text-emerald-800 bg-emerald-50 border border-emerald-300 px-2 py-0.5 rounded-md font-black">
                                ⚡ Full Online Paid (₹0 COD)
                              </span>
                            </div>
                          ) : flattened.price ? (
                            <div className="flex items-center gap-1.5 mt-1 text-[11px] font-bold">
                              <span className="text-gray-900 font-black">₹{Number(flattened.price).toLocaleString('en-IN')}</span>
                              <span className="text-gray-300">·</span>
                              <span className="text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-md font-bold">
                                Full COD
                              </span>
                            </div>
                          ) : null}
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg border bg-gray-50 text-gray-600 border-gray-100">ON HOLD</span>
                          {flattened.payment_method === 'prepaid' ? (
                            <span className="text-[8px] font-black px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-300 uppercase">
                              ⚡ Online Paid
                            </span>
                          ) : flattened.payment_method === 'partial' ? (
                            <span className="text-[8px] font-black px-1.5 py-0.5 rounded-md bg-blue-100 text-blue-800 border border-blue-300 uppercase">
                              💳 Partial (₹{flattened.online_paid_amount || 0})
                            </span>
                          ) : null}
                          <span className="text-[9px] font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                            Placed: {new Date(r.onHoldAt || r.updatedAt || r.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                          </span>
                          {r.onHoldUntil && (
                            <span className="text-[10px] text-gray-400">
                              Until {new Date(r.onHoldUntil).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                            </span>
                          )}
                          {flattened.assignedTo?.name && (
                            <span className="text-[10px] font-bold text-green-700 bg-green-50 border border-green-200 px-2 py-0.5 rounded-lg flex items-center gap-1">
                              <svg className="w-2.5 h-2.5" fill="currentColor" viewBox="0 0 24 24"><path d="M12 12c2.7 0 4.8-2.1 4.8-4.8S14.7 2.4 12 2.4 7.2 4.5 7.2 7.2 9.3 12 12 12zm0 2.4c-3.2 0-9.6 1.6-9.6 4.8v2.4h19.2v-2.4c0-3.2-6.4-4.8-9.6-4.8z"/></svg>
                              {flattened.assignedTo.name}
                            </span>
                          )}
                          {flattened.department && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-600 uppercase">{flattened.department}</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : records.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 bg-white rounded-2xl border border-dashed border-gray-200">
                <div className="w-12 h-12 rounded-2xl bg-green-50 flex items-center justify-center mb-3 text-green-300">
                  <VerifyIcon className="w-6 h-6" />
                </div>
                <p className="text-gray-500 text-sm font-medium">No tasks found</p>
                <p className="text-gray-400 text-xs mt-1">{search ? 'Try a different search' : 'Nothing here yet'}</p>
              </div>
            ) : (
              <div className="space-y-2 pb-4">
                {paginatedRecords.map((r, i) => {
                  const color = PIN_COLORS[(i + indexOffset) % PIN_COLORS.length];
                  const isActive = selected?._id === r._id;
                  const flattened = flattenRecord(r);
                  return (
                    <div key={r._id} onClick={() => handleSelect(r)}
                      className={`relative flex items-center gap-4 px-4 py-3.5 rounded-2xl cursor-pointer transition-all duration-200 border ${isActive ? 'bg-green-50 border-green-200 shadow-sm' : 'bg-white border-gray-100 hover:border-green-200 hover:bg-green-50/30 hover:shadow-sm'}`}>
                      <div className={`absolute left-0 top-3 bottom-3 w-1 rounded-r-full ${color}`} />
                      <span className="text-[11px] font-bold text-gray-300 w-5 text-center shrink-0 ml-2">{i + 1 + indexOffset}</span>
                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-white text-xs font-bold shrink-0 ${color}`}>
                        {initials(flattened.lead?.name || flattened.title)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold text-gray-800 truncate">{flattened.title}</p>
                          {isOldPatientVerification(flattened) ? (
                            <span className="text-[8px] font-black px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-700 border border-amber-200 uppercase shrink-0 flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />{getKitText(getDisplayKit(flattened))}
                            </span>
                          ) : (
                            <span className="text-[8px] font-black px-1.5 py-0.5 rounded-md bg-blue-100 text-blue-700 border border-blue-200 uppercase shrink-0 flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />NEW
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                          {(flattened.name || flattened.lead?.name) && <span className="text-xs text-gray-500">{flattened.name || flattened.lead?.name}</span>}
                          {(flattened.phone || flattened.lead?.phone) && (
                            <span className="text-xs text-gray-400 flex items-center gap-0.5">
                              <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.6 1.27h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.91a16 16 0 0 0 6.18 6.18l.91-.91a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" /></svg>
                              {flattened.phone || flattened.lead.phone}
                            </span>
                          )}
                        </div>
                        {/* Payment Breakdown on Card */}
                        {flattened.payment_method === 'partial' ? (
                          <div className="flex items-center gap-1.5 mt-1.5 text-[11px] font-bold flex-wrap">
                            <span className="text-gray-900 font-black">₹{Number(flattened.price || 0).toLocaleString('en-IN')}</span>
                            <span className="text-gray-300">·</span>
                            <span className="text-emerald-800 bg-emerald-50 border border-emerald-300/80 px-2 py-0.5 rounded-md font-black shadow-2xs">
                              Paid: ₹{Number(flattened.online_paid_amount || 0).toLocaleString('en-IN')}
                            </span>
                            <span className="text-blue-800 bg-blue-50 border border-blue-300/80 px-2 py-0.5 rounded-md font-black shadow-2xs">
                              COD: ₹{Math.max(0, Number(flattened.price || 0) - Number(flattened.online_paid_amount || 0)).toLocaleString('en-IN')}
                            </span>
                          </div>
                        ) : flattened.payment_method === 'prepaid' ? (
                          <div className="flex items-center gap-1.5 mt-1.5 text-[11px] font-bold flex-wrap">
                            <span className="text-gray-900 font-black">₹{Number(flattened.price || 0).toLocaleString('en-IN')}</span>
                            <span className="text-gray-300">·</span>
                            <span className="text-emerald-800 bg-emerald-50 border border-emerald-300 px-2 py-0.5 rounded-md font-black">
                              ⚡ Full Online Paid (₹0 COD)
                            </span>
                          </div>
                        ) : flattened.price ? (
                          <div className="flex items-center gap-1.5 mt-1 text-[11px] font-bold">
                            <span className="text-gray-900 font-black">₹{Number(flattened.price).toLocaleString('en-IN')}</span>
                            <span className="text-gray-300">·</span>
                            <span className="text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-md font-bold">
                              Full COD
                            </span>
                          </div>
                        ) : null}
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border ${flattened.status === 'on_hold' ? 'bg-gray-50 text-gray-600 border-gray-100' : flattened.status === 'verified' ? 'bg-emerald-50 text-emerald-700 border-emerald-100' : flattened.status === 'rejected' ? 'bg-rose-50 text-rose-700 border-rose-100' : 'bg-amber-50 text-amber-700 border-amber-100'}`}>
                          {flattened.status?.replace(/_/g, ' ').toUpperCase()}
                        </span>
                        {flattened.payment_method === 'prepaid' ? (
                          <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-300 uppercase flex items-center gap-0.5">
                            ⚡ Online Paid
                          </span>
                        ) : flattened.payment_method === 'partial' ? (
                          <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-blue-100 text-blue-800 border border-blue-300 uppercase">
                            💳 Partial (₹{flattened.online_paid_amount || 0})
                          </span>
                        ) : (
                          <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200 uppercase">
                            COD
                          </span>
                        )}
                        {(flattened.assignedTo?.name) && (
                          <span className="text-[10px] font-bold text-green-700 bg-green-50 border border-green-200 px-2 py-0.5 rounded-lg flex items-center gap-1">
                            <svg className="w-2.5 h-2.5" fill="currentColor" viewBox="0 0 24 24"><path d="M12 12c2.7 0 4.8-2.1 4.8-4.8S14.7 2.4 12 2.4 7.2 4.5 7.2 7.2 9.3 12 12 12zm0 2.4c-3.2 0-9.6 1.6-9.6 4.8v2.4h19.2v-2.4c0-3.2-6.4-4.8-9.6-4.8z"/></svg>
                            {flattened.assignedTo.name}
                          </span>
                        )}
                        {(flattened.department || flattened.lead?.department || flattened.task?.department) && (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-600 uppercase">{flattened.department || flattened.lead?.department || flattened.task?.department}</span>
                        )}
                      </div>
                      <button onClick={(e) => handleDelete(r._id, e)}
                        className="w-8 h-8 flex items-center justify-center rounded-xl bg-red-50 text-red-500 hover:bg-red-100 border border-red-100 transition shrink-0 font-bold text-base">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6M14 11v6" /><path d="M9 6V4h6v2" /></svg>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          
          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-gray-100 px-4 py-3 bg-white shrink-0">
              <div className="flex-1 flex justify-between sm:hidden">
                <button
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                  className="relative inline-flex items-center px-4 py-2 border border-gray-200 text-xs font-bold rounded-xl text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50 transition"
                >
                  Previous
                </button>
                <button
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                  className="ml-3 relative inline-flex items-center px-4 py-2 border border-gray-200 text-xs font-bold rounded-xl text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50 transition"
                >
                  Next
                </button>
              </div>
              <div className="hidden sm:flex-1 sm:flex sm:items-center sm:justify-between">
                <div>
                  <p className="text-xs text-gray-500 font-medium">
                    Showing Page <span className="font-bold text-gray-800">{currentPage}</span> of{' '}
                    <span className="font-bold text-gray-800">{totalPages}</span> (<span className="font-bold text-gray-800">{totalItems}</span> total items)
                  </p>
                </div>
                <div>
                  <nav className="relative z-0 inline-flex rounded-md -space-x-px" aria-label="Pagination">
                    <button
                      disabled={currentPage === 1}
                      onClick={() => setCurrentPage(1)}
                      className="relative inline-flex items-center px-2 py-1.5 rounded-l-xl border border-gray-200 bg-white text-xs font-bold text-gray-500 hover:bg-gray-50 disabled:opacity-30 transition"
                    >
                      «
                    </button>
                    <button
                      disabled={currentPage === 1}
                      onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                      className="relative inline-flex items-center px-3 py-1.5 border border-gray-200 bg-white text-xs font-bold text-gray-500 hover:bg-gray-50 disabled:opacity-30 transition"
                    >
                      ‹
                    </button>
                    
                    {(() => {
                      let startPage = Math.max(1, currentPage - 2);
                      let endPage = Math.min(totalPages, startPage + 4);
                      if (endPage - startPage < 4) {
                        startPage = Math.max(1, endPage - 4);
                      }
                      
                      const pages = [];
                      for (let p = startPage; p <= endPage; p++) {
                        pages.push(p);
                      }
                      
                      return pages.map(pageNum => (
                        <button
                          key={pageNum}
                          onClick={() => setCurrentPage(pageNum)}
                          className={`relative inline-flex items-center px-3 py-1.5 border text-xs font-bold transition
                            ${currentPage === pageNum
                              ? 'z-10 bg-green-50 border-green-500 text-green-600'
                              : 'bg-white border-gray-200 text-gray-500 hover:bg-gray-50'}`}
                        >
                          {pageNum}
                        </button>
                      ));
                    })()}

                    <button
                      disabled={currentPage === totalPages}
                      onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                      className="relative inline-flex items-center px-3 py-1.5 border border-gray-200 bg-white text-xs font-bold text-gray-500 hover:bg-gray-50 disabled:opacity-30 transition"
                    >
                      ›
                    </button>
                    <button
                      disabled={currentPage === totalPages}
                      onClick={() => setCurrentPage(totalPages)}
                      className="relative inline-flex items-center px-2 py-1.5 rounded-r-xl border border-gray-200 bg-white text-xs font-bold text-gray-500 hover:bg-gray-50 disabled:opacity-30 transition"
                    >
                      »
                    </button>
                  </nav>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── RIGHT DETAIL PANEL (Desktop) ── */}
      {selected && (
        <div className="hidden lg:flex flex-col w-[45%] bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden h-full">
          <div className="h-1.5 shrink-0" style={{ background: 'linear-gradient(90deg,#16a34a,#15803d,#16a34a)' }} />

          <div className="px-5 py-4 flex items-center justify-between border-b border-gray-50 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-white text-xs font-bold ${getAvatarColor(selected._id)}`}>
                {initials(selected.lead?.name || selected.title)}
              </div>
              <div>
                <p className="text-sm font-bold text-gray-800 leading-tight">{selected.name || selected.lead?.name || selected.title || 'Task Detail'}</p>
                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  {(selected.phone || selected.lead?.phone) && <p className="text-xs text-gray-400">{selected.phone || selected.lead.phone}</p>}
                  {selected.payment_method === 'partial' ? (
                    <span className="text-[10px] font-black text-blue-800 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md">
                      Paid: ₹{Number(selected.online_paid_amount || 0).toLocaleString('en-IN')} · COD: ₹{Math.max(0, Number(selected.price || 0) - Number(selected.online_paid_amount || 0)).toLocaleString('en-IN')}
                    </span>
                  ) : selected.payment_method === 'prepaid' ? (
                    <span className="text-[10px] font-black text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                      ⚡ 100% Online Paid
                    </span>
                  ) : selected.price ? (
                    <span className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                      COD: ₹{Number(selected.price).toLocaleString('en-IN')}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {!editMode && (
                <button onClick={startEdit} className="text-xs font-bold text-blue-600 hover:bg-blue-50 px-2 py-1 rounded-lg transition">Edit</button>
              )}
              <button onClick={() => { setSelected(null); setEditMode(false); }}
                className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition text-lg">×</button>
            </div>
          </div>

          <div className="px-5 py-3 overflow-y-auto flex-1 custom-scrollbar">
            {editMode ? (
              <form onSubmit={handleSave} className="space-y-4 py-2">
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Name</label>
                    <input className={`${inputCls} mt-1`} value={editForm.name} onChange={e => sf('name', e.target.value)} /></div>
                  <div><label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Phone</label>
                    <input className={`${inputCls} mt-1`} value={editForm.phone} onChange={e => sf('phone', e.target.value)} /></div>
                </div>
                <div><label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Problem</label>
                  <textarea rows={2} className={`${inputCls} mt-1`} value={editForm.problem} onChange={e => sf('problem', e.target.value)} /></div>
                <div className="grid grid-cols-3 gap-3">
                  <div><label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Age</label>
                    <input type="number" className={`${inputCls} mt-1`} value={editForm.age} onChange={e => sf('age', e.target.value)} /></div>
                  <div><label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Weight</label>
                    <input type="number" className={`${inputCls} mt-1`} value={editForm.weight} onChange={e => sf('weight', e.target.value)} /></div>
                  <div><label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Height</label>
                    <input type="number" step="0.1" className={`${inputCls} mt-1`} value={editForm.height} onChange={e => sf('height', e.target.value)} /></div>
                </div>
                <div><label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Other Problems</label>
                  <textarea rows={2} className={`${inputCls} mt-1`} value={editForm.otherProblems} onChange={e => sf('otherProblems', e.target.value)} /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Price</label>
                    <input type="number" className={`${inputCls} mt-1`} value={editForm.price} onChange={e => {
                      const newPrice = e.target.value;
                      sf('price', newPrice);
                      if (editForm.payment_method === 'prepaid') {
                        sf('online_paid_amount', newPrice);
                      }
                    }} /></div>
                  <div><label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Call Date</label>
                    <input type="date" className={`${inputCls} mt-1`} value={editForm.reminderAt} onChange={e => sf('reminderAt', e.target.value)} /></div>
                </div>

                <SectionHead label="Payment / Online Paid" />
                <div className="p-3 bg-gray-50/80 rounded-2xl border border-gray-200/90 space-y-3">
                  <div>
                    <label className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">Payment Mode</label>
                    <div className="grid grid-cols-3 gap-2 mt-1">
                      {[
                        { id: 'cod', label: 'COD', sub: 'Cash on Delivery', color: 'amber' },
                        { id: 'prepaid', label: '⚡ Online Paid', sub: 'Full Prepaid', color: 'emerald' },
                        { id: 'partial', label: '💳 Partial Paid', sub: 'Advance Online', color: 'blue' }
                      ].map(opt => {
                        const isSel = (editForm.payment_method || 'cod') === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              sf('payment_method', opt.id);
                              if (opt.id === 'prepaid') {
                                sf('online_paid_amount', editForm.price || selected.price || '');
                              } else if (opt.id === 'cod') {
                                sf('online_paid_amount', 0);
                              }
                            }}
                            className={`p-2.5 rounded-xl border text-left transition-all ${
                              isSel
                                ? opt.color === 'emerald'
                                  ? 'bg-emerald-50 border-emerald-500 text-emerald-900 ring-2 ring-emerald-500/20 shadow-sm'
                                  : opt.color === 'blue'
                                  ? 'bg-blue-50 border-blue-500 text-blue-900 ring-2 ring-blue-500/20 shadow-sm'
                                  : 'bg-amber-50 border-amber-500 text-amber-900 ring-2 ring-amber-500/20 shadow-sm'
                                : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-100'
                            }`}
                          >
                            <div className="text-xs font-black">{opt.label}</div>
                            <div className="text-[9px] text-gray-500 mt-0.5">{opt.sub}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {(editForm.payment_method === 'prepaid' || editForm.payment_method === 'partial') && (
                    <div className="space-y-2.5 pt-1 border-t border-gray-200/60">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="text-[10px] font-bold text-emerald-700 uppercase tracking-widest">
                            {editForm.payment_method === 'partial' ? 'Advance Paid Online (₹)' : 'Online Paid Amount (₹)'}
                          </label>
                          <input
                            type="number"
                            className={`${inputCls} mt-1 border-emerald-300 focus:ring-emerald-400 font-bold text-emerald-800 bg-emerald-50/30`}
                            placeholder="e.g. 1498"
                            value={editForm.online_paid_amount ?? ''}
                            onChange={e => sf('online_paid_amount', e.target.value)}
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">
                            Transaction ID / UTR No.
                          </label>
                          <input
                            type="text"
                            className={`${inputCls} mt-1`}
                            placeholder="e.g. UPI-12345678"
                            value={editForm.transaction_id || ''}
                            onChange={e => sf('transaction_id', e.target.value)}
                          />
                        </div>
                      </div>

                      {editForm.payment_method === 'partial' && (
                        <div className="p-2.5 bg-blue-50 rounded-xl border border-blue-200 flex justify-between items-center text-xs">
                          <span className="text-blue-700 font-medium">Remaining COD to collect:</span>
                          <span className="font-black text-blue-900 text-sm">
                            ₹{Math.max(0, (Number(editForm.price || selected.price || 0) - Number(editForm.online_paid_amount || 0)))}
                          </span>
                        </div>
                      )}

                      {editForm.payment_method === 'prepaid' && (
                        <div className="p-2.5 bg-emerald-50 rounded-xl border border-emerald-200 flex items-center gap-1.5 text-xs text-emerald-800 font-bold">
                          <svg className="w-4 h-4 text-emerald-600 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                          </svg>
                          Full ₹{editForm.online_paid_amount || editForm.price || 0} received online. Courier will deliver with ₹0 COD.
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <SectionHead label="Address" />
                <div className="grid grid-cols-2 gap-3">
                  <div className="col-span-2">
                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">City / Village Type</label>
                    <select className={`${inputCls} mt-1`} value={editForm.cityVillageType} onChange={e => sf('cityVillageType', e.target.value)}>
                      <option value="city">City</option>
                      <option value="village">Village</option>
                    </select>
                  </div>
                  <div><label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">City Name</label>
                    <input className={`${inputCls} mt-1`} value={editForm.cityVillage} onChange={e => sf('cityVillage', e.target.value)} /></div>
                  <div><label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Pincode</label>
                    <input className={`${inputCls} mt-1`} value={editForm.pincode} onChange={e => handlePincodeChange(e.target.value)} /></div>
                  <div><label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">House No</label>
                    <input className={`${inputCls} mt-1`} value={editForm.houseNo} onChange={e => sf('houseNo', e.target.value)} /></div>
                  <div><label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Post Office</label>
                    <input className={`${inputCls} mt-1`} value={editForm.postOffice} onChange={e => sf('postOffice', e.target.value)} /></div>
                  <div><label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Landmark</label>
                    <input className={`${inputCls} mt-1`} value={editForm.landmark} onChange={e => sf('landmark', e.target.value)} /></div>
                  <div><label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">District</label>
                    <input className={`${inputCls} mt-1`} value={editForm.district} onChange={e => sf('district', e.target.value)} /></div>
                  <div><label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">State</label>
                    <input className={`${inputCls} mt-1`} value={editForm.state} onChange={e => sf('state', e.target.value)} /></div>
                </div>
                <div className="flex gap-2 pt-2">
                  <button type="submit" disabled={saving} className="flex-1 py-2 rounded-xl text-xs font-bold text-white bg-green-600 hover:bg-green-700 transition disabled:opacity-50">
                    {saving ? 'Saving...' : 'Save Changes'}
                  </button>
                  <button type="button" onClick={() => setEditMode(false)} className="flex-1 py-2 rounded-xl text-xs font-bold text-gray-500 bg-gray-100 hover:bg-gray-200 transition">
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <>
                <SectionHead label="Customer" />
                <DetailRow label="Task" value={selected.title} />
                <div className="flex items-start gap-3 py-2 border-b border-gray-50 last:border-0">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 w-28 shrink-0 mt-0.5">Patient Type</span>
                  <span className="text-sm text-gray-800 font-medium capitalize flex-1">
                    {isOldPatientVerification(selected)
                      ? <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 text-xs font-black uppercase"><span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />{getKitText(getDisplayKit(selected))} (Returning)</span>
                      : <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 text-xs font-black uppercase"><span className="w-2 h-2 rounded-full bg-blue-500" />New Patient</span>
                    }
                  </span>
                  <button type="button" onClick={() => { setSelectedPatientType(isOldPatientVerification(selected) ? String(getDisplayKit(selected) || 2) : 'new'); setShowPatientTypeModal(true); }}
                    className="text-[10px] font-bold text-green-600 hover:bg-green-50 px-2 py-0.5 rounded border border-green-200 transition">
                    Change
                  </button>
                </div>
                {/* Employee who added to Verification — always shown prominently */}
                <div className="flex items-start gap-3 py-2 border-b border-gray-50">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 w-28 shrink-0 mt-0.5">Closer / Owner</span>
                  <span className="flex-1">
                    {(selected.assignedTo?.name) ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-green-50 border border-green-200 text-green-800 text-xs font-black">
                        <svg className="w-3 h-3 text-green-600" fill="currentColor" viewBox="0 0 24 24"><path d="M12 12c2.7 0 4.8-2.1 4.8-4.8S14.7 2.4 12 2.4 7.2 4.5 7.2 7.2 9.3 12 12 12zm0 2.4c-3.2 0-9.6 1.6-9.6 4.8v2.4h19.2v-2.4c0-3.2-6.4-4.8-9.6-4.8z"/></svg>
                        {selected.assignedTo.name}
                      </span>
                    ) : (
                      <span className="text-sm text-gray-400">—</span>
                    )}
                  </span>
                  {user?.role === 'admin' && (
                    <button type="button" onClick={() => { setAssignTo(selected.assignedTo?._id || selected.assignedTo || ''); setShowAssignModal(true); }}
                      className="text-[10px] font-bold text-green-600 hover:bg-green-50 px-2 py-0.5 rounded border border-green-200 transition">
                      Change
                    </button>
                  )}
                </div>
                <DetailRow label="Added By" value={selected.task?.createdBy?.name || selected.lead?.createdBy?.name || '—'} />
                <DetailRow label="Description" value={selected.description} />

                <SectionHead label="Health Info" />
                <DetailRow label="Problem" value={selected.problem || selected.lead?.problem} />
                <DetailRow label="Duration" value={selected.problemDuration} />
                <DetailRow label="Age" value={selected.age ? `${selected.age} yrs` : null} />
                <DetailRow label="Weight" value={selected.weight ? `${selected.weight} kg` : null} />
                <DetailRow label="Height" value={selected.height ? `${selected.height} ft` : null} />
                <DetailRow label="Other Problems" value={selected.otherProblems} />

                <SectionHead label="Address" />
                <DetailRow label="Full Address" value={selected.address || selected.lead?.address} />
                <DetailRow label={(selected.cityVillageType || selected.lead?.cityVillageType) === 'village' ? 'Village' : 'City'} value={selected.cityVillage || selected.lead?.cityVillage} />
                <DetailRow label="House No" value={selected.houseNo || selected.lead?.houseNo} />
                <DetailRow label="Post Office" value={selected.postOffice || selected.lead?.postOffice} />
                <DetailRow label="District" value={selected.district || selected.lead?.district} />
                <DetailRow label="State" value={selected.state || selected.lead?.state} />
                <DetailRow label="Pincode" value={selected.pincode || selected.lead?.pincode} />
                <DetailRow label="Landmark" value={selected.landmark || selected.lead?.landmark} />

                {selected.status === 'on_hold' && (
                  <>
                    <SectionHead label="Hold Info" />
                    <DetailRow label="Placed On Hold" value={selected.onHoldAt ? new Date(selected.onHoldAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : selected.updatedAt ? new Date(selected.updatedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null} />
                    <DetailRow label="Hold Reason" value={selected.onHoldReason} />
                    <DetailRow label="Hold Until" value={selected.onHoldUntil ? new Date(selected.onHoldUntil).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null} />
                  </>
                )}

                <SectionHead label="Payment & Order" />
                <div className="p-3 bg-gray-50/80 rounded-2xl border border-gray-100 space-y-2 mb-2">
                  <div className="flex items-center justify-between pb-1.5 border-b border-gray-100">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400">Payment Status</span>
                    {selected.payment_method === 'prepaid' ? (
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-black flex items-center gap-1.5 shadow-xs">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        ONLINE PAID (PREPAID)
                      </span>
                    ) : selected.payment_method === 'partial' ? (
                      <span className="px-2.5 py-1 rounded-lg bg-blue-100 text-blue-800 border border-blue-300 text-xs font-black flex items-center gap-1.5 shadow-xs">
                        <span className="w-2 h-2 rounded-full bg-blue-500" />
                        PARTIAL ONLINE PAID
                      </span>
                    ) : (
                      <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 text-xs font-black">
                        CASH ON DELIVERY (COD)
                      </span>
                    )}
                  </div>

                  <DetailRow label="Order Price" value={selected.price ? `₹${Number(selected.price).toLocaleString('en-IN')}` : null} />

                  {(selected.payment_method === 'prepaid' || selected.payment_method === 'partial') && (
                    <>
                      <div className="flex items-start gap-3 py-1.5 border-b border-gray-100 last:border-0">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-700 w-28 shrink-0 mt-0.5">Online Paid (Advance)</span>
                        <span className="text-sm text-emerald-700 font-extrabold flex-1">
                          ₹{Number(selected.online_paid_amount || (selected.payment_method === 'prepaid' ? selected.price : 0)).toLocaleString('en-IN')}
                        </span>
                      </div>
                      {selected.payment_method === 'partial' && (
                        <div className="flex items-start gap-3 py-1.5 border-b border-gray-100 last:border-0">
                          <span className="text-[10px] font-bold uppercase tracking-widest text-blue-700 w-28 shrink-0 mt-0.5">Remaining COD</span>
                          <span className="text-sm text-blue-700 font-extrabold flex-1">
                            ₹{Math.max(0, Number(selected.price || 0) - Number(selected.online_paid_amount || 0)).toLocaleString('en-IN')}
                          </span>
                        </div>
                      )}
                      {selected.transaction_id && (
                        <DetailRow label="Transaction / UTR" value={selected.transaction_id} />
                      )}
                    </>
                  )}
                </div>

                {selected.relief_percentage != null && (
                  <div className="flex items-start gap-3 py-2 border-b border-gray-50">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 w-28 shrink-0 mt-0.5">Relief %</span>
                    <span className="text-sm font-black text-emerald-600">{selected.relief_percentage}%</span>
                  </div>
                )}
                <DetailRow label="Call Date" value={selected.reminderAt ? new Date(selected.reminderAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null} />

                <SectionHead label="Activity & Notes" />
                <div className="space-y-2 mb-3 max-h-48 overflow-y-auto pr-1">
                  {(() => {
                    const taskNoteTexts = new Set([
                      ...(selected.task?.notes || []).map(tn => tn.text?.trim()),
                      ...(selected.lead?.notes || []).map(ln => ln.text?.trim())
                    ].filter(Boolean));

                    const verificationOnlyNotes = (selected.notes || []).filter(n => {
                      if (!n?.text) return false;
                      return !taskNoteTexts.has(n.text.trim());
                    });

                    return verificationOnlyNotes.length > 0 ? (
                      verificationOnlyNotes
                        .filter((n, idx, arr) => arr.findIndex(t => (t._id && t._id === n._id) || (t.text === n.text && t.createdAt === n.createdAt)) === idx)
                        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
                        .map((n, i) => (
                          <div key={i} className="p-2.5 rounded-xl bg-gray-50 border border-gray-100 text-xs">
                            <p className="text-gray-700 font-medium whitespace-pre-wrap">{n.text}</p>
                            <div className="flex justify-between items-center mt-1.5 text-[9px] text-gray-400 font-medium">
                              <span>{new Date(n.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                              {n.createdBy?.name && <span className="text-green-600 font-bold capitalize">By {n.createdBy.name}</span>}
                            </div>
                          </div>
                        ))
                    ) : (
                      <p className="text-xs text-gray-400 italic text-center py-2">No notes yet</p>
                    );
                  })()}
                </div>

                <div className="p-3 rounded-2xl bg-gray-50 border border-gray-100 mb-2">
                  <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2">Add Note</p>
                  <textarea value={noteText} onChange={e => setNoteText(e.target.value)} rows={2}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-green-400 transition mb-2"
                    placeholder="Type notes or updates here..." />
                  <button onClick={handleAddNote} disabled={!noteText.trim() || noteLoading}
                    className="w-full py-2 bg-green-600 text-white text-xs font-bold rounded-xl hover:bg-green-700 disabled:opacity-50 transition shadow-sm flex items-center justify-center gap-2">
                    {noteLoading ? (
                      <>
                        <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        Saving Note...
                      </>
                    ) : (
                      'Save Note'
                    )}
                  </button>
                </div>
              </>
            )}
          </div>

          {!editMode && (
            <div className="px-5 py-4 border-t border-gray-50 flex flex-col gap-2 shrink-0 bg-white">
              {selected?.status === 'on_hold' ? (
                <div className="space-y-2">
                  <button onClick={() => handleStatusUpdate('pending')} disabled={updating}
                    className="w-full py-3 rounded-xl text-xs font-bold text-white flex items-center justify-center gap-2 transition-all hover:scale-[1.02] active:scale-[0.98] shadow-md bg-gradient-to-r from-blue-500 to-blue-600 disabled:opacity-50">
                    Move to Verification
                  </button>
                  <button onClick={(e) => handleDelete(selected._id, e)}
                    className="w-full py-3 rounded-xl text-[10px] font-bold text-rose-600 bg-rose-50 border border-rose-100 transition-all hover:bg-rose-100 active:scale-[0.98] flex items-center justify-center gap-2">
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                      <path d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                    </svg>
                    DELETE RECORD
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex gap-2">
                    <button onClick={() => handleStatusUpdate('dispatch')} disabled={updating}
                      className="flex-1 py-3 rounded-xl text-xs font-bold text-white flex items-center justify-center gap-2 transition-all hover:scale-[1.02] active:scale-[0.98] shadow-md shadow-emerald-900/10 bg-gradient-to-r from-emerald-500 to-emerald-600 disabled:opacity-50">
                      <VerifyIcon /> Dispatch
                    </button>
                    {showOnHoldPicker ? (
                      <div className="flex-[1.5] flex flex-col gap-1.5 bg-gray-50 p-2.5 rounded-xl border border-gray-200">
                        <input placeholder="Reason (e.g. call back later)" value={onHoldReason} onChange={e => setOnHoldReason(e.target.value)}
                          className="w-full bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-[11px] focus:outline-none focus:ring-1 focus:ring-gray-400" />
                        <input type="date" value={onHoldDate} onChange={e => setOnHoldDate(e.target.value)}
                          min={new Date().toISOString().slice(0, 10)}
                          className="w-full bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-[11px] focus:outline-none" />
                        <div className="flex gap-1.5">
                          <button onClick={() => { handleStatusUpdate('on_hold', onHoldDate, onHoldReason); setShowOnHoldPicker(false); setOnHoldReason(''); setOnHoldDate(''); }}
                            disabled={!onHoldDate || !onHoldReason}
                            className="flex-1 py-1.5 bg-gray-800 text-white text-[10px] font-bold rounded-lg disabled:opacity-40 transition">
                            Confirm
                          </button>
                          <button onClick={() => { setShowOnHoldPicker(false); setOnHoldReason(''); setOnHoldDate(''); }} className="px-2 text-gray-400 hover:text-gray-600 text-sm">×</button>
                        </div>
                      </div>
                    ) : (
                      <button onClick={() => setShowOnHoldPicker(true)}
                        className="flex-1 py-2.5 rounded-xl text-xs font-bold text-white flex items-center justify-center gap-2 transition-opacity hover:opacity-90 bg-gradient-to-r from-gray-500 to-gray-600">
                        On Hold
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Detail Modal (Mobile) */}
      {selected && (
        <div className="lg:hidden">
          <Modal hideHeader={true} onClose={() => { setSelected(null); setEditMode(false); }}>
            <div className="-mx-4 -mt-4 mb-5 px-6 py-6 rounded-b-3xl relative" style={{ background: 'linear-gradient(135deg, #064e3b, #065f46)' }}>
              <button onClick={() => { setSelected(null); setEditMode(false); }}
                className="absolute right-4 top-4 w-7 h-7 flex items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20 transition-all text-xl">
                ×
              </button>
              <div className="flex items-center gap-4 pr-8">
                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center text-xl font-bold text-white shadow-xl ${getAvatarColor(selected._id)}`}>
                  {initials(selected.lead?.name || selected.title)}
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-white font-bold text-lg tracking-tight truncate">{selected.name || selected.lead?.name || selected.title}</h3>
                  <p className="text-emerald-300/70 text-sm font-medium">{selected.phone || selected.lead?.phone}</p>
                </div>
              </div>
            </div>

            <div className="space-y-0 px-2">
              {editMode ? (
                <form onSubmit={handleSave} className="space-y-4">
                  <div className="grid grid-cols-1 gap-3">
                    <div><label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Name</label>
                      <input className={`${inputCls} mt-1`} value={editForm.name} onChange={e => sf('name', e.target.value)} /></div>
                    <div><label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Phone</label>
                      <input className={`${inputCls} mt-1`} value={editForm.phone} onChange={e => sf('phone', e.target.value)} /></div>
                    <div><label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Problem</label>
                      <textarea rows={1} className={`${inputCls} mt-1`} value={editForm.problem} onChange={e => sf('problem', e.target.value)} /></div>
                    <div className="grid grid-cols-3 gap-2">
                      <input type="number" placeholder="Age" className={inputCls} value={editForm.age} onChange={e => sf('age', e.target.value)} />
                      <input type="number" placeholder="Wt" className={inputCls} value={editForm.weight} onChange={e => sf('weight', e.target.value)} />
                      <input type="number" step="0.1" placeholder="Ht" className={inputCls} value={editForm.height} onChange={e => sf('height', e.target.value)} />
                    </div>
                  </div>
                  <div className="flex gap-2 pt-2 pb-2">
                    <button type="submit" disabled={saving} className="flex-1 py-3 rounded-xl text-sm font-bold text-white bg-green-600 shadow-md">Save</button>
                    <button type="button" onClick={() => setEditMode(false)} className="flex-1 py-3 rounded-xl text-sm font-bold text-gray-500 bg-gray-100">Cancel</button>
                  </div>
                </form>
              ) : (
                <>
                  <SectionHead label="Customer Info" />
                  <DetailRow label="Task" value={selected.title} />
                  <div className="flex items-start gap-3 py-2 border-b border-gray-50 last:border-0">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 w-28 shrink-0 mt-0.5">Patient Type</span>
                    <span className="text-sm text-gray-800 font-medium capitalize flex-1">
                      {isOldPatientVerification(selected)
                        ? <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 text-xs font-black uppercase"><span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />{getKitText(getDisplayKit(selected))} (Returning)</span>
                        : <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 text-xs font-black uppercase"><span className="w-2 h-2 rounded-full bg-blue-500" />New Patient</span>
                      }
                    </span>
                    <button type="button" onClick={() => { setSelectedPatientType(isOldPatientVerification(selected) ? String(getDisplayKit(selected) || 2) : 'new'); setShowPatientTypeModal(true); }}
                      className="text-[10px] font-bold text-green-600 hover:bg-green-50 px-2 py-0.5 rounded border border-green-200 transition">
                      Change
                    </button>
                  </div>
                  {/* Employee who added to Verification */}
                  <div className="flex items-start gap-3 py-2 border-b border-gray-50">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 w-28 shrink-0 mt-0.5">Closer / Owner</span>
                    <span className="flex-1">
                      {selected.assignedTo?.name ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-green-50 border border-green-200 text-green-800 text-xs font-black">
                          <svg className="w-3 h-3 text-green-600" fill="currentColor" viewBox="0 0 24 24"><path d="M12 12c2.7 0 4.8-2.1 4.8-4.8S14.7 2.4 12 2.4 7.2 4.5 7.2 7.2 9.3 12 12 12zm0 2.4c-3.2 0-9.6 1.6-9.6 4.8v2.4h19.2v-2.4c0-3.2-6.4-4.8-9.6-4.8z"/></svg>
                          {selected.assignedTo.name}
                        </span>
                      ) : <span className="text-sm text-gray-400">—</span>}
                    </span>
                  </div>
                  <DetailRow label="Problem" value={selected.problem} />
                  <DetailRow label="Duration" value={selected.problemDuration} />

                  <SectionHead label="Address Details" />
                  <DetailRow label="City/Village" value={selected.cityVillage} />
                  <DetailRow label="Pincode" value={selected.pincode} />
                  <DetailRow label="Landmark" value={selected.landmark} />

                  <SectionHead label="Payment & Order" />
                  <div className="p-3 bg-gray-50/80 rounded-2xl border border-gray-100 space-y-2 mb-2">
                    <div className="flex items-center justify-between pb-1.5 border-b border-gray-100">
                      <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400">Payment Status</span>
                      {selected.payment_method === 'prepaid' ? (
                        <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-black flex items-center gap-1">
                          ⚡ ONLINE PAID
                        </span>
                      ) : selected.payment_method === 'partial' ? (
                        <span className="px-2 py-0.5 rounded-lg bg-blue-100 text-blue-800 border border-blue-300 text-[10px] font-black">
                          💳 PARTIAL PAID
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-black">
                          COD
                        </span>
                      )}
                    </div>
                    <DetailRow label="Order Price" value={selected.price ? `₹${Number(selected.price).toLocaleString('en-IN')}` : null} />
                    {(selected.payment_method === 'prepaid' || selected.payment_method === 'partial') && (
                      <>
                        <div className="flex items-start gap-3 py-1 border-b border-gray-100">
                          <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-700 w-28 shrink-0 mt-0.5">Online Paid</span>
                          <span className="text-xs text-emerald-700 font-extrabold flex-1">
                            ₹{Number(selected.online_paid_amount || (selected.payment_method === 'prepaid' ? selected.price : 0)).toLocaleString('en-IN')}
                          </span>
                        </div>
                        {selected.payment_method === 'partial' && (
                          <div className="flex items-start gap-3 py-1 border-b border-gray-100">
                            <span className="text-[10px] font-bold uppercase tracking-widest text-blue-700 w-28 shrink-0 mt-0.5">Remaining COD</span>
                            <span className="text-xs text-blue-700 font-extrabold flex-1">
                              ₹{Math.max(0, Number(selected.price || 0) - Number(selected.online_paid_amount || 0)).toLocaleString('en-IN')}
                            </span>
                          </div>
                        )}
                        {selected.transaction_id && (
                          <DetailRow label="UTR / Txn ID" value={selected.transaction_id} />
                        )}
                      </>
                    )}
                  </div>
                  {selected.relief_percentage != null && (
                    <div className="flex items-start gap-3 py-2 border-b border-gray-50">
                      <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 w-28 shrink-0 mt-0.5">Relief %</span>
                      <span className="text-sm font-black text-emerald-600">{selected.relief_percentage}%</span>
                    </div>
                  )}

                  <div className="flex flex-col gap-3 pt-6 pb-4">
                    {selected?.status === 'on_hold' ? (
                      <div className="flex gap-2.5 w-full">
                        <button onClick={() => handleStatusUpdate('pending')}
                          className="flex-1 py-4 rounded-xl text-[11px] font-bold text-white shadow-lg shadow-blue-900/10 transition-all active:scale-[0.98] flex items-center justify-center gap-2 bg-gradient-to-r from-blue-500 to-blue-600">
                          MOVE TO VERIFICATION
                        </button>
                      </div>
                    ) : (
                      <div className="flex gap-2.5 w-full">
                        <button onClick={() => handleStatusUpdate('dispatch')}
                          className="flex-1 py-4 rounded-xl text-[11px] font-bold text-white shadow-lg shadow-emerald-900/10 transition-all active:scale-[0.98] flex items-center justify-center gap-2"
                          style={{ background: 'linear-gradient(135deg, #10b981, #059669)' }}>
                          <VerifyIcon className="w-4 h-4" /> DISPATCH
                        </button>
                        <button onClick={() => setEditMode(true)}
                          className="px-6 py-4 rounded-xl text-[11px] font-bold text-blue-600 bg-blue-50 border border-blue-100 transition-all active:scale-[0.98]">
                          EDIT
                        </button>
                      </div>
                    )}
                    <button onClick={(e) => handleDelete(selected._id, e)}
                      className="w-full py-3 mt-2 rounded-xl text-[10px] font-bold text-rose-600 bg-rose-50 border border-rose-100 transition-all hover:bg-rose-100 active:scale-[0.98] flex items-center justify-center gap-2">
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                        <path d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                      </svg>
                      DELETE RECORD
                    </button>
                  </div>
                </>
              )}
            </div>
          </Modal>
        </div>
      )}

      {showAssignModal && (
        <Modal title="Assign Verification Task" onClose={() => setShowAssignModal(false)}>
          <form onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            try {
              await updateVerificationRecord(selected._id, { assignedTo: assignTo });
              await load();
              await loadOnHold();
              setSelected(prev => ({ ...prev, assignedTo: allUsers.find(u => u._id === assignTo) || prev.assignedTo }));
              setShowAssignModal(false);
            } catch (err) {
              alert('Assignment failed: ' + (err.response?.data?.message || err.message));
            } finally {
              setSaving(false);
            }
          }} className="space-y-4">
            <div>
              <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest block mb-1.5">Select Verifier</label>
              <select required className={inputCls} value={assignTo} onChange={e => setAssignTo(e.target.value)}>
                <option value="">Select staff</option>
                {allUsers.map(u => <option key={u._id} value={u._id}>{u.name} ({u.role?.toUpperCase()})</option>)}
              </select>
            </div>
            <button type="submit" disabled={saving} className="w-full py-3 bg-green-600 text-white text-xs font-bold rounded-xl shadow-md transition-all">Assign Now</button>
          </form>
        </Modal>
      )}

      {showPatientTypeModal && (
        <Modal title="Change Patient Type" onClose={() => setShowPatientTypeModal(false)}>
          <form onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            try {
              const leadId = selected.lead?._id || selected.lead;
              if (selectedPatientType === 'new') {
                if (leadId) await updateLead(leadId, { status: 'new', pending_reorder_source: null });
              } else {
                if (leadId) await updateLead(leadId, { status: 'old' });
              }
              await load();
              await loadOnHold();
              const freshData = await getVerificationRecords();
              const freshRecords = Array.isArray(freshData) ? freshData : [];
              setRecords(freshRecords);
              const freshSelected = freshRecords.find(r => r._id === selected._id);
              if (freshSelected) setSelected(flattenRecord(freshSelected));
              setShowPatientTypeModal(false);
            } catch (err) {
              alert('Update failed: ' + (err.response?.data?.message || err.message));
            } finally {
              setSaving(false);
            }
          }} className="space-y-4">
            <div>
              <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest block mb-2">Select Patient Type</label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { value: 'new', label: 'New Patient', color: 'blue' },
                  { value: '2', label: '2nd Kit', color: 'amber' },
                  { value: '3', label: '3rd Kit', color: 'amber' },
                  { value: '4', label: '4th Kit', color: 'amber' },
                  { value: '5', label: '5th Kit', color: 'amber' },
                  { value: '6', label: '6th Kit', color: 'amber' },
                ].map(opt => (
                  <button key={opt.value} type="button" onClick={() => setSelectedPatientType(opt.value)}
                    className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold border-2 transition-all ${
                      selectedPatientType === opt.value
                        ? opt.color === 'blue' ? 'bg-blue-50 text-blue-700 border-blue-400 shadow-md' : 'bg-amber-50 text-amber-700 border-amber-400 shadow-md'
                        : 'bg-white text-gray-500 border-gray-100 hover:border-gray-300'
                    }`}>
                    <span className={`w-2 h-2 rounded-full ${selectedPatientType === opt.value ? (opt.color === 'blue' ? 'bg-blue-500' : 'bg-amber-500') : 'bg-gray-300'}`} />
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <button type="submit" disabled={saving}
              className="w-full py-3 bg-green-600 text-white text-xs font-bold rounded-xl shadow-md transition-all hover:bg-green-700 disabled:opacity-50">
              {saving ? 'Updating...' : 'Update Patient Type'}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
