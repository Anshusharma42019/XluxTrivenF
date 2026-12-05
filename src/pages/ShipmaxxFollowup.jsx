import React, { useState, useEffect, useCallback, Fragment, useMemo } from 'react';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { useSearchParams } from 'react-router-dom';
import * as smxSvc from '../services/shipmaxx.service';
import * as attendanceSvc from '../services/attendance.service';
import { useAuth } from '../context/AuthContext';
import api from '../api';

const PER_PAGE = 20;
const TOTAL_FU = 5;
const GAP_DAYS = 6;

const inputCls = "w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm text-gray-900 bg-gray-50 focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:border-transparent transition";

const ordinal = n => {
  const v = Number(n) + 1;
  const s = v % 10 === 1 && v % 100 !== 11 ? 'st' : v % 10 === 2 && v % 100 !== 12 ? 'nd' : v % 10 === 3 && v % 100 !== 13 ? 'rd' : 'th';
  return `${v}${s}`;
};

const ROLE_GRADIENT = [
  'from-purple-500 to-violet-600',
  'from-blue-500 to-cyan-500',
  'from-emerald-500 to-teal-500',
  'from-orange-500 to-amber-500',
  'from-rose-500 to-red-500',
];

const initials = name => (name || '').split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';

const formatDate = (value, options) => {
  if (!value) return '-';
  const date = new Date(value);
  if (isNaN(date.getTime())) return '-';
  return date.toLocaleDateString('en-IN', options);
};

const toDateInputValue = (value = new Date()) => {
  const date = new Date(value);
  if (isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

const getFollowup = (order, n) => {
  const found = (order.followups || []).find(f => f.followup_number === Number(n));
  if (found) return found;
  if (Number(n) === 1 && (!order.followups || order.followups.length === 0)) {
    return {
      followup_number: 1,
      scheduled_date: order.delivered_at || order.status_updated_at || order.createdAt || new Date(),
      completed: false,
    };
  }
  return undefined;
};

const previousFollowupsDone = (order, n) => {
  if (Number(n) <= 1) return true;
  return (order.followups || []).filter(f => f.followup_number < Number(n)).every(f => f.completed);
};

const getPendingDateStr = (order, fuNum, activeDateMode, customD) => {
  if (fuNum && fuNum !== 'replies') {
    const fu = getFollowup(order, fuNum);
    if (fu?.scheduled_date) return toDateInputValue(fu.scheduled_date);
    if (order.delivered_at) {
      const base = new Date(order.delivered_at);
      base.setDate(base.getDate() + ((Number(fuNum) - 1) * GAP_DAYS));
      return toDateInputValue(base);
    }
    return '';
  }
  if (activeDateMode === 'custom' && customD) {
    const matchedFU = (order.followups || []).find(f => !f.completed && toDateInputValue(f.scheduled_date) === customD);
    if (matchedFU?.scheduled_date) return toDateInputValue(matchedFU.scheduled_date);
  }
  const activeFU = (order.followups || []).find(f => !f.completed && previousFollowupsDone(order, f.followup_number)) || (order.followups || []).find(f => !f.completed);
  if (activeFU?.scheduled_date) return toDateInputValue(activeFU.scheduled_date);
  if (order.delivered_at) return toDateInputValue(order.delivered_at);
  if (order.status_updated_at) return toDateInputValue(order.status_updated_at);
  if (order.createdAt) return toDateInputValue(order.createdAt);
  return '';
};

const matchDateFilter = (order, mode, customD, fuNum) => {
  if (mode === 'all') return true;
  const todayStr = toDateInputValue(new Date());
  const yesterdayStr = toDateInputValue(new Date(Date.now() - 86400000));

  if (mode === 'custom') {
    if (!customD) return true;
    if (fuNum && fuNum !== 'replies') {
      const fu = getFollowup(order, fuNum);
      const d = fu?.scheduled_date ? toDateInputValue(fu.scheduled_date) : (
        order.delivered_at ? toDateInputValue(new Date(new Date(order.delivered_at).getTime() + (Number(fuNum) - 1) * GAP_DAYS * 86400000)) : ''
      );
      return d === customD;
    }
    const fus = (order.followups || []);
    if (fus.length > 0) {
      return fus.some(f => !f.completed && toDateInputValue(f.scheduled_date) === customD);
    }
    const dStr = getPendingDateStr(order, '', mode, customD);
    return dStr === customD;
  }

  const dStr = getPendingDateStr(order, fuNum, mode, customD);
  if (!dStr) return false;

  if (mode === 'today') {
    return dStr === todayStr;
  }
  if (mode === 'yesterday') {
    return dStr === yesterdayStr;
  }
  if (mode === 'overdue') {
    return dStr < todayStr;
  }
  return true;
};

const isDue = (value, inputDate) => {
  if (!value) return false;
  const date = new Date(value);
  if (!inputDate) { const t = new Date(); t.setHours(23, 59, 59, 999); return date <= t; }
  return toDateInputValue(value) <= inputDate;
};

const matchReply = (replyText, filterValue) => {
  if (!replyText) return false;
  const text = replyText.toLowerCase();
  switch (filterValue) {
    case 'हाँ, समय पर ले रहा हूँ':
      return text.includes('हाँ, समय पर ले रहा हूँ');
    case 'नहीं, नियमित नहीं':
      return text.includes('नहीं, नियमित नहीं');
    case 'आराम मिल रहा है':
      if (text.includes('कम') || text.includes('kam')) return false;
      return text.includes('आराम मिल रहा है') || text.includes('aaram mil raha hai');
    case 'कम आराम मिल रहा है':
      return text.includes('कम आराम मिल रहा है') || text.includes('kam aaram mil raha hai');
    case 'आराम नहीं है':
      return text.includes('aaram nahi') || text.includes('aaram nhi') || text.includes('fayda nahi') || text.includes('fayda nhi') || text.includes('kuch bhi aaram') || text.includes('koi aaram') || text.includes('farak nahi') || text.includes('farak nhi') || text.includes('relief nahi') || text.includes('relief nhi') || text.includes('no relief') || text.includes('नहीं पहुँचा') || text.includes('नहीं हुआ');
    case 'अगले महीने की दवाइयाँ बुक करें':
      return text.includes('अगले महीने') || text.includes('अगle महीने') || text.includes('agle mahine') || text.includes('अगले महीने की दवाइयाँ बुक करें');
    case 'डॉक्टर से बात करें':
      return text.includes('डॉक्टर से बात करें') || text.includes('doctor se baat karni hai') || text.includes('doctor se baat');
    case 'कॉल करें':
      return text.includes('call me') || text.includes('please call') || text.includes('call kr') || text.includes('call kre') || text.includes('call karo') || text.includes('cl me') || text.includes('call back') || text.includes('कॉल करें') || text.includes('बात करें') || text.includes('baat kre');
    case 'दवाई कैसे लें':
      return text.includes('kaise le') || text.includes('kaise lena') || text.includes('kaise khana') || text.includes('kaise khaye') || text.includes('sevan kaise') || text.includes('use kaise') || text.includes('how to take') || text.includes('कैसे खाएं') || text.includes('कैसे लेना');
    case 'दवाई नहीं मिली':
      return text.includes('nahi mili') || text.includes('nhi mili') || text.includes('nahi aaya') || text.includes('nhi aaya') || text.includes('not received') || text.includes('kab tak') || text.includes('kab aayega') || text.includes('delivery kab') || text.includes('नहीं मिला') || text.includes('नही मिला') || text.includes('नहीं आया') || text.includes('नही आया');
    case 'ready':
      return text.includes('ready') || text.includes('तैयार') || text.includes('taiyar') || text.includes('tayar') || text.includes('tayaar');
    default:
      return false;
  }
};

const DetailRow = ({ label, value }) =>
  value ? (
    <div className="flex items-start gap-2 sm:gap-3 py-2 border-b border-gray-50 last:border-0">
      <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-gray-400 w-20 sm:w-28 shrink-0 mt-0.5">{label}</span>
      <span className="text-xs sm:text-sm text-gray-800 font-medium flex-1">{value}</span>
    </div>
  ) : null;

const SectionHead = ({ label }) => (
  <div className="flex items-center gap-2 mt-5 mb-2">
    <span className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-500">{label}</span>
    <div className="flex-1 h-px bg-emerald-100" />
  </div>
);

export default function ShipmaxxFollowup() {
  const { user, updateUser } = useAuth();
  const isSupportStaff = user?.role === 'support';
  const canManage = user?.role === 'admin' || user?.role === 'manager';
  const [searchParams, setSearchParams] = useSearchParams();
  const [department, setDepartment] = useState('');
  const [all, setAll] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('smx_fu_all') || '[]'); } catch { return []; }
  });
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [dateFilterMode, setDateFilterMode] = useState('all');
  const [customDate, setCustomDate] = useState(() => toDateInputValue(new Date()));
  const [filterFollowupNum, setFilterFollowupNum] = useState('1');
  const [filterKit, setFilterKit] = useState('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [noteText, setNoteText] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  const [completedMap, setCompletedMap] = useState({});
  const [doneLoading, setDoneLoading] = useState(null);
  const [completedList, setCompletedList] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('smx_fu_done') || '[]'); } catch { return []; }
  });
  const [completedTotal, setCompletedTotal] = useState(0);
  const [completedPage, setCompletedPage] = useState(1);
  const [completedLoading, setCompletedLoading] = useState(false);
  const [showCompleted, setShowCompleted] = useState(false);
  const [showNotInterested, setShowNotInterested] = useState(false);
  const [notInterestedList, setNotInterestedList] = useState([]);
  const [notInterestedTotal, setNotInterestedTotal] = useState(0);
  const [notInterestedPage, setNotInterestedPage] = useState(1);
  const [notInterestedLoading, setNotInterestedLoading] = useState(false);
  const [bookedSearchAll, setBookedSearchAll] = useState([]); // all booked kits for searched phone
  const [showAddonForm, setShowAddonForm] = useState(false);
  const [addonFields, setAddonFields] = useState({ medicine: '', price: '', notes: '' });
  const [addonModalOpen, setAddonModalOpen] = useState(false);
  const [addonForm, setAddonForm] = useState({ medicine: '', price: '', notes: '', targetOrder: null });
  const [addonSaving, setAddonSaving] = useState(false);

  const openAddonModal = (order) => {
    const target = order || selected;
    if (!target) return;
    setAddonForm({
      targetOrder: target,
      medicine: target.order_items?.[0]?.name || '',
      price: target.sub_total ?? target.amount ?? '',
      notes: ''
    });
    setAddonModalOpen(true);
  };

  const handleAddonSubmit = async (e) => {
    e.preventDefault();
    if (!addonForm.targetOrder) return;
    setAddonSaving(true);
    try {
      await handleSendToVerification(addonForm.targetOrder._id, {
        medicine: addonForm.medicine,
        price: addonForm.price,
        notes: addonForm.notes,
        source: 'add_on'
      });
      setAddonModalOpen(false);
    } catch (err) {
      alert(err?.response?.data?.message || err.message);
    } finally {
      setAddonSaving(false);
    }
  };
  const [activity, setActivity] = useState([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [editFields, setEditFields] = useState({});
  const [editSaving, setEditSaving] = useState(false);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualForm, setManualForm] = useState({
    name: '', phone: '', city: '', state: '', medicine: '',
    delivered_date: '', amount: '', order_id: '', courier_name: '',
    payment_method: '', pincode: '', address: '', kit_number: 1
  });
  const [manualSaving, setManualSaving] = useState(false);
  const [autofilling, setAutofilling] = useState(false);
  const [replyFilter, setReplyFilter] = useState('all');

  const [staffFilter, setStaffFilter] = useState(() => {
    if (user?.role === 'support') return user._id || user.id || 'all';
    return 'all';
  });
  const [supportStaffList, setSupportStaffList] = useState([]);
  const [autoAssigning, setAutoAssigning] = useState(false);
  const [autoDistModalOpen, setAutoDistModalOpen] = useState(false);
  const [distAllocations, setDistAllocations] = useState({}); // { [staffId]: number }
  const [distReassignAll, setDistReassignAll] = useState(true);
  const [distDepartment, setDistDepartment] = useState('all');
  const [attStatus, setAttStatus] = useState(null);
  const [attLoading, setAttLoading] = useState(false);

  useEffect(() => {
    attendanceSvc.getTodayStatus().then(setAttStatus).catch(() => {});
  }, []);

  const handleQuickCheckIn = async () => {
    setAttLoading(true);
    try {
      const res = await attendanceSvc.checkIn();
      setAttStatus(res);
      const staffRes = await api.get('/shipmaxx/support-staff').catch(() => null);
      if (Array.isArray(staffRes?.data?.data)) setSupportStaffList(staffRes.data.data);
      await load(false);
    } catch (err) {
      alert(err.response?.data?.message || 'Check-in failed');
    } finally {
      setAttLoading(false);
    }
  };

  useEffect(() => {
    if (user?.role === 'support' && (user._id || user.id)) {
      setStaffFilter(user._id || user.id);
    }
  }, [user]);

  // Appointment Booking States
  const [apptModalOpen, setApptModalOpen] = useState(false);
  const [apptDoctors, setApptDoctors] = useState([]);
  const [apptLoading, setApptLoading] = useState(false);
  const [apptError, setApptError] = useState('');
  const [apptForm, setApptForm] = useState({
    patientName: '',
    phone: '',
    email: '',
    doctorName: '',
    appointmentDate: '',
    type: 'follow_up',
    status: 'scheduled',
    patientType: 'old',
    age: '',
    weight: '',
    problem: '',
    address: '',
    houseNo: '',
    cityVillage: '',
    postOffice: '',
    landmark: '',
    district: '',
    state: '',
    pincode: '',
    medicineDeliveryDate: '',
    notes: '',
    department: 'migraine',
    lead: null
  });

  const REPLY_OPTIONS = [
    { label: 'All Replies', value: 'any_reply' },
    { label: 'हाँ, समय पर ले रहा हूँ', value: 'हाँ, समय पर ले रहा हूँ' },
    { label: 'नहीं, नियमित नहीं', value: 'नहीं, नियमित नहीं' },
    { label: 'आराम मिल रहा है / Aaram Mil Raha Hai', value: 'आराम मिल रहा है' },
    { label: 'कम आराम मिल रहा है / Kam Aaram Mil Raha Hai', value: 'कम आराम मिल रहा है' },
    { label: 'आराम नहीं है / No Relief', value: 'आराम नहीं है' },
    { label: 'अगले महीने की दवाइयाँ बुक करें', value: 'अगले महीने की दवाइयाँ बुक करें' },
    { label: 'डॉक्टर से बात करें / Doctor Se Baat Karni Hai', value: 'डॉक्टर से बात करें' },
    { label: 'कॉल करें / Call Request', value: 'कॉल करें' },
    { label: 'दवाई कैसे लें / Dosage Inquiry', value: 'दवाई कैसे लें' },
    { label: 'दवाई नहीं मिली / Delivery Inquiry', value: 'दवाई नहीं मिली' },
    { label: 'तैयार हूँ / Ready', value: 'ready' }
  ];

  const followupNumbers = Array.from({ length: TOTAL_FU }, (_, i) => i + 1);

  const load = useCallback(async (silent = false) => {
    if (!silent && all.length === 0) { setLoading(true); setError(''); }
    try {
      const res = await smxSvc.getOrdersWithFollowUps();
      const list = Array.isArray(res.data?.data) ? res.data.data : [];
      list.sort((a, b) => {
        const da = new Date(a.delivered_at || a.status_updated_at || a.createdAt || 0).getTime();
        const db = new Date(b.delivered_at || b.status_updated_at || b.createdAt || 0).getTime();
        return db - da;
      });
      setAll(list);
      try { sessionStorage.setItem('smx_fu_all', JSON.stringify(list)); } catch {}
    } catch (e) { if (!silent && all.length === 0) setError(e?.response?.data?.message || e.message); }
    finally { setLoading(false); }
  }, [all.length]);

  const loadCompleted = useCallback(async (silent = false, pg = 1, q = '') => {
    if (!silent && completedList.length === 0) setCompletedLoading(true);
    try {
      const res = await smxSvc.getCompletedFollowUps({ page: pg, per_page: PER_PAGE, search: q || undefined });
      const dataList = Array.isArray(res.data?.data?.data) ? res.data.data.data : [];
      setCompletedList(dataList);
      setCompletedTotal(res.data?.data?.total || 0);
      if (pg === 1 && !q) {
        try { sessionStorage.setItem('smx_fu_done', JSON.stringify(dataList)); } catch {}
      }
    } catch { }
    finally { setCompletedLoading(false); }
  }, [completedList.length]);

  const loadNotInterested = useCallback(async (silent = false, pg = 1, q = '') => {
    if (!silent && notInterestedList.length === 0) setNotInterestedLoading(true);
    try {
      const res = await smxSvc.getCompletedFollowUps({ page: pg, per_page: PER_PAGE, not_interested: 'true', search: q || undefined });
      const dataList = Array.isArray(res.data?.data?.data) ? res.data.data.data : [];
      setNotInterestedList(dataList);
      setNotInterestedTotal(res.data?.data?.total || 0);
    } catch { }
    finally { setNotInterestedLoading(false); }
  }, [notInterestedList.length]);

  const syncAndLoad = async () => {
    setSyncing(true);
    try { await smxSvc.syncShipmaxx(); } catch { }
    finally { setSyncing(false); }
    await load();
  };

  const autoFetch = useCallback((silent) => {
    load(silent);
    if (showCompleted) loadCompleted(silent, completedPage, search);
    if (showNotInterested) loadNotInterested(silent, notInterestedPage, search);
  }, [load, loadCompleted, loadNotInterested, showCompleted, showNotInterested, completedPage, notInterestedPage, search]);

  useAutoRefresh(autoFetch, 15000);

  useEffect(() => {
    // Refresh user profile to ensure latest departments from admin are applied
    api.get('/users/me').then(res => {
      if (res.data?.data && updateUser) {
        updateUser(res.data.data);
      }
    }).catch(() => {});

    load(false).then(() => {
      loadCompleted(false, 1);
      loadNotInterested(false, 1);
    });
    api.get('/shipmaxx/support-staff')
      .then(res => setSupportStaffList(Array.isArray(res.data?.data) ? res.data.data : []))
      .catch(() => {});
  }, [load, loadCompleted, loadNotInterested, updateUser]);

  const openAutoDistModal = async () => {
    setAutoDistModalOpen(true);
    let staff = supportStaffList;
    try {
      const res = await api.get('/shipmaxx/support-staff');
      if (Array.isArray(res.data?.data)) {
        staff = res.data.data;
        setSupportStaffList(staff);
      }
    } catch {}

    const hasSavedPct = staff.some(s => s.followupPercentage !== null && s.followupPercentage !== undefined);
    const nextMap = {};
    if (hasSavedPct) {
      staff.forEach(s => {
        nextMap[s._id] = s.followupPercentage ?? 0;
      });
    } else {
      const present = staff.filter(s => s.isPresentToday);
      const pool = present.length > 0 ? present : staff;
      const each = pool.length > 0 ? Math.floor(100 / pool.length) : 0;
      let rem = pool.length > 0 ? 100 - each * pool.length : 0;
      staff.forEach(s => {
        if (pool.some(p => String(p._id) === String(s._id))) {
          nextMap[s._id] = each + (rem > 0 ? 1 : 0);
          if (rem > 0) rem--;
        } else {
          nextMap[s._id] = 0;
        }
      });
    }
    setDistAllocations(nextMap);
    setDistDepartment(department && department !== 'all' ? department : 'all');
    setDistReassignAll(true);
  };

  const applyEqualSplit = (presentOnly = true) => {
    const filteredStaff = supportStaffList.filter(s => {
      if (distDepartment !== 'all' && !isDeptMatch(s.departments, distDepartment)) return false;
      if (presentOnly && !s.isPresentToday) return false;
      return true;
    });
    const pool = filteredStaff.length > 0 ? filteredStaff : supportStaffList.filter(s => distDepartment === 'all' || isDeptMatch(s.departments, distDepartment));
    const nextMap = {};
    const each = pool.length > 0 ? Math.floor(100 / pool.length) : 0;
    let rem = pool.length > 0 ? 100 - each * pool.length : 0;
    supportStaffList.forEach(s => {
      if (pool.some(p => String(p._id) === String(s._id))) {
        nextMap[s._id] = each + (rem > 0 ? 1 : 0);
        if (rem > 0) rem--;
      } else {
        nextMap[s._id] = 0;
      }
    });
    setDistAllocations(nextMap);
  };

  const handleAutoAssignSubmit = async (e) => {
    e.preventDefault();
    const allocations = Object.entries(distAllocations).map(([staffId, pct]) => ({
      staffId,
      percentage: Math.max(0, Math.min(100, Number(pct) || 0)),
    }));
    const totalPct = allocations.reduce((sum, a) => sum + a.percentage, 0);
    if (totalPct <= 0) {
      alert('Please set at least one staff member above 0%.');
      return;
    }

    setAutoAssigning(true);
    try {
      const res = await api.post('/shipmaxx/followups/auto-assign', {
        allocations,
        reassignAll: distReassignAll,
        department: distDepartment === 'all' ? null : distDepartment,
      });
      setAutoDistModalOpen(false);
      alert(res.data?.message || 'Follow-ups distributed!');
      const staffRes = await api.get('/shipmaxx/support-staff').catch(() => null);
      if (Array.isArray(staffRes?.data?.data)) setSupportStaffList(staffRes.data.data);
      await load(true);
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to auto-assign');
    } finally {
      setAutoAssigning(false);
    }
  };

  // Fetch ALL booked orders for the searched phone (unlimited — Kit 3,4,5,6... all included) with debounce
  useEffect(() => {
    if (!search || !search.trim()) { setBookedSearchAll([]); return; }
    const timer = setTimeout(() => {
      smxSvc.getCompletedFollowUps({ page: 1, per_page: 500, search: search.trim() })
        .then(res => setBookedSearchAll(Array.isArray(res.data?.data?.data) ? res.data.data.data : []))
        .catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  // Re-fetch completed or not-interested list when search changes while on those tabs with debounce
  useEffect(() => {
    if (showCompleted) {
      setCompletedPage(1);
      const timer = setTimeout(() => {
        loadCompleted(false, 1, search ? search.trim() : '');
      }, 300);
      return () => clearTimeout(timer);
    }
    if (showNotInterested) {
      setNotInterestedPage(1);
      const timer = setTimeout(() => {
        loadNotInterested(false, 1, search ? search.trim() : '');
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [search, showCompleted, showNotInterested, loadCompleted, loadNotInterested]);

  // Auto-switch to Done tab when active has NO results but bookedSearchAll has matches
  useEffect(() => {
    if (!search || showCompleted) return;
    const activeMatch = all.some(o => {
      const q = search.toLowerCase();
      return (
        o.billing_customer_name?.toLowerCase().includes(q) ||
        o.billing_phone?.includes(q) ||
        o.order_id?.toString().includes(q) ||
        o.awb_code?.toLowerCase().includes(q)
      );
    });
    if (!activeMatch && bookedSearchAll.length > 0) {
      setShowCompleted(true);
      setCompletedPage(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, bookedSearchAll]);

  useEffect(() => {
    const openId = searchParams.get('openId');
    if (openId) {
      const match = all.find(o => String(o._id) === openId) || completedList.find(o => String(o._id) === openId);
      if (match) {
        setSelected(match);
        setShowCompleted(!!completedList.find(o => String(o._id) === openId));
        setSearchParams({}, { replace: true });
      } else {
        smxSvc.getOrder(openId).then(res => {
          if (res.data?.data) {
            const order = res.data.data;
            setSelected(order);
            if (order.followups?.length >= TOTAL_FU && order.followups.every(f => f.completed)) {
              setCompletedList(prev => [order, ...prev]);
              setShowCompleted(true);
            } else {
              setAll(prev => [order, ...prev.filter(o => o._id !== order._id)]);
              setShowCompleted(false);
            }
          }
        }).catch(() => {});
        setSearchParams({}, { replace: true });
      }
    }
  }, [searchParams, all, completedList, setSearchParams]);

  // Phone autofill for manual form
  useEffect(() => {
    const digits = manualForm.phone.replace(/\D/g, '');
    if (digits.length >= 10 && manualModalOpen) {
      const last10 = digits.slice(-10);
      setAutofilling(true);
      smxSvc.searchOrderByPhone(last10).then(res => {
        const d = res.data?.data;
        if (d) setManualForm(p => ({
          ...p,
          name: d.billing_customer_name || p.name,
          city: d.billing_city || p.city,
          state: d.billing_state || p.state,
          medicine: d.order_items?.[0]?.name || p.medicine,
          amount: d.sub_total || p.amount,
          delivered_date: d.delivered_at ? toDateInputValue(d.delivered_at) : (d.createdAt ? toDateInputValue(d.createdAt) : p.delivered_date),
          order_id: d.order_id || p.order_id,
          courier_name: d.courier_name || p.courier_name,
          payment_method: d.payment_method || p.payment_method,
          pincode: d.billing_pincode || p.pincode,
          address: d.billing_address || p.address,
          kit_number: d.kit_number || p.kit_number || 1,
        }));
      }).catch(() => {}).finally(() => setAutofilling(false));
    }
  }, [manualForm.phone, manualModalOpen]);

  const handleFollowUpDone = async (orderId) => {
    const oid = String(orderId);
    setDoneLoading(oid);
    try {
      const res = await smxSvc.completeFollowUp(oid, noteText ? { note: noteText } : {});
      const { completedCount, next_follow_up } = res.data.data;
      setCompletedMap(prev => ({ ...prev, [oid]: completedCount }));
      if (completedCount >= TOTAL_FU) {
        const doneOrder = selected && String(selected._id) === oid ? selected : all.find(o => String(o._id) === oid);
        setAll(prev => prev.filter(o => String(o._id) !== oid));
        if (doneOrder) { setCompletedList(prev => [{ ...doneOrder, all_followups_done: true }, ...prev]); setCompletedTotal(prev => prev + 1); }
        setSelected(null);
        return;
      }
      setAll(prev => prev.map(o => {
        if (String(o._id) !== oid) return o;
        let base = new Date();
        const updatedFUs = (o.followups || []).map(f => {
          if (f.followup_number === completedCount) return { ...f, completed: true, completed_at: new Date().toISOString() };
          if (f.followup_number > completedCount) { base = new Date(base.getTime() + GAP_DAYS * 86400000); return { ...f, scheduled_date: new Date(base).toISOString() }; }
          return f;
        });
        return { ...o, next_follow_up, followups: updatedFUs };
      }));
      if (selected?._id === orderId) {
        setSelected(prev => ({ ...prev, next_follow_up }));
        smxSvc.getOrderActivity(oid).then(r => setActivity(Array.isArray(r.data?.data) ? r.data.data : [])).catch(() => {});
      }
    } catch (e) { setError(e?.response?.data?.message || e.message); }
    finally { setDoneLoading(null); }
  };

  const handleSendToVerification = async (oid, customPayload = {}) => {
    const isAddon = customPayload?.source === 'add_on';
    const confirmMsg = isAddon
      ? `Send Add-on Order (Amount: ₹${customPayload.price || 'N/A'}) to Verification?`
      : 'Send this customer back to Verification for a new cycle?';
    if (!window.confirm(confirmMsg)) return;
    setDoneLoading(String(oid));
    try {
      await smxSvc.sendToVerification(oid, customPayload);
      const orderData = (selected && String(selected._id) === String(oid)) ? selected : all.find(o => String(o._id) === String(oid));
      setAll(prev => prev.filter(o => String(o._id) !== String(oid)));
      if (orderData) {
        const sentOrder = { ...orderData, sent_to_verification: true };
        setCompletedList(prev => {
          const exists = prev.some(o => String(o._id) === String(oid));
          if (exists) return prev.map(o => String(o._id) === String(oid) ? sentOrder : o);
          setCompletedTotal(t => t + 1);
          return [sentOrder, ...prev];
        });
      }
      if (selected && String(selected._id) === String(oid)) setSelected(prev => prev ? { ...prev, sent_to_verification: true } : prev);
    } catch (e) { alert(e?.response?.data?.message || e.message); }
    finally { setDoneLoading(null); }
  };

  const handleToggleNotInterested = async (oid, markNotInterested = true) => {
    const idStr = String(oid);
    let reason = '';
    if (markNotInterested) {
      const input = window.prompt('Mark as "No Medicine Needed" (stops future follow-ups).\nOptional reason / note:', noteText.trim() || 'Ab dawa nahi chahiye');
      if (input === null) return; // cancelled
      reason = input.trim();
    } else {
      if (!window.confirm('Restore this customer back to active pending follow-ups?')) return;
    }

    setDoneLoading(idStr);
    try {
      const res = await smxSvc.toggleNotInterested(idStr, markNotInterested, reason);
      const updatedOrder = res.data?.data;
      if (markNotInterested) {
        const orderData = (selected && String(selected._id) === idStr) ? selected : all.find(o => String(o._id) === idStr);
        setAll(prev => prev.filter(o => String(o._id) !== idStr));
        setCompletedList(prev => prev.filter(o => String(o._id) !== idStr));
        if (orderData) {
          const stoppedOrder = {
            ...orderData,
            ...(updatedOrder || {}),
            not_interested: true,
            followup_done: true,
          };
          setNotInterestedList(prev => {
            const exists = prev.some(o => String(o._id) === idStr);
            if (exists) return prev.map(o => String(o._id) === idStr ? stoppedOrder : o);
            setNotInterestedTotal(t => t + 1);
            return [stoppedOrder, ...prev];
          });
        }
        setSelected(null);
      } else {
        setNotInterestedList(prev => prev.filter(o => String(o._id) !== idStr));
        setNotInterestedTotal(t => Math.max(0, t - 1));
        setCompletedList(prev => prev.filter(o => String(o._id) !== idStr));
        setSelected(null);
        await load(true);
      }
    } catch (e) {
      alert(e?.response?.data?.message || e.message);
    } finally {
      setDoneLoading(null);
    }
  };

  const saveNote = async () => {
    if (!selected || !noteText.trim()) return;
    setNoteSaving(true);
    try {
      const res = await smxSvc.saveOrderNote(selected._id, noteText, 'followup');
      const newComments = res.data.data;
      setAll(prev => prev.map(o => String(o._id) === String(selected._id) ? { ...o, comments: newComments } : o));
      setSelected(prev => ({ ...prev, comments: newComments }));
      setNoteText('');
    } catch (e) { alert('Failed: ' + (e?.response?.data?.message || e.message)); }
    finally { setNoteSaving(false); }
  };

  const saveContact = async () => {
    if (!selected) return;
    setEditSaving(true);
    try {
      await smxSvc.updateOrderContact(selected._id, editFields);
      const updated = { ...selected, ...editFields };
      setSelected(updated);
      setAll(prev => prev.map(o => String(o._id) === String(selected._id) ? { ...o, ...editFields } : o));
      setEditMode(false);
    } catch (e) { alert('Failed: ' + (e?.response?.data?.message || e.message)); }
    finally { setEditSaving(false); }
  };

  const handleMarkReplyRead = async (e, id) => {
    e.stopPropagation();
    setAll(prev => prev.map(o => String(o._id) === String(id) ? { ...o, interakt_reply_read: true } : o));
    try {
      await api.patch(`/shipmaxx/orders/${id}/read-reply`);
    } catch(e) {
      console.error(e);
      setAll(prev => prev.map(o => String(o._id) === String(id) ? { ...o, interakt_reply_read: false } : o));
    }
  };

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    setManualSaving(true);
    const addedKitNum = Number(manualForm.kit_number) || 1;
    try {
      const res = await smxSvc.createManualFollowup(manualForm);
      const createdOrder = res?.data?.data;
      if (createdOrder) {
        setAll(prev => [createdOrder, ...prev.filter(o => String(o._id) !== String(createdOrder._id))]);
      }
      setManualModalOpen(false);
      setManualForm({ name: '', phone: '', city: '', state: '', medicine: '', delivered_date: '', amount: '', order_id: '', courier_name: '', payment_method: '', pincode: '', address: '', kit_number: 1 });
      
      // Auto-switch to the kit section that was added
      setFilterKit(String(addedKitNum >= 5 ? '5' : addedKitNum));
      setFilterFollowupNum('1');
      setShowCompleted(false);
      setDateFilterMode('all');
      setPage(1);

      await syncAndLoad();
    } catch (err) { alert(err?.response?.data?.message || err.message); }
    finally { setManualSaving(false); }
  };

  // Load Doctors list for Appointment modal
  useEffect(() => {
    if (apptModalOpen && apptDoctors.length === 0) {
      api.get('/users', { params: { role: 'doctor' } })
        .then(res => {
          const list = res.data?.data?.results || res.data?.data?.users || (Array.isArray(res.data?.data) ? res.data.data : []);
          setApptDoctors(list);
        })
        .catch(() => {});
    }
  }, [apptModalOpen, apptDoctors.length]);

  const openBookAppointment = () => {
    if (!selected) return;
    const deliveryDate = selected.delivered_date || selected.delivered_at;
    const deliveryDateStr = deliveryDate ? new Date(deliveryDate).toISOString().split('T')[0] : '';
    const cleanPhone = String(selected.billing_phone || '').replace(/\D/g, '');

    setApptForm({
      patientName: selected.billing_customer_name || '',
      phone: cleanPhone,
      email: selected.billing_email || '',
      doctorName: '',
      appointmentDate: new Date(Date.now() + 86400000).toISOString().split('T')[0], // tomorrow
      type: 'follow_up',
      status: 'scheduled',
      patientType: 'old',
      age: selected.verification_id?.age || selected.lead_id?.age || selected.age || selected.verification_age || '',
      weight: selected.verification_id?.weight || selected.lead_id?.weight || selected.weight || selected.verification_weight || '',
      problem: selected.verification_problem || selected.problem || selected.lead_id?.problem || '',
      houseNo: '',
      address: selected.billing_address || '',
      cityVillage: selected.billing_city || '',
      postOffice: '',
      landmark: '',
      district: '',
      state: selected.billing_state || '',
      pincode: String(selected.billing_pincode || ''),
      medicineDeliveryDate: deliveryDateStr,
      notes: '',
      department: selected.lead_id?.department || 'migraine',
      lead: selected.lead_id?._id || selected.lead_id || null
    });
    setApptError('');
    setApptModalOpen(true);
  };

  const handleApptSubmit = async (e) => {
    e.preventDefault();
    if (!apptForm.doctorName) {
      setApptError('Please select a doctor');
      return;
    }
    setApptLoading(true);
    setApptError('');
    try {
      await api.post('/appointments', apptForm);
      setApptModalOpen(false);
      alert('Appointment booked successfully!');
    } catch (err) {
      setApptError(err.response?.data?.message || 'Failed to book appointment');
    } finally {
      setApptLoading(false);
    }
  };

  const handleSelect = (order) => {
    setSelected(order); setNoteText(''); setActivity([]); setEditMode(false); setEditFields({});
    setShowAddonForm(false);
    setAddonFields({
      medicine: order.order_items?.[0]?.name || '',
      price: order.sub_total || '',
      notes: ''
    });
    setActivityLoading(true);
    smxSvc.getOrderActivity(order._id)
      .then(res => setActivity(Array.isArray(res.data?.data) ? res.data.data : []))
      .catch(() => setActivity([]))
      .finally(() => setActivityLoading(false));
  };

  const isDeptMatch = (allowedDepts, targetDept) => {
    if (!allowedDepts || !Array.isArray(allowedDepts) || allowedDepts.length === 0) return false;
    const normTarget = String(targetDept || 'migraine').toLowerCase().trim();
    const targetKey = normTarget.startsWith('migrain') ? 'migraine' : (normTarget.includes('pile') || normTarget.includes('gastro') || normTarget.includes('bawasir') ? 'piles' : normTarget);
    return allowedDepts.some(d => {
      const normD = String(d).toLowerCase().trim();
      const key = normD.startsWith('migrain') ? 'migraine' : (normD.includes('pile') || normD.includes('gastro') || normD.includes('bawasir') ? 'piles' : normD);
      return key === targetKey;
    });
  };

  const currentUserId = user?._id || user?.id;
  const activeStaffFilter = isSupportStaff ? currentUserId : staffFilter;

  // Base list of orders scoped by active staff & allowed disease/departments
  const staffScopedAll = useMemo(() => {
    let list = all;
    if (activeStaffFilter !== 'all') {
      list = list.filter(o => {
        const assignedId = o.support_staff?._id || o.support_staff || o.followups?.find(f => !f.completed)?.staff?._id || o.followups?.find(f => !f.completed)?.staff;
        if (activeStaffFilter === 'unassigned') return !assignedId;
        return String(assignedId) === String(activeStaffFilter);
      });
    }
    // Support role: strictly enforce assigned department access from user profile (Admin set)
    if (isSupportStaff) {
      if (user?.departments && user.departments.length > 0) {
        list = list.filter(o => isDeptMatch(user.departments, o.department));
      }
    }
    // Admin / Manager department filter
    if (department && department !== 'all') {
      list = list.filter(o => isDeptMatch([department], o.department));
    }
    return list;
  }, [all, activeStaffFilter, isSupportStaff, user?.departments, department]);

  const dueCounts = followupNumbers.reduce((acc, n) => {
    acc[n] = staffScopedAll.filter(o => {
      const allFUs = (o.followups || []);
      const completedCount = completedMap[o._id] ?? allFUs.filter(f => f.completed).length;
      if (completedCount >= TOTAL_FU || o.sent_to_verification || o.followup_done) return false;
      const fu = getFollowup(o, n);
      return fu && !fu.completed && previousFollowupsDone(o, n);
    }).length;
    return acc;
  }, {});

  const stageDateCounts = useMemo(() => {
    return followupNumbers.reduce((acc, n) => {
      acc[n] = staffScopedAll.filter(o => {
        const allFUs = (o.followups || []);
        const completedCount = completedMap[o._id] ?? allFUs.filter(f => f.completed).length;
        if (completedCount >= TOTAL_FU || o.sent_to_verification || o.followup_done) return false;
        const fu = getFollowup(o, n);
        if (!fu || fu.completed) return false;
        if (dateFilterMode !== 'custom' && !previousFollowupsDone(o, n)) return false;
        if (dateFilterMode === 'all') return true;
        return matchDateFilter(o, dateFilterMode, customDate, String(n));
      }).length;
      return acc;
    }, {});
  }, [staffScopedAll, completedMap, dateFilterMode, customDate]);

  const allPendingDateCount = useMemo(() => {
    return staffScopedAll.filter(o => {
      const allFUs = (o.followups || []);
      const completedCount = completedMap[o._id] ?? allFUs.filter(f => f.completed).length;
      if (completedCount >= TOTAL_FU || o.sent_to_verification || o.followup_done) return false;
      if (dateFilterMode === 'all') return true;
      return matchDateFilter(o, dateFilterMode, customDate, '');
    }).length;
  }, [staffScopedAll, completedMap, dateFilterMode, customDate]);

  const tabOrders = staffScopedAll.filter(o => {
    const allFUs = (o.followups || []);
    const completedCount = completedMap[o._id] ?? allFUs.filter(f => f.completed).length;
    if (completedCount >= TOTAL_FU || o.sent_to_verification || o.followup_done) return false;

    // When searching: bypass tab/date filter — show ALL matching orders across all followup numbers
    if (search) {
      const q = search.toLowerCase();
      return (
        o.billing_customer_name?.toLowerCase().includes(q) ||
        o.billing_phone?.includes(q) ||
        o.order_id?.toString().includes(q) ||
        o.awb_code?.toLowerCase().includes(q)
      );
    }

    if (filterFollowupNum === 'replies') {
      if (!o.interakt_reply_text || o.interakt_reply_read) return false;
      if (replyFilter !== 'any_reply' && !matchReply(o.interakt_reply_text, replyFilter)) return false;
    } else if (filterFollowupNum) {
      const fu = getFollowup(o, filterFollowupNum);
      if (!fu || fu.completed) return false;
      if (dateFilterMode !== 'custom' && !previousFollowupsDone(o, filterFollowupNum)) return false;
    }
    return true;
  });

  const matchKitFilter = (order, mode) => {
    if (mode === 'all') return true;
    const k = order.kit_number || 1;
    if (mode === 'new' || mode === '1') return k === 1;
    if (mode === 'old') return k >= 2;
    if (mode === '5') return k >= 5;
    return k === Number(mode);
  };

  const kitFilteredOrders = tabOrders.filter(o => matchKitFilter(o, filterKit));

  const filtered = kitFilteredOrders.filter(o => {
    if (search) return true;
    return matchDateFilter(o, dateFilterMode, customDate, filterFollowupNum);
  });

  const totalPages = Math.ceil(filtered.length / PER_PAGE);
  const paged = filtered.slice((page - 1) * PER_PAGE, page * PER_PAGE);

  // Booked kits matching search — uses bookedSearchAll (fetches up to 500, so Kit 3,4,5,6... all included)
  const bookedSearchMatches = bookedSearchAll;

  // Base completedList filtered by staff department access and search term
  const baseCompletedList = completedList.filter(o => {
    if (isSupportStaff) {
      if (!isDeptMatch(user?.departments, o.department)) return false;
    }
    if (department && department !== 'all') {
      if (!isDeptMatch([department], o.department)) return false;
    }
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      o.billing_customer_name?.toLowerCase().includes(q) ||
      o.billing_phone?.includes(q) ||
      o.order_id?.toString().includes(q) ||
      o.awb_code?.toLowerCase().includes(q)
    );
  });

  // Filter completedList by kit filter
  const kitCompletedList = baseCompletedList.filter(o => matchKitFilter(o, filterKit));

  // Filter completedList by date filter for Done tab rendering
  const displayCompletedList = kitCompletedList.filter(o => {
    if (search) return true;
    if (dateFilterMode === 'all') return true;
    const dStr = o.completed_at ? toDateInputValue(o.completed_at) : (o.delivered_at ? toDateInputValue(o.delivered_at) : (o.createdAt ? toDateInputValue(o.createdAt) : ''));
    if (!dStr) return true;
    const todayStr = toDateInputValue(new Date());
    const yesterdayStr = toDateInputValue(new Date(Date.now() - 86400000));
    if (dateFilterMode === 'today') return dStr === todayStr;
    if (dateFilterMode === 'yesterday') return dStr === yesterdayStr;
    if (dateFilterMode === 'overdue') return dStr < todayStr;
    if (dateFilterMode === 'custom') return customDate ? dStr === customDate : true;
    return true;
  });

  const todayStr = toDateInputValue(new Date());
  const yesterdayStr = toDateInputValue(new Date(Date.now() - 86400000));

  // Current base list for kit filter pill counts (across all dates in active tab)
  const currentBaseList = showCompleted ? baseCompletedList : tabOrders;

  // Current list for date filter pill counts (for the active tab and active kit)
  const dateBaseList = showCompleted ? kitCompletedList : kitFilteredOrders;

  const newKitsCount = currentBaseList.filter(o => (o.kit_number || 1) === 1).length;
  const oldKitsCount = currentBaseList.filter(o => (o.kit_number || 1) >= 2).length;

  const todayPendingCount = dateBaseList.filter(o => {
    if (showCompleted) {
      const d = o.completed_at ? toDateInputValue(o.completed_at) : (o.delivered_at ? toDateInputValue(o.delivered_at) : (o.createdAt ? toDateInputValue(o.createdAt) : ''));
      return d ? d === todayStr : false;
    }
    return matchDateFilter(o, 'today', customDate, filterFollowupNum);
  }).length;

  const yesterdayPendingCount = dateBaseList.filter(o => {
    if (showCompleted) {
      const d = o.completed_at ? toDateInputValue(o.completed_at) : (o.delivered_at ? toDateInputValue(o.delivered_at) : (o.createdAt ? toDateInputValue(o.createdAt) : ''));
      return d ? d === yesterdayStr : false;
    }
    return matchDateFilter(o, 'yesterday', customDate, filterFollowupNum);
  }).length;

  const overduePendingCount = dateBaseList.filter(o => {
    if (showCompleted) {
      const d = o.completed_at ? toDateInputValue(o.completed_at) : (o.delivered_at ? toDateInputValue(o.delivered_at) : (o.createdAt ? toDateInputValue(o.createdAt) : ''));
      return d && d < todayStr;
    }
    return matchDateFilter(o, 'overdue', customDate, filterFollowupNum);
  }).length;

  const customDatePendingCount = dateBaseList.filter(o => {
    if (showCompleted) {
      const d = o.completed_at ? toDateInputValue(o.completed_at) : (o.delivered_at ? toDateInputValue(o.delivered_at) : (o.createdAt ? toDateInputValue(o.createdAt) : ''));
      return customDate ? d === customDate : false;
    }
    return matchDateFilter(o, 'custom', customDate, filterFollowupNum);
  }).length;

  const allDatesPendingCount = dateBaseList.length;

  const unreadRepliesCount = staffScopedAll.filter(o => !!o.interakt_reply_text && !o.interakt_reply_read && !o.sent_to_verification && !o.followup_done && (completedMap[o._id] ?? (o.followups||[]).filter(f=>f.completed).length) < TOTAL_FU).length;

  return (
    <div className="min-h-full bg-glow pb-10 px-3 sm:px-6 lg:px-8 space-y-4 pt-3">

      {/* ── Attendance Check-in Banner for Support Staff ── */}
      {isSupportStaff && (!attStatus || !attStatus.checkIn) && (
        <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-red-500 rounded-2xl p-4 text-white shadow-lg flex flex-col sm:flex-row items-center justify-between gap-3 animate-slide-up">
          <div className="flex items-center gap-3 text-center sm:text-left">
            <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <div>
              <h4 className="font-black text-sm uppercase tracking-wide">Attendance Required for Today's Follow-ups</h4>
              <p className="text-xs text-white/90">Aapki aaj ki attendance mark nahi hai. Scheduled follow-ups auto-assign hone aur handle karne ke liye check-in karein.</p>
            </div>
          </div>
          <button
            onClick={handleQuickCheckIn}
            disabled={attLoading}
            className="px-5 py-2.5 rounded-xl bg-white text-orange-700 hover:bg-orange-50 font-black text-xs uppercase tracking-wider shadow-md active:scale-95 transition shrink-0 cursor-pointer disabled:opacity-50"
          >
            {attLoading ? 'Checking In...' : 'Clock In / Mark Attendance'}
          </button>
        </div>
      )}

      {/* ── Main Stage Navigation Bar ── */}
      <div className="bg-white rounded-2xl border border-gray-100 p-1.5 shadow-xs overflow-x-auto no-scrollbar flex items-center gap-1.5">
        <button
          onClick={() => { setShowCompleted(false); setShowNotInterested(false); setFilterFollowupNum(''); setPage(1); }}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 whitespace-nowrap cursor-pointer ${
            !showCompleted && !showNotInterested && !filterFollowupNum
              ? 'bg-gray-900 text-white shadow-sm'
              : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
          }`}
        >
          <span>All Pending</span>
          <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
            !showCompleted && !showNotInterested && !filterFollowupNum ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-700'
          }`}>
            {dateFilterMode === 'all' ? staffScopedAll.length : allPendingDateCount}
          </span>
        </button>

        {followupNumbers.map(n => {
          const isAct = !showCompleted && !showNotInterested && filterFollowupNum === String(n);
          const count = dateFilterMode === 'all' ? (dueCounts[n] || 0) : (stageDateCounts[n] || 0);
          return (
            <button
              key={n}
              onClick={() => { setShowCompleted(false); setShowNotInterested(false); setFilterFollowupNum(String(n)); setPage(1); }}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 whitespace-nowrap cursor-pointer ${
                isAct
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
              }`}
            >
              <span className={`w-4.5 h-4.5 rounded-full flex items-center justify-center text-[10px] font-black ${
                isAct ? 'bg-white text-emerald-700' : 'bg-emerald-100 text-emerald-700'
              }`}>
                {n}
              </span>
              <span>{ordinal(n - 1)} Call</span>
              <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                isAct ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-700'
              }`}>
                {count}
              </span>
            </button>
          );
        })}

        <button
          onClick={() => { setShowCompleted(false); setShowNotInterested(false); setFilterFollowupNum('replies'); setPage(1); }}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 whitespace-nowrap cursor-pointer ${
            !showCompleted && !showNotInterested && filterFollowupNum === 'replies'
              ? 'bg-sky-600 text-white shadow-sm'
              : 'text-sky-700 hover:bg-sky-50'
          }`}
        >
          <span>Replies</span>
          <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
            !showCompleted && !showNotInterested && filterFollowupNum === 'replies' ? 'bg-white/20 text-white' : 'bg-sky-100 text-sky-800'
          }`}>
            {unreadRepliesCount}
          </span>
        </button>

        <div className="flex items-center gap-1.5 ml-auto shrink-0">
          <button
            onClick={() => { setShowNotInterested(true); setShowCompleted(false); setNotInterestedPage(1); loadNotInterested(false, 1, search); }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 whitespace-nowrap cursor-pointer ${
              showNotInterested
                ? 'bg-rose-600 text-white shadow-sm'
                : 'text-rose-700 hover:bg-rose-50'
            }`}
          >
            <span>No Medicine</span>
            <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
              showNotInterested ? 'bg-white/20 text-white' : 'bg-rose-100 text-rose-800'
            }`}>
              {notInterestedTotal}
            </span>
          </button>

          <button
            onClick={() => { setShowCompleted(true); setShowNotInterested(false); setCompletedPage(1); loadCompleted(false, 1, search); }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 whitespace-nowrap cursor-pointer ${
              showCompleted
                ? 'bg-gray-800 text-white shadow-sm'
                : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
            }`}
          >
            <span>Done</span>
            <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
              showCompleted ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-700'
            }`}>
              {completedTotal}
            </span>
          </button>
        </div>
      </div>

      {/* ── Streamlined Unified Sub-Filters & Command Bar ── */}
      <div className="bg-white rounded-2xl border border-gray-100 p-2.5 sm:p-3 shadow-xs space-y-2.5">
        {/* Row 1: Unified Filter Pills & Specific Kit Chips */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Main Filter Pills */}
          <div className="flex items-center bg-gray-50 rounded-xl p-1 border border-gray-100 overflow-x-auto no-scrollbar">
            <button
              onClick={() => { setFilterKit('all'); setDateFilterMode('all'); setPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                filterKit === 'all' && dateFilterMode === 'all'
                  ? 'bg-gray-900 text-white shadow-xs'
                  : 'text-gray-700 hover:bg-gray-200/60'
              }`}
            >
              <span>All Kits</span>
              <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${filterKit === 'all' && dateFilterMode === 'all' ? 'bg-white/20 text-white' : 'bg-gray-200 text-gray-700'}`}>
                {currentBaseList.length}
              </span>
            </button>

            <button
              onClick={() => { setFilterKit(filterKit === 'new' || filterKit === '1' ? 'all' : 'new'); setPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                filterKit === 'new' || filterKit === '1'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-emerald-800 hover:bg-emerald-100/60'
              }`}
              title="New Patients (1st Kit)"
            >
              <span>New (1st Kit)</span>
              <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${filterKit === 'new' || filterKit === '1' ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-800'}`}>
                {newKitsCount}
              </span>
            </button>

            <button
              onClick={() => { setFilterKit(filterKit === 'old' ? 'all' : 'old'); setPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                filterKit === 'old'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-indigo-800 hover:bg-indigo-100/60'
              }`}
              title="Old / Repeat Patients (2nd+ Kit)"
            >
              <span>Old (2nd+ Kit)</span>
              <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${filterKit === 'old' ? 'bg-white/20 text-white' : 'bg-indigo-100 text-indigo-800'}`}>
                {oldKitsCount}
              </span>
            </button>

            <button
              onClick={() => { setDateFilterMode(dateFilterMode === 'today' ? 'all' : 'today'); setPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                dateFilterMode === 'today'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : todayPendingCount > 0
                    ? 'text-emerald-800 hover:bg-emerald-50'
                    : 'text-gray-500 hover:bg-gray-100'
              }`}
              title="Scheduled for Today"
            >
              <span>Today</span>
              <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${dateFilterMode === 'today' ? 'bg-white/20 text-white' : todayPendingCount > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-200 text-gray-500'}`}>
                {todayPendingCount}
              </span>
            </button>

            <button
              onClick={() => { setDateFilterMode(dateFilterMode === 'overdue' ? 'all' : 'overdue'); setPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                dateFilterMode === 'overdue'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : overduePendingCount > 0
                    ? 'text-rose-700 hover:bg-rose-50'
                    : 'text-gray-500 hover:bg-gray-100'
              }`}
            >
              <span>Overdue</span>
              <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${dateFilterMode === 'overdue' ? 'bg-white/20 text-white' : overduePendingCount > 0 ? 'bg-rose-100 text-rose-800' : 'bg-gray-200 text-gray-500'}`}>
                {overduePendingCount}
              </span>
            </button>

            <div className={`flex items-center gap-1.5 px-2 py-0.5 rounded-lg transition ${
              dateFilterMode === 'custom'
                ? 'bg-amber-100 border border-amber-300'
                : 'border border-transparent hover:bg-gray-100/70'
            }`}>
              <span className="text-[10px] font-bold text-gray-500 hidden sm:inline">Pick:</span>
              <input
                type="date"
                value={customDate}
                onChange={(e) => {
                  setCustomDate(e.target.value);
                  setDateFilterMode('custom');
                  setPage(1);
                }}
                className={`border rounded-md px-1.5 py-0.5 text-xs font-bold transition outline-none cursor-pointer ${
                  dateFilterMode === 'custom'
                    ? 'border-amber-400 bg-white text-amber-900 ring-2 ring-amber-400/30'
                    : 'border-gray-200 bg-white text-gray-700 hover:border-amber-300'
                }`}
              />
              <span
                onClick={() => { setDateFilterMode('custom'); setPage(1); }}
                title="Follow-ups on selected date"
                className={`px-1.5 py-0.2 rounded text-[10px] font-bold cursor-pointer transition ${
                  dateFilterMode === 'custom'
                    ? 'bg-amber-300 text-amber-950 shadow-xs'
                    : customDatePendingCount > 0
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-gray-200 text-gray-500'
                }`}
              >
                {customDatePendingCount}
              </span>
              {dateFilterMode === 'custom' && (
                <button
                  type="button"
                  title="Clear date filter"
                  onClick={() => { setDateFilterMode('all'); setPage(1); }}
                  className="w-4 h-4 rounded-full bg-amber-200 text-amber-900 flex items-center justify-center text-[10px] font-black hover:bg-amber-300 transition cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          {/* Specific Kit Chips (1st Kit, 2nd Kit, 3rd Kit, 4th Kit, 5th+ Kit) */}
          <div className="flex items-center bg-purple-50/70 rounded-xl p-1 border border-purple-100/70 overflow-x-auto no-scrollbar">
            {[1, 2, 3, 4, 5].map(k => {
              const count = currentBaseList.filter(o => k === 5 ? (o.kit_number || 1) >= 5 : (o.kit_number || 1) === k).length;
              const isSelected = filterKit === String(k) || (k === 1 && filterKit === 'new');
              return (
                <button
                  key={k}
                  onClick={() => { setFilterKit(isSelected ? 'all' : String(k)); setPage(1); }}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold transition whitespace-nowrap flex items-center gap-1 cursor-pointer ${
                    isSelected
                      ? 'bg-purple-700 text-white shadow-xs'
                      : count > 0
                        ? 'text-purple-900 hover:bg-purple-100/60'
                        : 'text-gray-400 hover:bg-gray-100'
                  }`}
                >
                  <span>{k === 5 ? '5th+' : ordinal(k - 1) + ' Kit'}</span>
                  <span className={`px-1 py-0.2 rounded text-[9px] font-bold ${isSelected ? 'bg-white/20 text-white' : count > 0 ? 'bg-purple-200/70 text-purple-800' : 'bg-gray-200 text-gray-400'}`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 2: Search, Action Buttons & Dropdowns */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-gray-100/80">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <circle cx="11" cy="11" r="8" /><path strokeLinecap="round" strokeLinejoin="round" d="m21 21-4.35-4.35" />
            </svg>
            <input
              value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); setCompletedPage(1); }}
              placeholder="Search name, phone, order, AWB..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-200 bg-gray-50/50 hover:bg-white text-xs font-medium text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setManualModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-white shadow-xs hover:shadow hover:-translate-y-0.5 transition active:scale-95 cursor-pointer shrink-0"
              style={{ background: 'linear-gradient(135deg, #3b82f6, #1d4ed8)' }}
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
              </svg>
              <span>Manual Add</span>
            </button>

            <button
              onClick={syncAndLoad}
              disabled={syncing || loading}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-white shadow-xs hover:shadow hover:-translate-y-0.5 transition active:scale-95 disabled:opacity-50 cursor-pointer shrink-0"
              style={{ background: 'linear-gradient(135deg, #10b981, #047857)' }}
            >
              <svg className={`w-3.5 h-3.5 ${syncing || loading ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path d="M21 2v6h-6" /><path d="M3 12a9 9 0 0 1 15-6.7L21 8M3 22v-6h6" /><path d="M21 12a9 9 0 0 1-15 6.7L3 16" />
              </svg>
              <span>{syncing ? 'Syncing...' : 'Sync Live'}</span>
            </button>

            {/* Department Filter (Admin / Manager) */}
            {canManage && (
              <div className="relative">
                <select
                  value={department}
                  onChange={e => { setDepartment(e.target.value); setPage(1); }}
                  className="appearance-none pl-3 pr-7 py-2 rounded-xl border border-gray-200 bg-gray-50/50 hover:bg-white text-[11px] font-bold text-gray-700 shadow-2xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 uppercase tracking-wider cursor-pointer transition max-w-[150px] truncate"
                >
                  <option value="">ALL DEPTS ({all.filter(o => !o.followup_done && !o.sent_to_verification).length})</option>
                  <option value="migraine">MIGRAINE ({all.filter(o => !o.followup_done && !o.sent_to_verification && (o.department || 'migraine').toLowerCase() === 'migraine').length})</option>
                  <option value="piles">PILES ({all.filter(o => !o.followup_done && !o.sent_to_verification && (o.department || '').toLowerCase() === 'piles').length})</option>
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-gray-400">
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="m19 9-7 7-7-7"/>
                  </svg>
                </div>
              </div>
            )}

            {/* Support Staff Filter / Assigned Badge */}
            {isSupportStaff ? (
              <div className="px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-800 text-[11px] font-bold flex items-center gap-1.5 shadow-2xs shrink-0">
                <span className="w-2 h-2 rounded-full bg-indigo-600 animate-pulse shrink-0" />
                <span>Assigned: {user?.name || 'Me'} ({staffScopedAll.length})</span>
                {user?.departments?.length > 0 && (
                  <span className="ml-1 px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-indigo-200 text-indigo-900">
                    {user.departments.join(', ')}
                  </span>
                )}
              </div>
            ) : (
              <div className="relative">
                <select
                  value={staffFilter}
                  onChange={e => { setStaffFilter(e.target.value); setPage(1); }}
                  className="appearance-none pl-3 pr-7 py-2 rounded-xl border border-gray-200 bg-gray-50/50 hover:bg-white text-[11px] font-bold text-gray-700 shadow-2xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20 uppercase tracking-wider cursor-pointer transition max-w-[170px] truncate"
                >
                  <option value="all">ALL STAFF ({all.filter(o => !o.followup_done && !o.sent_to_verification).length})</option>
                  {supportStaffList.map(s => {
                    const count = all.filter(o => !o.followup_done && !o.sent_to_verification && (String(o.support_staff?._id || o.support_staff) === String(s._id))).length;
                    return (
                      <option key={s._id} value={s._id}>
                        {s.name.toUpperCase()} {s.isPresentToday ? '• PRESENT' : '(OFFLINE)'} ({count})
                      </option>
                    );
                  })}
                  <option value="unassigned">
                    UNASSIGNED ({all.filter(o => !o.followup_done && !o.sent_to_verification && !o.support_staff).length})
                  </option>
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-gray-400">
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="m19 9-7 7-7-7"/>
                  </svg>
                </div>
              </div>
            )}

            {canManage && (
              <button
                onClick={openAutoDistModal}
                disabled={autoAssigning}
                title="Configure percentage & distribute follow-ups among support staff"
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 shadow-xs hover:shadow hover:-translate-y-0.5 transition active:scale-95 disabled:opacity-50 cursor-pointer shrink-0"
              >
                <svg className={`w-3.5 h-3.5 ${autoAssigning ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                </svg>
                <span>{autoAssigning ? 'Distributing...' : 'Auto-Distribute'}</span>
              </button>
            )}

            <div className="relative">
              <select
                value={replyFilter}
                onChange={e => { setReplyFilter(e.target.value); setPage(1); }}
                className="appearance-none pl-3 pr-7 py-2 rounded-xl border border-gray-200 bg-gray-50/50 hover:bg-white text-[11px] font-bold text-gray-700 shadow-2xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 uppercase tracking-wider cursor-pointer transition max-w-[170px] truncate"
              >
                <option value="all">ALL REPLIES ({all.filter(o => !o.followup_done && !o.sent_to_verification).length})</option>
                {REPLY_OPTIONS.map(opt => {
                  const count = opt.value === 'any_reply' 
                    ? all.filter(o => !!o.interakt_reply_text && !o.interakt_reply_read && !o.followup_done && !o.sent_to_verification).length
                    : all.filter(o => o.interakt_reply_text && !o.interakt_reply_read && matchReply(o.interakt_reply_text, opt.value) && !o.followup_done && !o.sent_to_verification).length;
                  return (
                    <option key={opt.value} value={opt.value}>
                      {opt.label.toUpperCase()} ({count})
                    </option>
                  );
                })}
              </select>
              <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-gray-400">
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m19 9-7 7-7-7"/>
                </svg>
              </div>
            </div>
          </div>
        </div>
      </div>

      {error && <div className="bg-red-50 border border-red-100 rounded-2xl px-6 py-4 text-red-600 text-sm font-bold shadow-sm">{error}</div>}

      {/* ── No Medicine Needed Table ── */}
      {showNotInterested ? (
        <div className="premium-card overflow-hidden">
          {notInterestedLoading ? (
            <div className="flex items-center justify-center h-64 gap-3 text-gray-400">
              <div className="w-5 h-5 border-2 border-rose-500 border-t-transparent rounded-full animate-spin" />Loading No Medicine Needed list...
            </div>
          ) : notInterestedList.filter(o => (!isSupportStaff || isDeptMatch(user?.departments, o.department)) && (!department || department === 'all' || isDeptMatch([department], o.department))).length === 0 ? (
            <div className="p-20 text-center">
              <div className="w-20 h-20 rounded-[2.5rem] bg-rose-50 flex items-center justify-center mx-auto mb-6 text-rose-300">
                <svg className="w-10 h-10" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M18.364 18.364A9 9 0 0 0 5.636 5.636m12.728 12.728A9 9 0 0 1 5.636 5.636m12.728 12.728L5.636 5.636" /></svg>
              </div>
              <p className="text-xl font-bold text-gray-400">{search ? 'No matching records found' : 'No customers marked as "No Medicine Needed" yet'}</p>
            </div>
          ) : (
            <div className="divide-y divide-gray-50/50">
              {notInterestedList
                .filter(o => (!isSupportStaff || isDeptMatch(user?.departments, o.department)) && (!department || department === 'all' || isDeptMatch([department], o.department)))
                .map((o, i) => (
                  <div key={o._id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-rose-50/20 transition-colors">
                    <div className="flex items-center gap-3 min-w-0 w-full sm:w-auto">
                      <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${ROLE_GRADIENT[i % 5]} flex items-center justify-center text-white font-black shrink-0 shadow`}>{initials(o.billing_customer_name)}</div>
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-gray-800 text-sm truncate">
                          {o.billing_customer_name}
                          <span className={`ml-2 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider border ${(o.kit_number || 1) === 1 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-purple-50 text-purple-700 border-purple-200'}`}>
                            {(o.kit_number || 1) === 1 ? 'Kit 1 (New)' : `Kit ${o.kit_number || 1} (Old)`}
                          </span>
                          <span className={`ml-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider border ${(o.department || 'migraine').toLowerCase() === 'piles' ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-sky-50 text-sky-800 border-sky-200'}`}>
                            {(o.department || 'migraine').toLowerCase() === 'piles' ? 'Piles' : 'Migraine'}
                          </span>
                          <span className="ml-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-rose-50 text-rose-700 border border-rose-200">
                            ✕ No Medicine Needed
                          </span>
                        </p>
                        <p className="text-[10px] text-gray-400 font-mono mt-0.5 truncate">{o.billing_phone} · {o.awb_code}</p>
                        {o.not_interested_reason && (
                          <p className="text-[11px] font-semibold text-rose-700 mt-0.5 truncate">Reason: {o.not_interested_reason}</p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2 shrink-0">
                      <span className="text-sm font-black text-gray-700 mr-2">₹{o.sub_total}</span>
                      <button
                        onClick={() => handleToggleNotInterested(o._id, false)}
                        disabled={doneLoading === String(o._id)}
                        className="px-3 py-2 sm:py-1.5 rounded-xl text-[10px] font-black uppercase tracking-widest bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-600 hover:text-white transition disabled:opacity-50 cursor-pointer"
                      >
                        {doneLoading === String(o._id) ? '...' : 'Restore'}
                      </button>
                      <button onClick={() => handleSelect(o)} className="w-10 h-10 flex items-center justify-center rounded-xl bg-gray-100 text-gray-700 hover:bg-rose-600 hover:text-white transition-all shadow-sm shrink-0 cursor-pointer">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          )}
          {(() => { const tp = Math.ceil(notInterestedTotal / PER_PAGE); return tp > 1 ? (
            <div className="flex items-center justify-between px-6 py-4 border-t border-gray-100 bg-gray-50/50">
              <span className="text-[11px] font-black text-gray-400 uppercase tracking-widest">Page {notInterestedPage} of {tp}</span>
              <div className="flex items-center gap-2">
                <button onClick={() => { const p = Math.max(1, notInterestedPage - 1); setNotInterestedPage(p); loadNotInterested(false, p, search); }} disabled={notInterestedPage === 1}
                  className="w-8 h-8 flex items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-white disabled:opacity-30 transition-all">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="m15 18-6-6 6-6" /></svg>
                </button>
                <button onClick={() => { const p = Math.min(tp, notInterestedPage + 1); setNotInterestedPage(p); loadNotInterested(false, p, search); }} disabled={notInterestedPage === tp}
                  className="w-8 h-8 flex items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-white disabled:opacity-30 transition-all">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="m9 18 6-6-6-6" /></svg>
                </button>
              </div>
            </div>
          ) : null; })()}
        </div>
      ) : showCompleted ? (
        <div className="premium-card overflow-hidden">
          {completedLoading ? (
            <div className="flex items-center justify-center h-64 gap-3 text-gray-400">
              <div className="w-5 h-5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />Loading completed follow ups...
            </div>
          ) : displayCompletedList.length === 0 ? (
            <div className="p-20 text-center">
              <div className="w-20 h-20 rounded-[2.5rem] bg-gray-100 flex items-center justify-center mx-auto mb-6 text-gray-300">
                <svg className="w-10 h-10" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
              </div>
              <p className="text-xl font-bold text-gray-400">{search ? 'No matching completed follow-ups found' : 'No completed follow-ups yet'}</p>
            </div>
          ) : (
            <div className="divide-y divide-gray-50/50">
              {displayCompletedList.map((o, i) => (
                <div key={o._id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-gray-50/30 transition-colors">
                  <div className="flex items-center gap-3 min-w-0 w-full sm:w-auto">
                    <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${ROLE_GRADIENT[i % 5]} flex items-center justify-center text-white font-black shrink-0 shadow`}>{initials(o.billing_customer_name)}</div>
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-gray-800 text-sm truncate">
                        {o.billing_customer_name}
                        <span className={`ml-2 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider border ${(o.kit_number || 1) === 1 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-purple-50 text-purple-700 border-purple-200'}`}>
                          {(o.kit_number || 1) === 1 ? 'Kit 1 (New)' : `Kit ${o.kit_number || 1} (Old)`}
                        </span>
                        <span className={`ml-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider border ${(o.department || 'migraine').toLowerCase() === 'piles' ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-sky-50 text-sky-800 border-sky-200'}`}>
                          {(o.department || 'migraine').toLowerCase() === 'piles' ? 'Piles' : 'Migraine'}
                        </span>
                        {o.not_interested && (
                          <span className="ml-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-rose-50 text-rose-700 border border-rose-200">
                            ✕ No Medicine Needed
                          </span>
                        )}
                      </p>
                      <p className="text-[10px] text-gray-400 font-mono mt-0.5 truncate">{o.billing_phone} · {o.awb_code}</p>
                      {o.interakt_reply_text && !o.interakt_reply_read && (
                        <div className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md text-[9px] font-bold shadow-sm whitespace-normal leading-tight relative pr-6 max-w-full">
                          <span className="text-[10px] font-bold">Reply:</span>
                          <span className="break-words line-clamp-2">{o.interakt_reply_text}</span>
                          <button onClick={(e) => handleMarkReplyRead(e, o._id)} className="absolute right-1 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-emerald-200 text-emerald-800 flex items-center justify-center hover:bg-emerald-300 shrink-0">
                            <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 sm:gap-2 shrink-0 w-full sm:w-auto justify-between sm:justify-end mt-3 sm:mt-0 pt-3 sm:pt-0 border-t border-gray-50 sm:border-0">
                    <div className="flex items-center justify-between w-full sm:w-auto">
                      <div className="flex items-center gap-1">
                        {Array.from({ length: TOTAL_FU }, (_, idx) => (
                          <div key={idx} className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg text-[9px] sm:text-[10px] font-black flex items-center justify-center bg-emerald-100 text-emerald-600 border border-emerald-200">{idx + 1}</div>
                        ))}
                      </div>
                      <span className="text-sm font-black text-gray-700 sm:hidden">₹{o.sub_total}</span>
                    </div>
                    <div className="flex items-center justify-between sm:justify-end w-full sm:w-auto gap-2">
                      <span className="text-sm font-black text-gray-700 hidden sm:block mr-2">₹{o.sub_total}</span>
                      <button onClick={() => !o.sent_to_verification && handleSendToVerification(o._id)}
                        disabled={doneLoading === String(o._id) || !!o.sent_to_verification}
                        className={`flex-1 sm:flex-none px-3 py-2 sm:py-1.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition ${o.sent_to_verification ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : 'bg-orange-50 text-orange-600 hover:bg-orange-500 hover:text-white disabled:opacity-50'}`}>
                        {o.sent_to_verification ? '✓ Order Booked' : doneLoading === String(o._id) ? '...' : 'Verification'}
                      </button>
                      <button onClick={() => handleSelect(o)} className="w-10 h-10 flex items-center justify-center rounded-xl bg-gray-100 text-gray-700 hover:bg-emerald-600 hover:text-white transition-all shadow-sm shrink-0">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          {(() => { const tp = Math.ceil(completedTotal / PER_PAGE); return tp > 1 ? (
            <div className="flex items-center justify-between px-6 py-4 border-t border-gray-100 bg-gray-50/50">
              <span className="text-[11px] font-black text-gray-400 uppercase tracking-widest">Page {completedPage} of {tp}</span>
              <div className="flex items-center gap-2">
                <button onClick={() => { const p = Math.max(1, completedPage - 1); setCompletedPage(p); loadCompleted(false, p, search); }} disabled={completedPage === 1}
                  className="w-8 h-8 flex items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-white disabled:opacity-30 transition-all">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="m15 18-6-6 6-6" /></svg>
                </button>
                <button onClick={() => { const p = Math.min(tp, completedPage + 1); setCompletedPage(p); loadCompleted(false, p, search); }} disabled={completedPage === tp}
                  className="w-8 h-8 flex items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-white disabled:opacity-30 transition-all">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="m9 18 6-6-6-6" /></svg>
                </button>
              </div>
            </div>
          ) : null; })()}
        </div>
      ) : (
        /* ── Active Follow-ups Table ── */
        <div className="premium-card overflow-hidden">
          {loading && all.length === 0 ? (
            <div className="flex items-center justify-center h-64 gap-3 text-gray-400">
              <div className="w-5 h-5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />Loading follow ups...
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-14 text-center">
              <div className="w-20 h-20 rounded-[2.5rem] bg-emerald-50 flex items-center justify-center mx-auto mb-6 text-emerald-300">
                <svg className="w-10 h-10" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
              </div>
              <p className="text-xl font-bold text-gray-400">No {filterFollowupNum && filterFollowupNum !== 'replies' ? `${ordinal(Number(filterFollowupNum) - 1)} ` : ''}follow-ups found</p>
              <p className="text-sm text-gray-300 mt-2">{search ? 'Try a different search' : 'No pending calls found in this category'}</p>
            </div>
          ) : (
            <div className="overflow-x-auto no-scrollbar">
              {/* Desktop Table */}
              <table className="hidden xl:table w-full text-xs min-w-[750px]">
                <thead>
                  <tr className="text-gray-400 border-b border-gray-100 text-left bg-white">
                    {['Customer Order', 'Location & Contact', 'Medicine', 'Delivered', 'Progress', 'Next Call', 'Amount', 'Controls'].map(h => (
                      <th key={h} className="py-4 px-2 xl:px-4 font-black uppercase tracking-wider text-[9px] xl:text-[10px]">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50/50">
                  {paged.map((o, i) => {
                    const gradient = ROLE_GRADIENT[i % ROLE_GRADIENT.length];
                    const allFUs = (o.followups || []).sort((a, b) => a.followup_number - b.followup_number);
                    const completedCount = completedMap[o._id] ?? allFUs.filter(f => f.completed).length;
                    const allDone = completedCount >= TOTAL_FU;
                    const activeFU = getFollowup(o, filterFollowupNum) || allFUs[completedCount];
                    return (
                      <tr key={o._id} className="transition-all duration-300 group hover:bg-emerald-50/20">
                        <td className="py-3 xl:py-4 px-2 xl:px-4">
                          <div className="flex items-center gap-2 xl:gap-4">
                            <div className={`w-9 h-9 xl:w-12 xl:h-12 rounded-xl xl:rounded-2xl bg-gradient-to-br ${gradient} flex items-center justify-center text-white text-sm xl:text-base font-black shadow-lg group-hover:scale-110 transition-transform duration-300 shrink-0`}>
                              {initials(o.billing_customer_name)}
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-gray-800 text-sm truncate flex items-center flex-wrap gap-1">
                                <span>{o.billing_customer_name || '—'}</span>
                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider border ${(o.kit_number || 1) === 1 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-purple-50 text-purple-700 border-purple-200'}`}>
                                  {(o.kit_number || 1) === 1 ? 'Kit 1 (New)' : `Kit ${o.kit_number || 1} (Old)`}
                                </span>
                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider border ${(o.department || 'migraine').toLowerCase() === 'piles' ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-sky-50 text-sky-800 border-sky-200'}`}>
                                  {(o.department || 'migraine').toLowerCase() === 'piles' ? 'Piles' : 'Migraine'}
                                </span>
                                {o.support_staff?.name && (
                                  <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200" title="Assigned Support Staff">
                                    Support: {o.support_staff.name}
                                  </span>
                                )}
                              </p>
                              <p className="text-[10px] text-gray-400 font-mono mt-0.5">{o.awb_code}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 xl:py-4 px-2 xl:px-4">
                          <p className="text-sm font-bold text-gray-700">{o.billing_phone}</p>
                          <p className="text-[10px] font-bold text-gray-400 uppercase">{o.billing_city}{o.billing_state ? `, ${o.billing_state}` : ''}</p>
                          {filterFollowupNum === 'replies' && o.interakt_reply_text && !o.interakt_reply_read && (
                            <div className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md text-[9px] font-bold shadow-sm whitespace-normal leading-tight relative pr-6">
                              <span className="text-[10px] font-bold">Reply:</span>
                              <span>{o.interakt_reply_text}</span>
                              <button onClick={(e) => handleMarkReplyRead(e, o._id)} className="absolute right-1 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-emerald-200 text-emerald-800 flex items-center justify-center hover:bg-emerald-300">
                                <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="py-3 xl:py-4 px-2 xl:px-4">
                          <span className="text-xs font-bold text-gray-700 truncate max-w-[120px] xl:max-w-[140px] block" title={o.order_items?.[0]?.name}>{o.order_items?.[0]?.name || '—'}</span>
                        </td>
                        <td className="py-3 xl:py-4 px-2 xl:px-4 text-center">
                          <span className="text-xs xl:text-sm font-bold text-gray-600 bg-gray-50 px-2 xl:px-3 py-1 xl:py-1.5 rounded-lg xl:rounded-xl border border-gray-100">
                            {formatDate(o.delivered_at || o.status_updated_at || o.createdAt, { day: '2-digit', month: 'short' })}
                          </span>
                        </td>
                        <td className="py-3 xl:py-4 px-1 xl:px-4">
                          <div className="flex items-center justify-center gap-1">
                            {Array.from({ length: TOTAL_FU }, (_, idx) => {
                              const isDone = idx < completedCount;
                              const isCurrent = idx === completedCount && !allDone;
                              return (
                                <div key={idx} className={`text-[8px] xl:text-[9px] font-black w-5 h-5 xl:w-6 xl:h-6 flex items-center justify-center rounded-md xl:rounded-lg border transition-all ${isDone ? 'bg-gray-100 text-gray-400 border-gray-200' : isCurrent ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm' : 'bg-gray-50 text-gray-300 border-gray-100'}`}>
                                  {idx + 1}
                                </div>
                              );
                            })}
                          </div>
                        </td>
                        <td className="py-3 xl:py-4 px-1 xl:px-4 text-center">
                          {allDone ? (
                            <span className="text-[9px] xl:text-[11px] font-black uppercase tracking-widest text-gray-400">DONE</span>
                          ) : (
                            (() => {
                              const fuNumTarget = filterFollowupNum || activeFU?.followup_number;
                              const scheduledDateStr = getPendingDateStr(o, fuNumTarget, dateFilterMode, customDate);
                              const isScheduledToday = scheduledDateStr === todayStr;
                              const isOverdue = scheduledDateStr && scheduledDateStr < todayStr;
                              if (isScheduledToday) {
                                return (
                                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-[10px] xl:text-[11px] font-black uppercase tracking-wider border border-emerald-300 shadow-xs" title="Scheduled Today">
                                    TODAY · {formatDate(scheduledDateStr, { day: '2-digit', month: 'short' })}
                                  </span>
                                );
                              }
                              if (isOverdue) {
                                return (
                                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 text-rose-700 text-[10px] xl:text-[11px] font-bold uppercase tracking-wider border border-rose-200" title="Overdue Call">
                                    {formatDate(scheduledDateStr, { day: '2-digit', month: 'short' })}
                                  </span>
                                );
                              }
                              return (
                                <span className="text-[10px] xl:text-[11px] font-bold text-gray-700 uppercase tracking-wider">
                                  {formatDate(scheduledDateStr, { day: '2-digit', month: 'short' })}
                                </span>
                              );
                            })()
                          )}
                        </td>
                        <td className="py-3 xl:py-4 px-1 xl:px-4 text-center">
                          {o.payment_method === 'partial' || Number(o.online_paid_amount) > 0 ? (
                            <div className="flex flex-col items-center">
                              <span className="text-xs xl:text-sm font-black text-gray-900">₹{o.order_price || (Number(o.sub_total || 0) + Number(o.online_paid_amount || 0))}</span>
                              <div className="flex items-center gap-1 mt-0.5">
                                <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1 py-0.5 rounded border border-emerald-200" title="Online Paid (Advance)">
                                  Paid: ₹{o.online_paid_amount}
                                </span>
                                <span className="text-[9px] font-bold text-blue-700 bg-blue-50 px-1 py-0.5 rounded border border-blue-200" title="Remaining COD">
                                  COD: ₹{o.remaining_cod ?? Math.max(0, (o.order_price || (Number(o.sub_total || 0) + Number(o.online_paid_amount || 0))) - (o.online_paid_amount || 0))}
                                </span>
                              </div>
                            </div>
                          ) : o.payment_method === 'prepaid' ? (
                            <div className="flex flex-col items-center">
                              <span className="text-xs xl:text-sm font-black text-gray-900">₹{o.order_price || o.sub_total}</span>
                              <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1 py-0.5 rounded border border-emerald-200 uppercase mt-0.5">Prepaid</span>
                            </div>
                          ) : (
                            <span className="text-xs xl:text-sm font-black text-gray-700">₹{o.sub_total}</span>
                          )}
                        </td>
                        <td className="py-3 xl:py-4 px-2 xl:px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5 xl:gap-2">
                            {!allFUs[completedCount]?.completed && !allDone && (
                              <button onClick={() => handleFollowUpDone(o._id)} disabled={doneLoading === String(o._id)}
                                className="w-8 h-8 xl:w-10 xl:h-10 flex items-center justify-center rounded-lg xl:rounded-xl bg-emerald-50 text-emerald-600 hover:bg-emerald-600 hover:text-white transition-all shadow-sm active:scale-95 disabled:opacity-50">
                                {doneLoading === String(o._id) ? <div className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" /> : <svg className="w-4 h-4 xl:w-5 xl:h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>}
                              </button>
                            )}
                            <button onClick={() => handleSelect(o)} className="w-8 h-8 xl:w-10 xl:h-10 flex items-center justify-center rounded-lg xl:rounded-xl bg-gray-50 text-gray-800 hover:bg-gray-900 hover:text-white transition-all shadow-sm active:scale-95">
                              <svg className="w-4 h-4 xl:w-6 xl:h-6" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {/* Mobile Cards */}
              <div className="xl:hidden divide-y divide-gray-100">
                {paged.map((o, i) => {
                  const allFUs = (o.followups || []).sort((a, b) => a.followup_number - b.followup_number);
                  const completedCount = completedMap[o._id] ?? allFUs.filter(f => f.completed).length;
                  const allDone = completedCount >= TOTAL_FU;
                  const activeFU = getFollowup(o, filterFollowupNum) || allFUs[completedCount];
                  const fuNumTarget = filterFollowupNum || activeFU?.followup_number;
                  const scheduledDateStr = getPendingDateStr(o, fuNumTarget, dateFilterMode, customDate);
                  const isScheduledToday = scheduledDateStr === todayStr;
                  const isOverdue = scheduledDateStr && scheduledDateStr < todayStr;
                  const gradient = ROLE_GRADIENT[i % ROLE_GRADIENT.length];
                  return (
                    <div key={o._id} className="p-4 bg-white hover:bg-gray-50/30 transition-colors">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between mb-4 gap-3">
                        <div className="flex items-center gap-3 min-w-0 w-full">
                          <div className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${gradient} flex items-center justify-center text-white font-black shrink-0 shadow-lg`}>{initials(o.billing_customer_name)}</div>
                          <div className="min-w-0 flex-1">
                            <p className="font-bold text-gray-900 text-sm truncate flex items-center flex-wrap gap-1">
                              <span>{o.billing_customer_name}</span>
                              <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider border ${(o.kit_number || 1) === 1 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-purple-50 text-purple-700 border-purple-200'}`}>
                                {(o.kit_number || 1) === 1 ? 'Kit 1 (New)' : `Kit ${o.kit_number || 1} (Old)`}
                              </span>
                              <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider border ${(o.department || 'migraine').toLowerCase() === 'piles' ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-sky-50 text-sky-800 border-sky-200'}`}>
                                {(o.department || 'migraine').toLowerCase() === 'piles' ? 'Piles' : 'Migraine'}
                              </span>
                              {o.support_staff?.name && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200" title="Assigned Support Staff">
                                  Support: {o.support_staff.name}
                                </span>
                              )}
                            </p>
                            <p className="text-[10px] font-bold text-gray-400 truncate">{o.billing_phone} · {o.billing_city}</p>
                            {filterFollowupNum === 'replies' && o.interakt_reply_text && !o.interakt_reply_read && (
                              <div className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md text-[9px] font-bold shadow-sm whitespace-normal leading-tight relative pr-6 max-w-full">
                                <span className="text-[10px] font-bold">Reply:</span>
                                <span className="break-words line-clamp-2">{o.interakt_reply_text}</span>
                                <button onClick={(e) => handleMarkReplyRead(e, o._id)} className="absolute right-1 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-emerald-200 text-emerald-800 flex items-center justify-center hover:bg-emerald-300 shrink-0">
                                  <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="text-left sm:text-right shrink-0 w-full sm:w-auto flex items-center sm:block justify-between">
                          {o.payment_method === 'partial' || Number(o.online_paid_amount) > 0 ? (
                            <div>
                              <p className="font-black text-gray-900 text-sm">₹{o.order_price || (Number(o.sub_total || 0) + Number(o.online_paid_amount || 0))}</p>
                              <div className="flex sm:justify-end items-center gap-1 mt-0.5">
                                <span className="text-[8px] font-bold text-emerald-700 bg-emerald-50 px-1 rounded border border-emerald-200">Paid: ₹{o.online_paid_amount}</span>
                                <span className="text-[8px] font-bold text-blue-700 bg-blue-50 px-1 rounded border border-blue-200">COD: ₹{o.remaining_cod ?? Math.max(0, (o.order_price || (Number(o.sub_total || 0) + Number(o.online_paid_amount || 0))) - (o.online_paid_amount || 0))}</span>
                              </div>
                            </div>
                          ) : o.payment_method === 'prepaid' ? (
                            <div>
                              <p className="font-black text-gray-900 text-sm">₹{o.order_price || o.sub_total}</p>
                              <span className="text-[8px] font-bold text-emerald-700 bg-emerald-50 px-1 rounded border border-emerald-200 uppercase">Prepaid</span>
                            </div>
                          ) : (
                            <p className="font-black text-gray-900 text-sm">₹{o.sub_total}</p>
                          )}
                          <div className="mt-0 sm:mt-1">
                            {allDone ? (
                              <span className="text-[9px] font-bold text-gray-400 uppercase">DONE</span>
                            ) : isScheduledToday ? (
                              <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-black uppercase border border-emerald-300">
                                TODAY · {formatDate(scheduledDateStr, { day: '2-digit', month: 'short' })}
                              </span>
                            ) : isOverdue ? (
                              <span className="inline-block px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 text-[9px] font-bold uppercase border border-rose-200">
                                {formatDate(scheduledDateStr, { day: '2-digit', month: 'short' })}
                              </span>
                            ) : (
                              <span className="text-[9px] font-bold text-gray-700 uppercase">
                                Next: {formatDate(scheduledDateStr, { day: '2-digit', month: 'short' })}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between bg-gray-50 rounded-[1.25rem] p-3 border border-gray-100 mb-4">
                        <div className="flex items-center gap-1.5">
                          {Array.from({ length: TOTAL_FU }, (_, idx) => {
                            const isDone = idx < completedCount;
                            const isCurrent = idx === completedCount && !allDone;
                            return <div key={idx} className={`w-6 h-6 rounded-lg text-[9px] font-black flex items-center justify-center border transition-all ${isDone ? 'bg-gray-200 text-gray-400 border-gray-200' : isCurrent ? 'bg-emerald-600 text-white border-emerald-600 shadow-md' : 'bg-white text-gray-300 border-gray-200'}`}>{idx + 1}</div>;
                          })}
                        </div>
                        <div className="text-[10px] font-bold text-gray-400">Delivered: <span className="text-gray-700">{formatDate(o.delivered_at || o.createdAt, { day: '2-digit', month: 'short' })}</span></div>
                      </div>
                      <div className="flex items-center gap-2">
                        {!allFUs[completedCount]?.completed && !allDone && (
                          <button onClick={() => handleFollowUpDone(o._id)} disabled={doneLoading === String(o._id)}
                            className="flex-1 h-11 flex items-center justify-center gap-2 rounded-xl bg-emerald-600 text-white text-[11px] font-black uppercase tracking-widest shadow-lg active:scale-95 disabled:opacity-50">
                            {doneLoading === String(o._id) ? 'Processing...' : 'Mark Done'}
                          </button>
                        )}
                        <button onClick={() => handleSelect(o)} className="flex-1 h-11 flex items-center justify-center gap-2 rounded-xl bg-gray-900 text-white text-[11px] font-black uppercase tracking-widest shadow-lg active:scale-95">
                          View Details
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {totalPages > 1 && (
            <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-t border-gray-100 bg-gray-50/50 rounded-b-3xl">
              <span className="text-[10px] sm:text-[11px] font-black text-gray-400 uppercase tracking-widest">Page {page} of {totalPages}</span>
              <div className="flex items-center gap-2 sm:gap-3">
                <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}
                  className="w-10 h-10 flex items-center justify-center rounded-xl border border-gray-200 text-gray-500 hover:bg-white hover:shadow-md disabled:opacity-30 transition-all active:scale-95">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="m15 18-6-6 6-6" /></svg>
                </button>
                <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages}
                  className="w-10 h-10 flex items-center justify-center rounded-xl border border-gray-200 text-gray-500 hover:bg-white hover:shadow-md disabled:opacity-30 transition-all active:scale-95">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="m9 18 6-6-6-6" /></svg>
                </button>
              </div>
            </div>
          )}
          {/* ── Booked orders from same phone (shown inline during search) ── */}
          {!showCompleted && bookedSearchMatches.length > 0 && (
            <div className="border-t-2 border-orange-100 mt-2">
              <div className="px-4 sm:px-6 py-3 bg-orange-50 flex items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-widest text-orange-600">Order Booked ({bookedSearchMatches.length})</span>
                <span className="text-[10px] text-orange-400 font-bold">— Same number, sent to verification</span>
              </div>
              <div className="divide-y divide-orange-50">
                {bookedSearchMatches.map((o, i) => (
                  <div key={o._id} className="p-4 bg-orange-50/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-orange-400 to-amber-500 flex items-center justify-center text-white font-black shrink-0 shadow">{initials(o.billing_customer_name)}</div>
                      <div className="min-w-0">
                        <p className="font-bold text-gray-800 text-sm truncate">
                          {o.billing_customer_name}
                          <span className="ml-2 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-widest bg-purple-100 text-purple-700 border border-purple-200">Kit {o.kit_number || (i + 1)}</span>
                          <span className="ml-1 px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-widest bg-orange-100 text-orange-600 border border-orange-200">✓ Order Booked</span>
                        </p>
                        <p className="text-[10px] text-gray-400 font-mono mt-0.5">{o.billing_phone} · {o.awb_code}</p>
                        <p className="text-[10px] text-orange-500 font-bold mt-0.5">{o.order_items?.[0]?.name} · ₹{o.sub_total} · Delivered: {formatDate(o.delivered_at || o.createdAt, { day: '2-digit', month: 'short', year: 'numeric' })}</p>
                      </div>
                    </div>
                    <button onClick={() => handleSelect(o)}
                      className="shrink-0 px-4 py-2 rounded-xl bg-gray-900 text-white text-[10px] font-black uppercase tracking-widest shadow active:scale-95 transition-all">
                      View Details
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Detail Modal ── */}
      {selected && (() => {
        const allFUs = (selected.followups || []).sort((a, b) => a.followup_number - b.followup_number);
        const completedCount = completedMap[selected._id] ?? allFUs.filter(f => f.completed).length;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(8px)' }}>
            <div className="bg-white rounded-[1.5rem] sm:rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]" style={{ border: '1px solid rgba(0,0,0,0.06)' }}>

              {/* Modal Header */}
              <div className="px-3 sm:px-6 py-3 sm:py-5 shrink-0" style={{ background: 'linear-gradient(135deg, #064e3b, #065f46)' }}>
                <div className="flex items-center gap-3 sm:gap-4">
                  <div className="w-10 h-10 sm:w-14 sm:h-14 rounded-xl sm:rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-500 flex items-center justify-center text-white text-base sm:text-xl font-black shadow-lg shrink-0">
                    {initials(selected.billing_customer_name)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-white font-black text-base sm:text-xl tracking-tight truncate">{selected.billing_customer_name || 'Order Detail'}</h3>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3 mt-0.5 sm:mt-1">
                      <p className="text-emerald-300 font-bold text-xs sm:text-sm">{selected.billing_phone}</p>
                      <span className="hidden sm:inline w-1 h-1 rounded-full bg-emerald-400/50" />
                      <p className="text-emerald-300 font-bold text-xs sm:text-sm font-mono">{selected.awb_code}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <button onClick={() => {
                      if (editMode) {
                        setEditMode(false);
                        setEditFields({});
                      } else {
                        setEditMode(true);
                        setEditFields({
                          billing_phone: selected.billing_phone || '',
                          billing_city: selected.billing_city || '',
                          billing_state: selected.billing_state || '',
                          billing_pincode: selected.billing_pincode || '',
                          billing_address: selected.billing_address || '',
                          payment_method: selected.payment_method || 'cod',
                          order_price: selected.order_price || selected.price || selected.sub_total || selected.amount || 0,
                          online_paid_amount: selected.online_paid_amount || 0,
                          transaction_id: selected.transaction_id || ''
                        });
                      }
                    }}
                      className="px-2.5 sm:px-3 py-1.5 rounded-lg sm:rounded-xl bg-white/10 text-emerald-100 hover:bg-white/20 text-[9px] sm:text-[10px] font-black uppercase tracking-widest transition-all">
                      {editMode ? 'EXIT' : 'EDIT'}
                    </button>
                    <button onClick={() => setSelected(null)} className="w-8 h-8 flex items-center justify-center rounded-lg sm:rounded-xl bg-white/10 text-emerald-100 hover:bg-white/20 hover:text-white transition-all text-xl leading-none">×</button>
                  </div>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 custom-scrollbar bg-gray-50/30">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
                  {/* Left Column */}
                  <div>
                    <SectionHead label="Order Details" />
                    <DetailRow label="Order ID" value={selected.order_id} />
                    <DetailRow label="Kit Count" value={`Kit ${selected.kit_number || 1}`} />
                    <div className="flex items-center gap-2 sm:gap-3 py-2 border-b border-gray-50 last:border-0">
                      <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-gray-400 w-20 sm:w-28 shrink-0">Support Staff</span>
                      {canManage ? (
                        <select
                          value={selected.support_staff?._id || selected.support_staff || ''}
                          onChange={async (e) => {
                            const newStaffId = e.target.value;
                            try {
                              await api.patch(`/shipmaxx/orders/${selected._id}/assign-support`, { staffId: newStaffId });
                              const staffObj = supportStaffList.find(s => String(s._id) === String(newStaffId)) || null;
                              setSelected(prev => ({ ...prev, support_staff: staffObj }));
                              setAll(prev => prev.map(o => String(o._id) === String(selected._id) ? { ...o, support_staff: staffObj } : o));
                            } catch (err) {
                              alert('Failed to reassign support staff');
                            }
                          }}
                          className="text-xs font-bold text-gray-800 bg-white border border-gray-200 rounded-lg px-2 py-1 outline-none focus:ring-2 focus:ring-indigo-400/20 cursor-pointer"
                        >
                          <option value="">Unassigned</option>
                          {supportStaffList.map(s => (
                            <option key={s._id} value={s._id}>{s.name}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-xs font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-100">
                          {selected.support_staff?.name || 'Unassigned'}
                        </span>
                      )}
                    </div>
                    <DetailRow label="Medicine" value={selected.order_items?.[0]?.name || '—'} />
                    <DetailRow label="Courier" value={selected.courier_name} />
                    {editMode ? (
                      <div className="space-y-2 py-2 border-b border-gray-100">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-600 block mb-1">Payment Details</span>
                        <div className="flex items-center gap-3">
                          <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 w-28 shrink-0">Payment Mode</span>
                          <select
                            className={inputCls}
                            value={editFields.payment_method || 'cod'}
                            onChange={e => {
                              const pm = e.target.value;
                              setEditFields(p => ({
                                ...p,
                                payment_method: pm,
                                online_paid_amount: pm === 'cod' ? 0 : p.online_paid_amount,
                              }));
                            }}
                          >
                            <option value="cod">COD (Cash On Delivery)</option>
                            <option value="partial">Partial (Advance Online + COD)</option>
                            <option value="prepaid">Online Paid (Prepaid)</option>
                          </select>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 w-28 shrink-0">Order Price</span>
                          <input
                            type="number"
                            className={inputCls}
                            value={editFields.order_price ?? ''}
                            onChange={e => setEditFields(p => ({ ...p, order_price: e.target.value }))}
                            placeholder="Order Price (₹)"
                          />
                        </div>
                        {editFields.payment_method === 'partial' && (
                          <>
                            <div className="flex items-center gap-3">
                              <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 w-28 shrink-0">Online Paid (Advance)</span>
                              <input
                                type="number"
                                className={inputCls}
                                value={editFields.online_paid_amount ?? ''}
                                onChange={e => setEditFields(p => ({ ...p, online_paid_amount: e.target.value }))}
                                placeholder="Advance Paid (₹)"
                              />
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 w-28 shrink-0">Remaining COD</span>
                              <div className="text-xs font-bold text-blue-700 bg-blue-50 px-3 py-2 rounded-xl border border-blue-200 flex-1">
                                ₹{Math.max(0, (Number(editFields.order_price) || 0) - (Number(editFields.online_paid_amount) || 0))}
                              </div>
                            </div>
                          </>
                        )}
                        {(editFields.payment_method === 'partial' || editFields.payment_method === 'prepaid') && (
                          <div className="flex items-center gap-3">
                            <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 w-28 shrink-0">Transaction / UTR</span>
                            <input
                              type="text"
                              className={inputCls}
                              value={editFields.transaction_id || ''}
                              onChange={e => setEditFields(p => ({ ...p, transaction_id: e.target.value }))}
                              placeholder="Transaction / UTR ID"
                            />
                          </div>
                        )}
                      </div>
                    ) : (
                      (() => {
                        const isPartial = selected.payment_method === 'partial' || Number(selected.online_paid_amount) > 0;
                        const isPrepaid = selected.payment_method === 'prepaid';
                        const orderPrice = Number(selected.order_price || selected.price || (Number(selected.sub_total || selected.amount || 0) + Number(selected.online_paid_amount || 0)) || 0);
                        const onlinePaid = Number(selected.online_paid_amount || 0);
                        const remainingCod = selected.remaining_cod != null ? Number(selected.remaining_cod) : (isPrepaid ? 0 : Math.max(0, orderPrice - onlinePaid));

                        return (
                          <>
                            <DetailRow 
                              label="Payment" 
                              value={
                                isPartial ? (
                                  <span className="font-black text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 uppercase text-[11px]">
                                    Partial (Advance + COD)
                                  </span>
                                ) : isPrepaid ? (
                                  <span className="font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 uppercase text-[11px]">
                                    Online Paid (Prepaid)
                                  </span>
                                ) : (
                                  <span className="font-black text-gray-700 bg-gray-100 px-2 py-0.5 rounded border border-gray-200 uppercase text-[11px]">
                                    COD (Full)
                                  </span>
                                )
                              } 
                            />
                            <DetailRow 
                              label="Order Price" 
                              value={<span className="font-black text-gray-900 text-sm">₹{orderPrice}</span>} 
                            />
                            <DetailRow 
                              label="Online Paid (Advance)" 
                              value={
                                onlinePaid > 0 ? (
                                  <span className="font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 text-xs">
                                    ₹{onlinePaid}
                                  </span>
                                ) : (
                                  <span className="text-gray-400 font-bold text-xs">₹0</span>
                                )
                              } 
                            />
                            <DetailRow 
                              label="Remaining COD" 
                              value={
                                <span className={`font-black text-xs ${remainingCod > 0 ? 'text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200' : 'text-gray-400'}`}>
                                  ₹{remainingCod}
                                </span>
                              } 
                            />
                            {selected.transaction_id ? (
                              <DetailRow label="Transaction / UTR" value={<span className="font-mono text-xs text-gray-700 font-bold">{selected.transaction_id}</span>} />
                            ) : null}
                          </>
                        );
                      })()
                    )}
                    <DetailRow label="Delivered" value={formatDate(selected.delivered_at || selected.createdAt, { day: '2-digit', month: 'short', year: 'numeric' })} />
                    {editMode ? (
                      <div className="flex items-start gap-3 py-2 border-b border-gray-50">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 w-28 shrink-0 mt-2">Phone</span>
                        <input className={inputCls} value={editFields.billing_phone || ''} onChange={e => setEditFields(p => ({ ...p, billing_phone: e.target.value }))} placeholder="Phone" />
                      </div>
                    ) : <DetailRow label="Phone" value={selected.billing_phone} />}

                    <SectionHead label="Address" />
                    {editMode ? (
                      <div className="space-y-2">
                        {[['City', 'billing_city'], ['State', 'billing_state'], ['Pincode', 'billing_pincode']].map(([lbl, key]) => (
                          <div key={key} className="flex items-center gap-3 py-1">
                            <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 w-28 shrink-0">{lbl}</span>
                            <input className={inputCls} value={editFields[key] || ''} onChange={e => setEditFields(p => ({ ...p, [key]: e.target.value }))} />
                          </div>
                        ))}
                        <div className="flex items-start gap-3 py-1">
                          <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 w-28 shrink-0 mt-2">Address</span>
                          <textarea className={inputCls + ' resize-none'} rows={3} value={editFields.billing_address || ''} onChange={e => setEditFields(p => ({ ...p, billing_address: e.target.value }))} />
                        </div>
                        <button onClick={saveContact} disabled={editSaving}
                          className="w-full py-2 rounded-xl text-[11px] font-black text-white tracking-widest disabled:opacity-50 transition-all active:scale-95"
                          style={{ background: 'linear-gradient(135deg, #10b981, #059669)' }}>
                          {editSaving ? 'SAVING...' : 'SAVE CHANGES'}
                        </button>
                      </div>
                    ) : (
                      <>
                        <DetailRow label="City" value={selected.billing_city} />
                        <DetailRow label="State" value={selected.billing_state} />
                        <DetailRow label="Pincode" value={selected.billing_pincode} />
                        <DetailRow label="Address" value={selected.billing_address} />
                      </>
                    )}
                  </div>

                  {/* Right Column */}
                  <div>
                    <SectionHead label="Medicines" />
                    <div className="space-y-2 mt-2">
                      {(selected.order_items || []).map((p, i) => (
                        <div key={i} className="flex justify-between items-center p-3 bg-white rounded-xl border border-gray-100 shadow-sm">
                          <span className="text-sm text-gray-700 font-bold truncate pr-2">{p.name}</span>
                          <span className="text-[10px] font-black text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-100 shrink-0">×{p.units || 1}</span>
                        </div>
                      ))}
                    </div>

                    <SectionHead label="Reported Problem" />
                    <div className="space-y-2 mt-2">
                      <div className="p-3 bg-red-50/50 rounded-xl border border-red-100 shadow-sm">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-red-400 block mb-1">Reported Problem</span>
                        <span className="text-sm text-gray-800 font-medium whitespace-pre-wrap">
                          {(() => {
                            const raw = selected.verification_problem || selected.problem || selected.lead_id?.problem || '';
                            const target = raw.startsWith('Add-on Medicine:') ? (selected.lead_id?.problem || selected.problem || '') : raw;
                            const cleaned = String(target).split('\n').filter(l => !l.trim().toLowerCase().includes('[interakt message]')).join('\n').trim();
                            return cleaned || 'No problem recorded';
                          })()}
                        </span>
                      </div>
                    </div>

                    <SectionHead label="Feedback Notes" />
                    <div className="mt-2 space-y-2 max-h-40 overflow-y-auto custom-scrollbar pr-1">
                      {(selected.comments || []).filter(c => c.type === 'followup').map((c, i) => (
                        <div key={i} className="bg-white p-3 rounded-xl border border-gray-100 shadow-sm">
                          <p className="text-xs text-gray-700 font-medium">{c.text}</p>
                          <p className="text-[9px] text-gray-400 font-bold mt-1 uppercase tracking-wider">{formatDate(c.createdAt, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
                        </div>
                      ))}
                      {!(selected.comments?.some(c => c.type === 'followup')) && (
                        <p className="text-xs text-gray-400 italic py-2 text-center bg-gray-50 rounded-xl border border-dashed border-gray-200">No notes yet</p>
                      )}
                    </div>
                    <div className="mt-3 relative">
                      <textarea value={noteText} onChange={e => setNoteText(e.target.value)} placeholder="Type a new note..." rows={2}
                        className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-400 resize-none transition shadow-sm" />
                      <button onClick={saveNote} disabled={noteSaving || !noteText.trim()}
                        className="absolute bottom-3 right-3 px-4 py-1.5 rounded-lg text-[10px] font-black text-white shadow-md transition-all active:scale-95 disabled:opacity-50 tracking-widest"
                        style={{ background: 'linear-gradient(135deg, #10b981, #059669)' }}>
                        {noteSaving ? 'SAVING...' : 'ADD NOTE'}
                      </button>
                    </div>
                    <div className="mt-4">
                      <button onClick={openBookAppointment}
                        className="w-full py-3.5 rounded-xl text-[10px] font-black text-white shadow-md transition-all active:scale-95 flex items-center justify-center gap-2 hover:opacity-95 tracking-widest"
                        style={{ background: 'linear-gradient(135deg, #3b82f6, #1d4ed8)' }}>
                        BOOK DOCTOR APPOINTMENT
                      </button>
                    </div>
                  </div>
                </div>

                {/* Follow-up Timeline */}
                <div className="mt-8">
                  <SectionHead label="Follow-up Timeline" />
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mt-3">
                    {allFUs.map((fu, i) => {
                      const isCurrent = !fu.completed && (i === 0 || allFUs[i - 1]?.completed);
                      return (
                        <div key={i} className={`flex flex-col p-4 rounded-2xl border transition-all ${fu.completed ? 'bg-gray-50 border-gray-100 opacity-70' : isCurrent ? 'bg-emerald-50 border-emerald-200 shadow-sm ring-2 ring-emerald-500/10' : 'bg-white border-gray-100'}`}>
                          <div className="flex items-center justify-between mb-3">
                            <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-black ${fu.completed ? 'bg-gray-200 text-gray-500' : isCurrent ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg' : 'bg-gray-100 text-gray-400'}`}>
                              {fu.followup_number}
                            </div>
                            {fu.completed && <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center text-[10px] font-bold">✓</span>}
                          </div>
                          <p className={`text-[11px] font-black uppercase tracking-widest ${fu.completed ? 'text-gray-400 line-through' : 'text-gray-800'}`}>{ordinal(i)} Call</p>
                          <p className="text-[10px] font-bold text-gray-400 mt-0.5">{formatDate(fu.scheduled_date, { day: '2-digit', month: 'short', year: 'numeric' })}</p>
                          <p className="text-[10px] font-bold text-gray-500 mt-2 capitalize">{fu.status || (fu.completed ? 'completed' : 'scheduled')}</p>
                          {(fu.notes || fu.note) && <p className="text-[10px] text-gray-500 mt-2 line-clamp-2">{fu.notes || fu.note}</p>}
                          {isCurrent && (
                            <button onClick={() => handleFollowUpDone(selected._id)} disabled={doneLoading === String(selected._id)}
                              className="mt-3 w-full py-2 bg-gradient-to-r from-emerald-500 to-emerald-600 text-white text-[10px] font-black rounded-xl shadow-md hover:shadow-lg active:scale-95 transition-all disabled:opacity-50 tracking-widest">
                              {doneLoading === String(selected._id) ? 'WAIT...' : 'MARK DONE'}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>


                {/* Send to Verification & Add-on Order Section */}
                <div className="mt-6 space-y-3">
                  {/* Add-on Order Popup Trigger Card */}
                  <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-50 to-orange-50/80 border border-orange-200 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-orange-500 to-amber-600 text-white flex items-center justify-center font-bold text-sm shadow-md shrink-0">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" /></svg>
                      </div>
                      <div>
                        <h4 className="text-xs font-black text-orange-950 uppercase tracking-wider">Add-on / Re-Order Verification</h4>
                        <p className="text-[10px] font-bold text-orange-600">Open popup to enter custom Add-on medicine, price & remarks</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openAddonModal(selected)}
                      className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-600 text-white hover:from-orange-600 hover:to-amber-700 text-xs font-black uppercase tracking-widest transition-all shadow-md active:scale-95 flex items-center justify-center gap-1.5 shrink-0">
                      OPEN ADD-ON POPUP
                    </button>
                  </div>

                  {/* Standard Re-Verification Button */}
                  <button onClick={() => !selected.sent_to_verification && handleSendToVerification(selected._id)}
                    disabled={doneLoading === String(selected._id) || !!selected.sent_to_verification}
                    className={`w-full py-3 text-xs font-black rounded-xl transition-all uppercase tracking-widest flex items-center justify-center gap-2 ${selected.sent_to_verification ? 'bg-gray-200 text-gray-400 cursor-not-allowed shadow-none' : 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-lg hover:shadow-xl active:scale-[0.98]'}`}>
                    {doneLoading === String(selected._id) ? (
                      <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> SENDING...</>
                    ) : selected.sent_to_verification ? (
                      <><svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg> ✓ ORDER BOOKED</>
                    ) : (
                      <><svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg> QUICK SEND TO VERIFICATION</>
                    )}
                  </button>

                  {/* No Medicine Needed / Stop Follow-up Button */}
                  {!selected.sent_to_verification && (
                    selected.not_interested ? (
                      <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row items-center justify-between gap-2">
                        <div className="text-xs font-bold text-rose-800">
                          ✕ Marked as <span className="font-black">No Medicine Needed</span>
                          {selected.not_interested_reason ? ` — ${selected.not_interested_reason}` : ''}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleNotInterested(selected._id, false)}
                          disabled={doneLoading === String(selected._id)}
                          className="px-3.5 py-1.5 rounded-lg bg-white text-rose-700 border border-rose-300 hover:bg-rose-600 hover:text-white text-[10px] font-black uppercase tracking-widest transition-all disabled:opacity-50 cursor-pointer shrink-0"
                        >
                          {doneLoading === String(selected._id) ? 'WAIT...' : 'RESTORE FOLLOW-UP'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleToggleNotInterested(selected._id, true)}
                        disabled={doneLoading === String(selected._id)}
                        className="w-full py-3 text-xs font-black rounded-xl transition-all uppercase tracking-widest flex items-center justify-center gap-2 bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-600 hover:text-white active:scale-[0.98] disabled:opacity-50 cursor-pointer"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M18.364 18.364A9 9 0 0 0 5.636 5.636m12.728 12.728A9 9 0 0 1 5.636 5.636m12.728 12.728L5.636 5.636" />
                        </svg>
                        {doneLoading === String(selected._id) ? 'PROCESSING...' : 'NO MEDICINE NEEDED (STOP FOLLOW-UP)'}
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Manual Add Modal ── */}
      {manualModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-[2rem] w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
            <div className="px-6 py-5 border-b border-gray-100 flex items-center justify-between bg-blue-50">
              <h3 className="text-lg font-black text-blue-900 tracking-tight flex items-center gap-2">
                <svg className="w-5 h-5 text-blue-600" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" /></svg>
                Manually Add Followup
              </h3>
              <button onClick={() => setManualModalOpen(false)} className="w-8 h-8 flex items-center justify-center rounded-full bg-blue-100/50 text-blue-600 hover:bg-blue-200 transition-colors">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              <form id="smx-manual-form" onSubmit={handleManualSubmit} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Customer Name *</label>
                    <input required className={inputCls} value={manualForm.name} onChange={e => setManualForm(p => ({ ...p, name: e.target.value }))} placeholder="Full name" />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 flex items-center gap-2">
                      Phone * {autofilling && <div className="w-3 h-3 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />}
                    </label>
                    <input required className={inputCls} value={manualForm.phone} onChange={e => setManualForm(p => ({ ...p, phone: e.target.value }))} placeholder="10-digit phone" />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">City</label>
                    <input className={inputCls} value={manualForm.city} onChange={e => setManualForm(p => ({ ...p, city: e.target.value }))} />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">State</label>
                    <input className={inputCls} value={manualForm.state} onChange={e => setManualForm(p => ({ ...p, state: e.target.value }))} />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Medicine / Product *</label>
                    <input required className={inputCls} value={manualForm.medicine} onChange={e => setManualForm(p => ({ ...p, medicine: e.target.value }))} placeholder="e.g. Migraine Kit" />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Delivered Date *</label>
                    <input required type="date" className={inputCls} value={manualForm.delivered_date} onChange={e => setManualForm(p => ({ ...p, delivered_date: e.target.value }))} />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Amount (₹)</label>
                    <input type="number" className={inputCls} value={manualForm.amount} onChange={e => setManualForm(p => ({ ...p, amount: e.target.value }))} placeholder="e.g. 2000" />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Order ID</label>
                    <input className={inputCls} value={manualForm.order_id} onChange={e => setManualForm(p => ({ ...p, order_id: e.target.value }))} />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Courier</label>
                    <input className={inputCls} value={manualForm.courier_name} onChange={e => setManualForm(p => ({ ...p, courier_name: e.target.value }))} />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Payment Method</label>
                    <input className={inputCls} value={manualForm.payment_method} onChange={e => setManualForm(p => ({ ...p, payment_method: e.target.value }))} placeholder="cod / prepaid" />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Pincode</label>
                    <input className={inputCls} value={manualForm.pincode} onChange={e => setManualForm(p => ({ ...p, pincode: e.target.value }))} />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Kit Number *</label>
                    <select
                      className={inputCls}
                      value={manualForm.kit_number || 1}
                      onChange={e => setManualForm(p => ({ ...p, kit_number: Number(e.target.value) }))}
                    >
                      <option value={1}>1st Kit</option>
                      <option value={2}>2nd Kit</option>
                      <option value={3}>3rd Kit</option>
                      <option value={4}>4th Kit</option>
                      <option value={5}>5th Kit</option>
                      <option value={6}>6th Kit</option>
                      <option value={7}>7th Kit</option>
                      <option value={8}>8th Kit</option>
                      <option value={9}>9th Kit</option>
                      <option value={10}>10th Kit</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Address</label>
                  <textarea className={inputCls} rows={2} value={manualForm.address} onChange={e => setManualForm(p => ({ ...p, address: e.target.value }))} />
                </div>
              </form>
            </div>
            <div className="px-6 py-4 border-t border-gray-100 bg-gray-50 flex gap-3">
              <button type="button" onClick={() => setManualModalOpen(false)} className="flex-1 py-3.5 rounded-xl text-sm font-bold text-gray-600 bg-white border border-gray-200 hover:bg-gray-50 transition-colors">Cancel</button>
              <button type="submit" form="smx-manual-form" disabled={manualSaving} className="flex-1 py-3.5 rounded-xl text-sm font-bold text-white shadow-md transition-all active:scale-95 disabled:opacity-50" style={{ background: 'linear-gradient(135deg, #2563eb, #1d4ed8)' }}>
                {manualSaving ? 'Saving...' : 'Add Followup'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Book Appointment Modal ── */}
      {apptModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-[2rem] w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
            <div className="px-6 py-5 border-b border-gray-100 flex items-center justify-between bg-emerald-50">
              <h3 className="text-lg font-black text-emerald-900 tracking-tight flex items-center gap-2">
                <svg className="w-5 h-5 text-emerald-600" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5" /></svg>
                Book Doctor Appointment
              </h3>
              <button onClick={() => setApptModalOpen(false)} className="w-8 h-8 flex items-center justify-center rounded-full bg-emerald-100/50 text-emerald-600 hover:bg-emerald-200 transition-colors">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              {apptError && (
                <div className="bg-red-50 text-red-600 text-xs p-3 rounded-xl font-bold border border-red-100 mb-4">{apptError}</div>
              )}
              <form id="smx-appt-form" onSubmit={handleApptSubmit} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Patient Name *</label>
                    <input required className={inputCls} value={apptForm.patientName} onChange={e => setApptForm(p => ({ ...p, patientName: e.target.value }))} />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Phone *</label>
                    <input required className={inputCls} value={apptForm.phone} onChange={e => setApptForm(p => ({ ...p, phone: e.target.value }))} />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Department *</label>
                    <select required className={inputCls} value={apptForm.department} onChange={e => setApptForm(p => ({ ...p, department: e.target.value, doctorName: '' }))}>
                      <option value="">Select Department</option>
                      {(user?.role === 'admin' || user?.role === 'manager' || !user?.departments?.length ? ['migraine', 'piles'] : user.departments).map(d => (
                        <option key={d} value={d}>{d.toUpperCase()}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Doctor Name *</label>
                    <select required className={inputCls} value={apptForm.doctorName} onChange={e => setApptForm(p => ({ ...p, doctorName: e.target.value }))}>
                      <option value="">Select Doctor</option>
                      {apptDoctors.filter(d => !apptForm.department || !d.departments?.length || d.departments.includes(apptForm.department)).map(d => (
                        <option key={d._id} value={d.name}>
                          {d.name}{d.specialization ? ` — ${d.specialization}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Appointment Date *</label>
                  <input type="date" required className={inputCls} value={apptForm.appointmentDate} onChange={e => setApptForm(p => ({ ...p, appointmentDate: e.target.value }))} />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Appointment Type</label>
                    <select className={inputCls} value={apptForm.type} onChange={e => setApptForm(p => ({ ...p, type: e.target.value }))}>
                      {['consultation', 'follow_up', 'panchakarma', 'ayurveda', 'other'].map(t => (
                        <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Patient Type</label>
                    <select className={inputCls} value={apptForm.patientType} onChange={e => setApptForm(p => ({ ...p, patientType: e.target.value }))}>
                      <option value="new">New Patient</option>
                      <option value="old">Old Patient</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Age (Years)</label>
                    <input type="number" min="1" max="120" placeholder="e.g. 35" className={inputCls} value={apptForm.age || ''} onChange={e => setApptForm(p => ({ ...p, age: e.target.value }))} />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Weight (kg)</label>
                    <input type="number" min="1" max="300" step="0.1" placeholder="e.g. 65" className={inputCls} value={apptForm.weight || ''} onChange={e => setApptForm(p => ({ ...p, weight: e.target.value }))} />
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Problem / Complaint</label>
                  <textarea className={inputCls} rows={2} value={apptForm.problem} onChange={e => setApptForm(p => ({ ...p, problem: e.target.value }))} />
                </div>

                <div>
                  <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1 block">Notes</label>
                  <textarea className={inputCls} rows={2} value={apptForm.notes} onChange={e => setApptForm(p => ({ ...p, notes: e.target.value }))} />
                </div>
              </form>
            </div>
            <div className="px-6 py-4 border-t border-gray-100 bg-gray-50 flex gap-3">
              <button type="button" onClick={() => setApptModalOpen(false)} className="flex-1 py-3.5 rounded-xl text-sm font-bold text-gray-600 bg-white border border-gray-200 hover:bg-gray-50 transition-colors">Cancel</button>
              <button type="submit" form="smx-appt-form" disabled={apptLoading} className="flex-1 py-3.5 rounded-xl text-sm font-bold text-white shadow-md transition-all active:scale-95 disabled:opacity-50" style={{ background: 'linear-gradient(135deg, #10b981, #059669)' }}>
                {apptLoading ? 'Booking...' : 'Book Appointment'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Add-on Re-Order Verification Popup Modal ── */}
      {addonModalOpen && addonForm.targetOrder && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/60 backdrop-blur-md">
          <div className="bg-white rounded-[2rem] w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[90vh] animate-fadeIn">
            <div className="px-6 py-5 border-b border-orange-100 flex items-center justify-between bg-gradient-to-r from-orange-500 to-amber-600 text-white">
              <div>
                <h3 className="text-lg font-black tracking-tight flex items-center gap-2">
                  Add-on Re-Order Verification
                </h3>
                <p className="text-xs text-orange-100 font-bold mt-0.5">
                  {addonForm.targetOrder.billing_customer_name} · {addonForm.targetOrder.billing_phone}
                </p>
              </div>
              <button onClick={() => setAddonModalOpen(false)} className="w-8 h-8 flex items-center justify-center rounded-full bg-white/20 hover:bg-white/30 text-white transition-colors">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              <form id="smx-addon-modal-form" onSubmit={handleAddonSubmit} className="space-y-4">
                <div>
                  <label className="text-[10px] font-black uppercase tracking-widest text-orange-900 mb-1 block">Add-on Product / Medicine *</label>
                  <input required className={inputCls} value={addonForm.medicine} onChange={e => setAddonForm(p => ({ ...p, medicine: e.target.value }))} placeholder="e.g. Migraine Wellness / Extra Syrup" />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase tracking-widest text-orange-900 mb-1 block">Price / Amount (₹) *</label>
                  <input required type="number" className={inputCls} value={addonForm.price} onChange={e => setAddonForm(p => ({ ...p, price: e.target.value }))} placeholder="e.g. 700" />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase tracking-widest text-orange-900 mb-1 block">Add-on Remarks / Problem Notes</label>
                  <textarea className={inputCls + ' resize-none'} rows={3} value={addonForm.notes} onChange={e => setAddonForm(p => ({ ...p, notes: e.target.value }))} placeholder="Enter specific add-on order notes or patient complaint..." />
                </div>
              </form>
            </div>
            <div className="px-6 py-4 border-t border-gray-100 bg-gray-50 flex gap-3">
              <button type="button" onClick={() => setAddonModalOpen(false)} className="flex-1 py-3.5 rounded-xl text-sm font-bold text-gray-600 bg-white border border-gray-200 hover:bg-gray-50 transition-colors">Cancel</button>
              <button type="submit" form="smx-addon-modal-form" disabled={addonSaving} className="flex-1 py-3.5 rounded-xl text-sm font-bold text-white shadow-md transition-all active:scale-95 disabled:opacity-50" style={{ background: 'linear-gradient(135deg, #f97316, #ea580c)' }}>
                {addonSaving ? 'Saving & Sending...' : 'Save & Send to Verification'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ── Auto-Distribute Percentage Modal ── */}
      {autoDistModalOpen && (() => {
        const visibleStaff = supportStaffList.filter(s => distDepartment === 'all' || isDeptMatch(s.departments, distDepartment));
        const totalPct = visibleStaff.reduce((sum, s) => sum + (Number(distAllocations[s._id]) || 0), 0);
        const pendingOrdersPool = all.filter(o => {
          if (o.followup_done || o.sent_to_verification) return false;
          if (distDepartment !== 'all' && !isDeptMatch([distDepartment], o.department)) return false;
          if (!distReassignAll && o.support_staff) return false;
          return true;
        });
        const targetCount = pendingOrdersPool.length;

        return (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div className="bg-white rounded-[2rem] w-full max-w-xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
              <div className="px-6 py-5 border-b border-indigo-100 flex items-center justify-between bg-gradient-to-r from-indigo-600 to-violet-600 text-white">
                <div>
                  <h3 className="text-lg font-black tracking-tight">Support Follow-up Distribution</h3>
                  <p className="text-xs text-indigo-100 font-medium mt-0.5">Set percentage (%) for each support staff to distribute follow-ups</p>
                </div>
                <button onClick={() => setAutoDistModalOpen(false)} className="w-8 h-8 flex items-center justify-center rounded-full bg-white/20 hover:bg-white/30 text-white transition-colors cursor-pointer">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              </div>

              <form id="smx-autodist-form" onSubmit={handleAutoAssignSubmit} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
                {/* Controls row: Department & Equal Split */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-gray-50 p-3 rounded-2xl border border-gray-100">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black uppercase tracking-widest text-gray-500">Dept:</span>
                    <select
                      value={distDepartment}
                      onChange={e => setDistDepartment(e.target.value)}
                      className="px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-bold text-gray-700 outline-none cursor-pointer"
                    >
                      <option value="all">All Departments</option>
                      <option value="migraine">Migraine Only</option>
                      <option value="piles">Piles Only</option>
                    </select>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyEqualSplit(true)}
                      className="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[11px] font-bold transition cursor-pointer"
                    >
                      Equal (Present)
                    </button>
                    <button
                      type="button"
                      onClick={() => applyEqualSplit(false)}
                      className="px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-bold transition cursor-pointer"
                    >
                      Equal (All)
                    </button>
                  </div>
                </div>

                {/* Staff Percentage List */}
                {visibleStaff.length === 0 ? (
                  <div className="text-center py-8 text-sm font-bold text-gray-400">No support staff found for this department.</div>
                ) : (
                  <div className="space-y-2.5">
                    {visibleStaff.map((s, idx) => {
                      const pct = Number(distAllocations[s._id] ?? 0);
                      const currentAssigned = all.filter(o => !o.followup_done && !o.sent_to_verification && String(o.support_staff?._id || o.support_staff) === String(s._id)).length;
                      const estCount = totalPct > 0 ? Math.round((pct / totalPct) * targetCount) : 0;

                      return (
                        <div key={s._id} className="p-3.5 rounded-2xl border border-gray-100 bg-white shadow-2xs hover:border-indigo-200 transition space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className={`w-9 h-9 rounded-xl bg-gradient-to-br ${ROLE_GRADIENT[idx % ROLE_GRADIENT.length]} flex items-center justify-center text-white text-xs font-black shrink-0`}>
                                {initials(s.name)}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-sm font-bold text-gray-800 truncate">{s.name}</span>
                                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${s.isPresentToday ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                                    {s.isPresentToday ? 'Present' : 'Offline'}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                  {(s.departments || []).map(d => (
                                    <span key={d} className={`px-1.5 py-0.2 rounded text-[9px] font-black uppercase ${d === 'piles' ? 'bg-amber-50 text-amber-700 border border-amber-200' : 'bg-sky-50 text-sky-700 border border-sky-200'}`}>
                                      {d}
                                    </span>
                                  ))}
                                  <span className="text-[10px] font-semibold text-gray-400">Current: {currentAssigned}</span>
                                  {targetCount > 0 && (
                                    <span className="text-[10px] font-bold text-indigo-600">• Est: ~{estCount}</span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                value={distAllocations[s._id] ?? 0}
                                onChange={e => {
                                  const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                                  setDistAllocations(prev => ({ ...prev, [s._id]: val }));
                                }}
                                className="w-16 text-center border border-gray-200 rounded-xl py-1.5 text-sm font-black text-gray-900 bg-gray-50 focus:outline-none focus:ring-2 focus:ring-indigo-400"
                              />
                              <span className="text-xs font-black text-gray-500">%</span>
                            </div>
                          </div>

                          <input
                            type="range"
                            min="0"
                            max="100"
                            step="5"
                            value={pct}
                            onChange={e => setDistAllocations(prev => ({ ...prev, [s._id]: Number(e.target.value) }))}
                            className="w-full accent-indigo-600 h-1.5 bg-gray-100 rounded-lg cursor-pointer"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Total & Mode Toggle */}
                <div className="bg-gray-50 rounded-2xl p-3.5 border border-gray-100 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-gray-600">Total Allocation</span>
                    <div className="flex items-center gap-2">
                      <span className={`px-2.5 py-1 rounded-lg text-xs font-black ${
                        totalPct === 100
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                          : totalPct === 0
                            ? 'bg-rose-100 text-rose-700 border border-rose-200'
                            : 'bg-amber-100 text-amber-800 border border-amber-200'
                      }`}>
                        {totalPct}%
                      </span>
                      {totalPct !== 100 && totalPct > 0 && (
                        <span className="text-[10px] font-bold text-amber-700">(Auto-normalized proportionally)</span>
                      )}
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 cursor-pointer pt-2 border-t border-gray-200/70">
                    <input
                      type="checkbox"
                      checked={distReassignAll}
                      onChange={e => setDistReassignAll(e.target.checked)}
                      className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    <span className="text-xs font-bold text-gray-700">
                      Re-distribute ALL pending follow-ups ({all.filter(o => !o.followup_done && !o.sent_to_verification && (distDepartment === 'all' || isDeptMatch([distDepartment], o.department))).length})
                      <span className="block text-[10px] font-medium text-gray-400">
                        Unchecked = only unassigned / offline-staff follow-ups ({all.filter(o => !o.followup_done && !o.sent_to_verification && !o.support_staff && (distDepartment === 'all' || isDeptMatch([distDepartment], o.department))).length} unassigned)
                      </span>
                    </span>
                  </label>
                </div>
              </form>

              <div className="px-6 py-4 border-t border-gray-100 bg-gray-50 flex gap-3">
                <button
                  type="button"
                  onClick={() => setAutoDistModalOpen(false)}
                  className="flex-1 py-3 rounded-xl text-sm font-bold text-gray-600 bg-white border border-gray-200 hover:bg-gray-50 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  form="smx-autodist-form"
                  disabled={autoAssigning || totalPct <= 0}
                  className="flex-1 py-3 rounded-xl text-sm font-bold text-white shadow-md transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                  style={{ background: 'linear-gradient(135deg, #4f46e5, #7c3aed)' }}
                >
                  {autoAssigning ? 'Distributing...' : 'Save & Distribute'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
