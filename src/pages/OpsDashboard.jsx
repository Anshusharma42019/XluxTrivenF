import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  Package, User, MessageSquare, CheckCircle2, XCircle, RefreshCw,
  Save, Edit3, FileText, BarChart3, RotateCcw, Clock, Trophy, Info,
  Star, AlertTriangle, Zap, Check, X, Truck, Pill, ChevronUp, ChevronDown, ClipboardList
} from 'lucide-react';
import {
  fetchKPIs, fetchTrend, fetchFunnel, fetchRtoReasons,
  fetchAging, fetchLeaderboard, fetchShipments, fetchAlerts, clearOpsDashboardCache, getCachedOpsItem
} from '../services/opsDashboard.service';
import RtoVerificationModal from '../components/RtoVerificationModal';
import OpsInteraktModal from '../components/OpsInteraktModal';
import InvoiceModal from '../components/InvoiceModal';
import BulkInvoiceModal from '../components/BulkInvoiceModal';

/* ─── Helpers ─────────────────────────────────────────────────────────────── */
const fmtNum = (n) => {
  if (n === null || n === undefined) return '—';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return String(n);
};
const fmtPct = (n) => (n === null || n === undefined ? '—' : `${n}%`);
const fmtDays = (n) => (n === null || n === undefined ? '—' : `${n}d`);
const fmtCurr = (n) => (n === null || n === undefined ? '—' : `₹${fmtNum(n)}`);

function ChangeChip({ value }) {
  if (value === undefined || value === null) return null;
  const up = value >= 0;
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 11, fontWeight: 700,
      color: up ? '#16a34a' : '#dc2626',
      background: up ? 'rgba(22,163,74,0.1)' : 'rgba(220,38,38,0.1)',
      padding: '2px 6px', borderRadius: 8,
    }}>
      {up ? '↑' : '↓'} {Math.abs(value)}%
    </span>
  );
}

const STATUS_COLORS = {
  totalShipments: '#0f172a',
  pickupPending: '#f59e0b',
  inTransit: '#8b5cf6',
  delivered: '#16a34a', oldDelivered: '#059669', ofd: '#2563eb', undelivered: '#d97706',
  rto: '#dc2626', rtoIntersite: '#7c3aed', verified: '#0891b2',
  revenue: '#10b981', blOfd: '#3b82f6', blUndelivered: '#f59e0b', blRto: '#ef4444', blRtoIntersite: '#9333ea',
  interaktReplies: '#16a34a', replyReattempt: '#2563eb', replyDawa: '#059669',
};


/* ─── Sparkline (mini SVG line) ──────────────────────────────────────────── */
function Sparkline({ data = [], color = '#16a34a', height = 28 }) {
  if (data.length <= 1) return null;
  const safeData = data.map(v => (typeof v === 'number' && !isNaN(v)) ? v : 0);
  const max = Math.max(...safeData, 1);
  const w = 80; const h = height;
  const pts = safeData.map((v, i) => `${(i / (safeData.length - 1)) * w},${h - (v / max) * h}`).join(' ');
  return (
    <svg width={w} height={h} style={{ overflow: 'visible' }}>
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/* ─── KPI Card ────────────────────────────────────────────────────────────── */
function KpiCard({ label, value, change, color, formatter = fmtNum, sparkData = [], onClick, icon, subtext, unit }) {
  // Derive unit label from formatter type when not provided
  const unitLabel = unit !== undefined ? unit
    : formatter === fmtPct ? 'Rate'
    : formatter === fmtDays ? 'Days'
    : formatter === fmtCurr ? 'Revenue'
    : 'Orders';

  return (
    <div
      onClick={onClick}
      className="group relative overflow-hidden transition-all duration-300 ease-out active:scale-95 flex flex-col justify-between"
      style={{
        background: `linear-gradient(135deg, ${color}0A, ${color}14)`,
        border: `1px solid ${color}25`,
        borderRadius: 16, padding: '20px', cursor: onClick ? 'pointer' : 'default',
        boxShadow: `0 4px 12px -2px ${color}15`,
        minHeight: 110,
      }}
      onMouseEnter={e => { 
        e.currentTarget.style.boxShadow = `0 8px 24px -4px ${color}40`; 
        e.currentTarget.style.transform = 'translateY(-4px)'; 
        e.currentTarget.style.borderColor = `${color}40`;
      }}
      onMouseLeave={e => { 
        e.currentTarget.style.boxShadow = `0 4px 12px -2px ${color}15`; 
        e.currentTarget.style.transform = 'none'; 
        e.currentTarget.style.borderColor = `${color}25`;
      }}
    >
      {/* Ambient glow in corner */}
      <div className="absolute -right-6 -bottom-6 w-32 h-32 rounded-full blur-2xl group-hover:scale-150 transition-transform duration-700 pointer-events-none" style={{ background: color, opacity: 0.1 }}></div>
      {/* Glass reflection */}
      <div className="absolute inset-0 bg-gradient-to-b from-white/40 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none"></div>
      
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', position: 'relative', zIndex: 10, width: '100%', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div style={{ fontSize: 11.5, fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.5, textShadow: '0 1px 2px rgba(255,255,255,0.8)' }}>{label}</div>
          {subtext && <div title={subtext} style={{ fontSize: 10, background: 'rgba(255,255,255,0.6)', backdropFilter: 'blur(4px)', color: '#64748b', padding: '2px 6px', borderRadius: 4, cursor: 'help' }}>ℹ</div>}
        </div>
        <div style={{ width: 24, height: 24, borderRadius: '50%', background: 'rgba(255,255,255,0.5)', backdropFilter: 'blur(8px)', border: '1px solid rgba(255,255,255,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, boxShadow: '0 2px 6px rgba(0,0,0,0.05)' }} className="group-hover:scale-110 transition-transform">
          <div style={{ width: 6, height: 6, borderRadius: '50%', background: color, boxShadow: `0 0 8px ${color}` }}></div>
        </div>
      </div>
      
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', position: 'relative', zIndex: 10, marginTop: 16 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
          <div style={{ fontSize: 36, fontWeight: 900, color: color, lineHeight: 1, letterSpacing: '-0.02em', textShadow: '0 1px 2px rgba(0,0,0,0.05)' }}>
            {value !== undefined ? formatter(value) : <span style={{ opacity: .4, fontSize: 20 }}>—</span>}
          </div>
          <span style={{ fontSize: 10, fontWeight: 700, opacity: 0.5, textTransform: 'uppercase', letterSpacing: 1, color }}>{unitLabel}</span>
        </div>
        
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
          <ChangeChip value={change} />
          {sparkData && sparkData.length > 0 && <div style={{ width: 60 }}><Sparkline data={sparkData} color={color} /></div>}
        </div>
      </div>
      
      {/* Accent line at bottom */}
      <div className="absolute bottom-0 left-0 right-0 h-1 transition-opacity pointer-events-none group-hover:opacity-30" style={{ background: color, opacity: 0.15 }}></div>
    </div>
  );
}

/* ─── Trend Chart (SVG area) ─────────────────────────────────────────────── */
function TrendChart({ data = [] }) {
  const [hovered, setHovered] = useState(null);

  if (!data.length) return <div style={{ textAlign: 'center', color: '#94a3b8', padding: 40 }}>No trend data</div>;

  const keys = ['delivered', 'ofd', 'undelivered', 'rto', 'rtoIntersite'];
  const colors = [STATUS_COLORS.delivered, STATUS_COLORS.ofd, STATUS_COLORS.undelivered, STATUS_COLORS.rto, STATUS_COLORS.rtoIntersite];
  const labels = ['Delivered', 'OFD', 'Undelivered', 'RTO', 'RTO Intersite'];

  const maxVal = Math.max(...data.map(d => keys.reduce((s, k) => s + (d[k] || 0), 0)), 1);
  const W = 100, H = 100;

  const getY = (val) => H - (val / maxVal) * H;
  const getX = (i) => data.length <= 1 ? W / 2 : (i / (data.length - 1)) * W;

  const buildPath = (key) => {
    if (data.length <= 1) return "";
    const pts = data.map((d, i) => `${getX(i).toFixed(1)},${getY(d[key] || 0).toFixed(1)}`).join(' L ');
    return `M ${pts}`;
  };

  return (
    <div>
      <svg viewBox={`0 0 100 100`} style={{ width: '100%', height: 200, overflow: 'visible' }} preserveAspectRatio="none">
        {keys.map((key, ki) => (
          <g key={key}>
            {data.length > 1 && (
              <path d={buildPath(key)} fill="none" stroke={colors[ki]} strokeWidth={0.8} strokeLinecap="round" strokeLinejoin="round" opacity={0.9} />
            )}
            {data.length === 1 && (
              <circle cx={getX(0)} cy={getY(data[0][key] || 0)} r={1.5} fill={colors[ki]} opacity={0.9} />
            )}
          </g>
        ))}
        {/* X-axis labels */}
        {data.filter((_, i) => i % Math.max(1, Math.floor(data.length / 6)) === 0).map((d, i, arr) => {
          const origIdx = data.indexOf(d);
          return (
            <text key={i} x={getX(origIdx)} y={H + 5} fontSize={3} fill="#94a3b8" textAnchor="middle">
              {d.date?.slice(5)}
            </text>
          );
        })}
      </svg>
      {/* Legend */}
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 8 }}>
        {keys.map((key, ki) => (
          <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: '#64748b' }}>
            <span style={{ width: 12, height: 3, borderRadius: 2, background: colors[ki], display: 'inline-block' }} />
            {labels[ki]}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─── Funnel ─────────────────────────────────────────────────────────────── */
function FunnelChart({ data }) {
  if (!data) return null;
  const steps = [
    { label: 'Verified', value: data.verified, color: STATUS_COLORS.verified },
    { label: 'OFD', value: data.ofd, color: STATUS_COLORS.ofd },
    { label: 'Delivered', value: data.delivered, color: STATUS_COLORS.delivered },
    { label: 'Undelivered', value: data.undelivered, color: STATUS_COLORS.undelivered },
    { label: 'RTO', value: data.rto, color: STATUS_COLORS.rto },
  ];
  const max = Math.max(...steps.map(s => s.value || 0), 1);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {steps.map((s, i) => (
        <div key={s.label} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 100, fontSize: 12, color: '#64748b', fontWeight: 600, textAlign: 'right', flexShrink: 0 }}>{s.label}</div>
          <div style={{ flex: 1, background: '#f1f5f9', borderRadius: 8, overflow: 'hidden', height: 24 }}>
            <div style={{ width: `${((s.value || 0) / max) * 100}%`, height: '100%', background: s.color, borderRadius: 8, transition: 'width .6s', minWidth: s.value > 0 ? 4 : 0 }} />
          </div>
          <div style={{ width: 60, fontSize: 13, fontWeight: 700, color: '#0f172a', textAlign: 'right', flexShrink: 0 }}>{fmtNum(s.value || 0)}</div>
        </div>
      ))}
    </div>
  );
}

/* ─── Donut for RTO Reasons ──────────────────────────────────────────────── */
const RTO_REASON_COLORS = ['#dc2626', '#d97706', '#7c3aed', '#2563eb', '#94a3b8'];

function DonutChart({ reasons = [] }) {
  const total = reasons.reduce((s, r) => s + r.count, 0) || 1;
  const R = 40, CX = 50, CY = 50;
  const segments = [];
  reasons.slice(0, 5).reduce((cumulative, r, i) => {
    const pct = r.count / total;
    const startAngle = cumulative * 2 * Math.PI - Math.PI / 2;
    const newCumulative = cumulative + pct;
    const endAngle = newCumulative * 2 * Math.PI - Math.PI / 2;
    const x1 = CX + R * Math.cos(startAngle);
    const y1 = CY + R * Math.sin(startAngle);
    const x2 = CX + R * Math.cos(endAngle);
    const y2 = CY + R * Math.sin(endAngle);
    const largeArc = pct > 0.5 ? 1 : 0;
    segments.push({ d: `M ${CX} ${CY} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${R} ${R} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`, color: RTO_REASON_COLORS[i], pct, reason: r.reason, count: r.count });
    return newCumulative;
  }, 0);

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 24, flexWrap: 'wrap' }}>
      <svg viewBox="0 0 100 100" width={140} height={140}>
        {segments.map((s, i) => <path key={i} d={s.d} fill={s.color} opacity={0.9} />)}
        <circle cx={CX} cy={CY} r={22} fill="white" />
        <text x={CX} y={CY + 1} textAnchor="middle" dominantBaseline="middle" fontSize={8} fontWeight="bold" fill="#0f172a">{total}</text>
        <text x={CX} y={CY + 9} textAnchor="middle" fontSize={4} fill="#94a3b8">total</text>
      </svg>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {segments.map((s, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: s.color, flexShrink: 0 }} />
            <span style={{ color: '#374151', fontWeight: 600 }}>{s.reason}</span>
            <span style={{ color: '#9ca3af', marginLeft: 'auto', paddingLeft: 8 }}>{s.count} ({(s.pct * 100).toFixed(0)}%)</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─── Aging Row ──────────────────────────────────────────────────────────── */
function AgingTable({ rows = [], title, color, emptyMsg, onVerifyClick, showVerify, showInterakt, onSendInterakt }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? rows : rows.slice(0, 5);
  if (!rows.length) return (
    <div style={{ padding: '16px 0', color: '#94a3b8', fontSize: 13, textAlign: 'center' }}>{emptyMsg}</div>
  );
  return (
    <div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ borderBottom: '2px solid #f1f5f9' }}>
              {['AWB', 'Customer', 'City/State', 'Courier', 'Status', 'Updated', 'Attempts', 'Amount'].map(h => (
                <th key={h} style={{ padding: '8px 10px', textAlign: 'left', fontWeight: 700, color: '#64748b', fontSize: 11, whiteSpace: 'nowrap' }}>{h}</th>
              ))}
              {(showVerify || showInterakt) && <th style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 700, color: '#64748b', fontSize: 11, whiteSpace: 'nowrap' }}>Action</th>}
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => {
              const isNoNeed = r.rto_verification_action === 'no_need';
              const isVerif = r.rto_verification_action === 'send_to_verification';
              const isCancelled = isNoNeed || isVerif;
              const textStyle = { 
                textDecoration: isCancelled ? 'line-through' : 'none', 
                textDecorationColor: isVerif ? '#16a34a' : (isNoNeed ? '#dc2626' : 'inherit'),
                textDecorationThickness: isCancelled ? '2px' : 'auto',
                opacity: isCancelled ? 0.7 : 1 
              };
              
              return (
                <tr key={i} style={{ borderBottom: '1px solid #f8fafc', transition: 'background .15s' }}
                  onMouseEnter={e => e.currentTarget.style.background = '#f8fafc'}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                  <td style={{ padding: '10px 10px', fontFamily: 'monospace', fontSize: 12, color: '#0f172a', fontWeight: 600, ...textStyle }}>{r.awb_code || '—'}</td>
                  <td style={{ padding: '10px 10px', color: '#374151', maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', ...textStyle }}>{r.billing_customer_name || '—'}</td>
                  <td style={{ padding: '10px 10px', color: '#64748b', whiteSpace: 'nowrap', ...textStyle }}>{[r.billing_city, r.billing_state].filter(Boolean).join(', ') || '—'}</td>
                  <td style={{ padding: '10px 10px', color: '#64748b', whiteSpace: 'nowrap', ...textStyle }}>{r.courier_name || '—'}</td>
                  <td style={{ padding: '10px 10px', ...textStyle }}>
                    <span style={{ background: color + '18', color, padding: '2px 8px', borderRadius: 6, fontSize: 11, fontWeight: 700 }}>{r.status}</span>
                  </td>
                  <td style={{ padding: '10px 10px', color: '#94a3b8', fontSize: 12, whiteSpace: 'nowrap', ...textStyle }}>
                    {r.status_updated_at ? new Date(r.status_updated_at).toLocaleDateString('en-IN') : '—'}
                  </td>
                  <td style={{ padding: '10px 10px', textAlign: 'center', fontWeight: 700, color: r.delivery_attempt >= 3 ? '#dc2626' : '#374151', ...textStyle }}>{r.delivery_attempt || 1}</td>
                  <td style={{ padding: '10px 10px', color: '#374151', fontWeight: 600, ...textStyle }}>₹{(r.sub_total || 0).toLocaleString('en-IN')}</td>
                  {(showVerify || showInterakt) && (
                    <td style={{ padding: '10px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {showInterakt && (
                        <button
                          onClick={() => onSendInterakt(r)}
                          style={{
                            padding: '4px 8px', borderRadius: 6, border: '1px solid #bbf7d0', background: '#f0fdf4',
                            color: '#16a34a', fontSize: 11, fontWeight: 700, cursor: 'pointer', marginRight: 6
                          }}
                        >
                          💬 WhatsApp
                        </button>
                      )}
                      {showVerify && (
                        r.rto_verification_action === 'wants_again' ? (
                          <span style={{ fontSize: 11, fontWeight: 600, color: '#16a34a', background: '#dcfce7', padding: '2px 6px', borderRadius: 4 }}>Verified ✅</span>
                        ) : (
                          <button 
                            onClick={() => onVerifyClick(r)}
                            style={{
                              padding: '4px 10px', borderRadius: 6, border: '1px solid #e2e8f0', background: '#fff',
                              color: '#3b82f6', fontSize: 11, fontWeight: 600, cursor: 'pointer'
                            }}
                          >
                            RTO Verification
                          </button>
                        )
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > 5 && (
        <button onClick={() => setExpanded(!expanded)} style={{
          marginTop: 8, background: 'none', border: 'none', color: '#2563eb', fontSize: 12, fontWeight: 600,
          cursor: 'pointer', padding: '4px 0', display: 'inline-flex', alignItems: 'center', gap: 4
        }}>
          {expanded ? <>Show less <ChevronUp size={13} /></> : <>Show all {rows.length} <ChevronDown size={13} /></>}
        </button>
      )}
    </div>
  );
}

/* ─── Leaderboard ────────────────────────────────────────────────────────── */
function LeaderboardTable({ rows = [], sortKey, sortDir, onSort }) {
  const cols = [
    { key: 'courier', label: 'Courier / Partner' },
    { key: 'total', label: 'Total' },
    { key: 'delivered', label: 'Delivered' },
    { key: 'deliveryRate', label: 'Delivery %' },
    { key: 'rto', label: 'RTO' },
    { key: 'rtoRate', label: 'RTO %' },
    { key: 'undelivered', label: 'NDR' },
    { key: 'avgTat', label: 'Avg TAT (d)' },
  ];

  const badge = (rate) => {
    if (rate >= 80) return { bg: '#dcfce7', color: '#16a34a', label: 'Excellent', icon: <Star size={12} style={{ color: '#16a34a', fill: '#16a34a' }} /> };
    if (rate >= 60) return { bg: '#fef9c3', color: '#ca8a04', label: 'Average', icon: <AlertTriangle size={12} style={{ color: '#ca8a04' }} /> };
    return { bg: '#fee2e2', color: '#dc2626', label: 'Poor', icon: <XCircle size={12} style={{ color: '#dc2626' }} /> };
  };

  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead>
          <tr style={{ borderBottom: '2px solid #f1f5f9' }}>
            <th style={{ padding: '8px 12px', textAlign: 'left', fontWeight: 700, color: '#64748b', fontSize: 11 }}>#</th>
            {cols.map(c => (
              <th key={c.key} onClick={() => onSort(c.key)}
                style={{ padding: '8px 12px', textAlign: 'left', fontWeight: 700, color: '#64748b', fontSize: 11, cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}>
                {c.label} {sortKey === c.key ? (sortDir === 'asc' ? '↑' : '↓') : ''}
              </th>
            ))}
            <th style={{ padding: '8px 12px', textAlign: 'left', fontWeight: 700, color: '#64748b', fontSize: 11 }}>Grade</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const b = badge(r.deliveryRate);
            return (
              <tr key={i} style={{ borderBottom: '1px solid #f8fafc', transition: 'background .15s' }}
                onMouseEnter={e => e.currentTarget.style.background = '#f8fafc'}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                <td style={{ padding: '12px 12px', color: '#94a3b8', fontWeight: 700 }}>{i + 1}</td>
                <td style={{ padding: '12px 12px', fontWeight: 700, color: '#0f172a', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.courier}</td>
                <td style={{ padding: '12px 12px', color: '#374151' }}>{r.total}</td>
                <td style={{ padding: '12px 12px', color: STATUS_COLORS.delivered, fontWeight: 700 }}>{r.delivered}</td>
                <td style={{ padding: '12px 12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <div style={{ flex: 1, background: '#f1f5f9', borderRadius: 4, height: 6, maxWidth: 60, overflow: 'hidden' }}>
                      <div style={{ width: `${r.deliveryRate}%`, height: '100%', background: STATUS_COLORS.delivered, borderRadius: 4 }} />
                    </div>
                    <span style={{ fontWeight: 700, color: r.deliveryRate >= 70 ? STATUS_COLORS.delivered : '#dc2626', fontSize: 12 }}>{r.deliveryRate}%</span>
                  </div>
                </td>
                <td style={{ padding: '12px 12px', color: STATUS_COLORS.rto, fontWeight: 600 }}>{r.rto}</td>
                <td style={{ padding: '12px 12px', color: '#dc2626', fontWeight: 600, fontSize: 12 }}>{r.rtoRate}%</td>
                <td style={{ padding: '12px 12px', color: STATUS_COLORS.undelivered }}>{r.undelivered}</td>
                <td style={{ padding: '12px 12px', color: '#374151' }}>{r.avgTat}d</td>
                <td style={{ padding: '12px 12px' }}>
                  <span style={{ background: b.bg, color: b.color, padding: '3px 8px', borderRadius: 6, fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    {b.icon} {b.label}
                  </span>
                </td>
              </tr>
            );
          })}
          {!rows.length && <tr><td colSpan={10} style={{ padding: 32, textAlign: 'center', color: '#94a3b8', fontSize: 13 }}>No leaderboard data</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/* ─── Shipments Table ────────────────────────────────────────────────────── */
function ShipmentsTable({ data, filters, onFilterChange, onExportCsv, onVerifyClick, onSendInterakt, onCreateInvoice, loading }) {
  const { shipments = [], total = 0, pages = 1, page = 1 } = data || {};
  const isUndeliveredView = ['undelivered', 'blUndelivered', 'interaktReplies', 'reply_reattempt', 'reply_dawa'].includes(filters.status);
  const isDeliveredView = ['delivered', 'salesDelivered', 'supportDelivered'].includes(filters.status);
  const showActionColumn = isUndeliveredView || isDeliveredView || ['rto', 'rtoIntersite', 'blRto', 'blRtoIntersite', ''].includes(filters.status || '');
  const statusChip = (status) => {
    const cat = (() => {
      const s = (status || '').toLowerCase();
      if (/^delivered|^del$/.test(s)) return 'delivered';
      if (/out.?for.?delivery|^ofd$/.test(s)) return 'ofd';
      if (/^und|^ndr|^dex|^pcn|undelivered/.test(s)) return 'undelivered';
      if (/rto.*in.*transit|rra|rto_ofd/.test(s)) return 'rtoIntersite';
      if (/^rto/.test(s)) return 'rto';
      return 'other';
    })();
    const col = STATUS_COLORS[cat] || '#64748b';
    return <span style={{ background: col + '18', color: col, padding: '2px 8px', borderRadius: 6, fontSize: 11, fontWeight: 700 }}>{status || '—'}</span>;
  };

  return (
    <div>
      {/* Quick Switch Filter Pills for WhatsApp Replies */}
      {isUndeliveredView && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14, alignItems: 'center', background: '#f8fafc', padding: '10px 14px', borderRadius: 12, border: '1px dashed #cbd5e1' }}>
          <span style={{ fontSize: 12, fontWeight: 800, color: '#475569', marginRight: 6, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Zap size={14} style={{ color: '#eab308' }} /> WhatsApp Quick Filters:
          </span>
          <button onClick={() => onFilterChange('status', filters.status === 'interaktReplies' ? '' : 'interaktReplies')} style={{ padding: '6px 14px', borderRadius: 20, border: '1px solid #16a34a', background: filters.status === 'interaktReplies' ? '#16a34a' : '#f0fdf4', color: filters.status === 'interaktReplies' ? '#fff' : '#15803d', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5, transition: 'all 0.15s' }}>
            <MessageSquare size={13} /> All WhatsApp Replies
          </button>
          <button onClick={() => onFilterChange('status', filters.status === 'reply_reattempt' ? '' : 'reply_reattempt')} style={{ padding: '6px 14px', borderRadius: 20, border: '1px solid #2563eb', background: filters.status === 'reply_reattempt' ? '#2563eb' : '#eff6ff', color: filters.status === 'reply_reattempt' ? '#fff' : '#1d4ed8', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5, transition: 'all 0.15s' }}>
            <RotateCcw size={13} /> Reattempt kar dijiye
          </button>
          <button onClick={() => onFilterChange('status', filters.status === 'reply_dawa' ? '' : 'reply_dawa')} style={{ padding: '6px 14px', borderRadius: 20, border: '1px solid #059669', background: filters.status === 'reply_dawa' ? '#059669' : '#ecfdf5', color: filters.status === 'reply_dawa' ? '#fff' : '#047857', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5, transition: 'all 0.15s' }}>
            <Pill size={13} /> Mujhe apni dawa chahiye
          </button>
        </div>
      )}

      {/* Filters row */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16, alignItems: 'center' }}>
        <select value={filters.status || ''} onChange={e => onFilterChange('status', e.target.value)}
          style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 13, color: '#374151', background: '#fff' }}>
          <option value="">All Statuses</option>
          <option value="interaktReplies">All WhatsApp Replies</option>
          <option value="reply_reattempt">Reattempt kar dijiye (Replies)</option>
          <option value="reply_dawa">Mujhe apni dawa chahiye (Replies)</option>
          <option value="verified">Verified</option>
          <option value="totalSales">Sales Orders</option>
          <option value="totalSupport">Support Orders</option>
          <option value="inTransit">In Transit</option>
          <option value="delivered">Delivered</option>
          <option value="salesDelivered">Sales Delivered</option>
          <option value="supportDelivered">Support Delivered</option>
          <option value="ofd">OFD</option>
          <option value="undelivered">Undelivered</option>
          <option value="rto">RTO</option>
          <option value="rtoIntersite">RTO Intersite</option>
          <option value="blOfd">Old OFD (Backlog)</option>
          <option value="blUndelivered">Old Undelivered (Backlog)</option>
          <option value="blRto">Old RTO (Backlog)</option>
          <option value="blRtoIntersite">Old RTO Intersite (Backlog)</option>
        </select>
        <select value={filters.platform || ''} onChange={e => onFilterChange('platform', e.target.value)}
          style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 13, color: '#374151', background: '#fff' }}>
          <option value="">Both Platforms</option>
          <option value="shiprocket">Shiprocket</option>
          <option value="shipmaxx">ShipMaxx</option>
        </select>
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <input value={filters.awb || ''} onChange={e => onFilterChange('awb', e.target.value)}
            placeholder="Search AWB..." style={{ padding: '7px 28px 7px 12px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 13, minWidth: 180 }} />
          {filters.awb && (
            <button onClick={() => onFilterChange('awb', '')} style={{ position: 'absolute', right: 6, background: 'transparent', border: 'none', cursor: 'pointer', color: '#94a3b8', padding: 2, display: 'flex' }} title="Clear AWB">
              <svg width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          )}
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {isUndeliveredView && (
            <button onClick={() => onSendInterakt && onSendInterakt(null)} style={{
              padding: '7px 16px', borderRadius: 8, border: '1px solid #16a34a', background: 'linear-gradient(135deg, #15803d 0%, #16a34a 100%)',
              color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6,
              boxShadow: '0 2px 6px rgba(22, 163, 74, 0.2)'
            }}>
              <MessageSquare size={14} /> Send Interakt ({filters.status?.toLowerCase().includes('undelivered') ? 'Undelivered Data-Wise' : 'Filtered Data-Wise'})
            </button>
          )}
          <button onClick={onExportCsv} style={{
            padding: '7px 16px', borderRadius: 8, border: '1px solid #16a34a', background: '#fff',
            color: '#16a34a', fontSize: 13, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6,
          }}>
            <svg width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1={12} y1={15} x2={12} y2={3} /></svg>
            Export CSV
          </button>
        </div>
      </div>
      <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 8 }}>{total.toLocaleString()} shipments found</div>
      {loading ? <Skeleton h={400} /> : (
      <>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ borderBottom: '2px solid #f1f5f9' }}>
              {[(['verified', 'verifiedSales', 'verifiedSupport'].includes(filters.status) ? 'Phone Number' : 'AWB'), 'Customer', 'City/State', (['verified', 'verifiedSales', 'verifiedSupport'].includes(filters.status) ? 'Staff / Verifier' : 'Courier'), 'Status', 'Platform', 'Order Date', 'Status Date', 'Attempts', '₹ Amount'].map(h => (
                <th key={h} style={{ padding: '8px 10px', textAlign: 'left', fontWeight: 700, color: '#64748b', fontSize: 11, whiteSpace: 'nowrap' }}>{h}</th>
              ))}
              {showActionColumn && <th style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 700, color: '#64748b', fontSize: 11, whiteSpace: 'nowrap' }}>Action</th>}
            </tr>
          </thead>
          <tbody>
            {shipments.map((s, i) => {
              const isNoNeed = s.rto_verification_action === 'no_need';
              const isVerif = s.rto_verification_action === 'send_to_verification';
              const isCancelled = isNoNeed || isVerif;
              const textStyle = { 
                textDecoration: isCancelled ? 'line-through' : 'none', 
                textDecorationColor: isVerif ? '#16a34a' : (isNoNeed ? '#dc2626' : 'inherit'),
                textDecorationThickness: isCancelled ? '2px' : 'auto',
                opacity: isCancelled ? 0.7 : 1 
              };
              
              return (
              <tr key={i} style={{ borderBottom: '1px solid #f8fafc', transition: 'background .15s' }}
                onMouseEnter={e => e.currentTarget.style.background = '#f8fafc'}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                <td style={{ padding: '10px 10px', fontFamily: 'monospace', fontSize: 11, color: '#0f172a', fontWeight: 600, whiteSpace: 'nowrap', ...textStyle }}>
                  {s.platform === 'verification' ? (s.billing_phone || '—') : (s.awb_code || '—')}
                </td>
                <td style={{ padding: '10px 10px', color: '#374151', maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', ...textStyle }}>
                  <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.billing_customer_name || '—'}</div>
                </td>
                <td style={{ padding: '10px 10px', color: '#64748b', whiteSpace: 'nowrap', fontSize: 12, ...textStyle }}>{[s.billing_city, s.billing_state].filter(Boolean).join(', ') || '—'}</td>
                <td style={{ padding: '10px 10px', color: '#64748b', whiteSpace: 'nowrap', fontSize: 12, ...textStyle }}>{s.courier_name || '—'}</td>
                <td style={{ padding: '10px 10px', ...textStyle }}>{statusChip(s.status)}</td>
                <td style={{ padding: '10px 10px', ...textStyle }}>
                  <span style={{ background: s.platform === 'verification' ? '#e0f2fe' : (s.platform === 'shiprocket' ? '#eff6ff' : '#f0fdf4'), color: s.platform === 'verification' ? '#0369a1' : (s.platform === 'shiprocket' ? '#2563eb' : '#16a34a'), padding: '2px 7px', borderRadius: 6, fontSize: 11, fontWeight: 600 }}>
                    {s.platform === 'verification' ? 'VER' : (s.platform === 'shiprocket' ? 'SR' : 'SM')}
                  </span>
                </td>
                <td style={{ padding: '10px 10px', color: '#94a3b8', fontSize: 12, whiteSpace: 'nowrap', ...textStyle }}>
                  {s.createdAt ? new Date(s.createdAt).toLocaleDateString('en-IN') : '—'}
                </td>
                <td style={{ padding: '10px 10px', color: '#0f172a', whiteSpace: 'nowrap', fontSize: 12, fontWeight: 600, ...textStyle }}>
                  {(s.delivered_at || s.status_updated_at) ? new Date(s.delivered_at || s.status_updated_at).toLocaleDateString('en-IN') : '—'}
                </td>
                <td style={{ padding: '10px 10px', textAlign: 'center', fontWeight: 700, color: s.delivery_attempt >= 3 ? '#dc2626' : '#374151', ...textStyle }}>{s.delivery_attempt || 1}</td>
                <td style={{ padding: '10px 10px', color: '#374151', fontWeight: 600, whiteSpace: 'nowrap', ...textStyle }}>₹{(s.sub_total || 0).toLocaleString('en-IN')}</td>
                {showActionColumn && (
                  <td style={{ padding: '10px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {onSendInterakt && isUndeliveredView && (
                      <button
                        onClick={() => onSendInterakt(s)}
                        title="Send Interakt WhatsApp Template Message Data-Wise"
                        style={{
                          padding: '4px 8px', borderRadius: 6, border: '1px solid #bbf7d0', background: '#f0fdf4',
                          color: '#16a34a', fontSize: 11, fontWeight: 700, cursor: 'pointer', marginRight: 6, display: 'inline-flex', alignItems: 'center', gap: 4
                        }}
                      >
                        <MessageSquare size={12} /> WhatsApp
                      </button>
                    )}
                    {(s.status.toLowerCase().includes('rto')) && (
                      s.rto_verification_action === 'wants_again' ? (
                        <span style={{ fontSize: 11, fontWeight: 600, color: '#16a34a', background: '#dcfce7', padding: '2px 6px', borderRadius: 4, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          <CheckCircle2 size={12} /> Verified
                        </span>
                      ) : (
                        <button 
                          onClick={() => onVerifyClick(s)}
                          style={{
                            padding: '4px 10px', borderRadius: 6, border: '1px solid #e2e8f0', background: '#fff',
                            color: '#3b82f6', fontSize: 11, fontWeight: 600, cursor: 'pointer'
                          }}
                        >
                          RTO Verification
                        </button>
                      )
                    )}
                    {/^delivered$|^del$/i.test(s.status) && (
                      <button
                        onClick={() => onCreateInvoice && onCreateInvoice(s, i + 1)}
                        style={{
                          padding: '4px 10px', borderRadius: 6, border: '1px solid #86efac',
                          background: 'linear-gradient(135deg, #f0fdf4, #dcfce7)', color: '#15803d',
                          fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex',
                          alignItems: 'center', gap: 4, transition: 'all .15s',
                        }}
                      >
                        <FileText size={12} /> Invoice
                      </button>
                    )}
                  </td>
                )}
              </tr>
            )})}
            {!shipments.length && <tr><td colSpan={9} style={{ padding: 32, textAlign: 'center', color: '#94a3b8', fontSize: 13 }}>No shipments found</td></tr>}
          </tbody>
        </table>
      </div>
      {/* Pagination */}
      {pages > 1 && (
        <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'center', alignItems: 'center' }}>
          <button onClick={() => onFilterChange('page', Math.max(1, page - 1))} disabled={page <= 1}
            style={{ padding: '6px 14px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#fff', cursor: page > 1 ? 'pointer' : 'not-allowed', opacity: page <= 1 ? 0.4 : 1 }}>‹</button>
          <span style={{ fontSize: 13, color: '#64748b' }}>Page {page} of {pages}</span>
          <button onClick={() => onFilterChange('page', Math.min(pages, page + 1))} disabled={page >= pages}
            style={{ padding: '6px 14px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#fff', cursor: page < pages ? 'pointer' : 'not-allowed', opacity: page >= pages ? 0.4 : 1 }}>›</button>
        </div>
      )}
      </>
      )}
    </div>
  );
}

/* ─── Alert Banner ───────────────────────────────────────────────────────── */
function AlertBanner({ alerts = [] }) {
  const [dismissed, setDismissed] = useState([]);
  const visible = alerts.filter((_, i) => !dismissed.includes(i));
  if (!visible.length) return null;
  const sevColors = {
    critical: { bg: '#fee2e2', border: '#fca5a5', text: '#991b1b', icon: <AlertTriangle size={16} color="#991b1b" /> },
    high: { bg: '#fef3c7', border: '#fcd34d', text: '#92400e', icon: <AlertTriangle size={16} color="#92400e" /> },
    medium: { bg: '#dbeafe', border: '#93c5fd', text: '#1e3a8a', icon: <Info size={16} color="#1e3a8a" /> }
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 20 }}>
      {visible.map((a, i) => {
        const sev = sevColors[a.severity] || sevColors.medium;
        return (
          <div key={i} style={{ background: sev.bg, border: `1px solid ${sev.border}`, borderRadius: 10, padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
            <span>{sev.icon}</span>
            <span style={{ flex: 1, fontSize: 13, color: sev.text, fontWeight: 500 }}>{a.message}</span>
            <button onClick={() => setDismissed(d => [...d, alerts.indexOf(a)])} style={{ background: 'none', border: 'none', color: sev.text, cursor: 'pointer', fontSize: 16, lineHeight: 1, padding: 0, opacity: 0.6 }}>×</button>
          </div>
        );
      })}
    </div>
  );
}

/* ─── Global Filters Bar ─────────────────────────────────────────────────── */
const PRESETS = [
  { label: 'Today', value: 'today' },
  { label: 'Yesterday', value: 'yesterday' },
  { label: 'Last 7 Days', value: 'last7' },
  { label: 'This Month', value: 'month' },
  { label: 'Last Month', value: 'last_month' },
  { label: 'All Time', value: 'all' },
  { label: 'Custom', value: 'custom' },
];

function FilterBar({ filters, onChange, lastUpdated, onRefresh, autoRefresh, onToggleAutoRefresh }) {
  // Local state for text inputs — prevents API call on every keystroke.
  // Commits to parent filter only on blur or Enter.
  const [stateInput, setStateInput] = useState(filters.state || '');
  const [courierInput, setCourierInput] = useState(filters.courier || '');
  const [awbInput, setAwbInput] = useState(filters.awb || '');

  // Sync if parent clears the filter (e.g. preset change resets state)
  useEffect(() => { setStateInput(filters.state || ''); }, [filters.state]);
  useEffect(() => { setCourierInput(filters.courier || ''); }, [filters.courier]);
  useEffect(() => { setAwbInput(filters.awb || ''); }, [filters.awb]);

  return (
    <div style={{
      background: '#fff', border: '1px solid rgba(0,0,0,0.06)', borderRadius: 14,
      padding: '12px 16px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center',
      boxShadow: '0 2px 8px rgba(0,0,0,0.04)', marginBottom: 20,
    }}>
      {/* Preset buttons */}
      <div style={{ display: 'flex', gap: 4, background: '#f8fafc', borderRadius: 10, padding: 3 }}>
        {PRESETS.map(p => (
          <button key={p.value} onClick={() => onChange('preset', p.value)}
            style={{
              padding: '5px 12px', borderRadius: 8, border: 'none', fontSize: 12, fontWeight: 600, cursor: 'pointer',
              background: filters.preset === p.value ? '#16a34a' : 'transparent',
              color: filters.preset === p.value ? '#fff' : '#64748b',
              transition: 'all .15s',
            }}>{p.label}</button>
        ))}
      </div>
      {/* Custom date range */}
      {filters.preset === 'custom' && (
        <>
          <input type="date" value={filters.from || ''} onChange={e => onChange('from', e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12 }} />
          <span style={{ color: '#94a3b8', fontSize: 12 }}>to</span>
          <input type="date" value={filters.to || ''} onChange={e => onChange('to', e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12 }} />
        </>
      )}
      {/* Hub/State — commits on blur or Enter to avoid per-keystroke API calls */}
      <input
        value={stateInput}
        onChange={e => setStateInput(e.target.value)}
        onBlur={() => onChange('state', stateInput)}
        onKeyDown={e => e.key === 'Enter' && onChange('state', stateInput)}
        placeholder="State..." style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, width: 100 }} />
      {/* Courier — commits on blur or Enter */}
      <input
        value={courierInput}
        onChange={e => setCourierInput(e.target.value)}
        onBlur={() => onChange('courier', courierInput)}
        onKeyDown={e => e.key === 'Enter' && onChange('courier', courierInput)}
        placeholder="Courier..." style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, width: 110 }} />
      {/* AWB — commits on blur or Enter */}
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <input
          value={awbInput}
          onChange={e => setAwbInput(e.target.value)}
          onBlur={() => onChange('awb', awbInput)}
          onKeyDown={e => e.key === 'Enter' && onChange('awb', awbInput)}
          placeholder="AWB / Track #" style={{ padding: '6px 24px 6px 12px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, width: 130 }} />
        {awbInput && (
          <button onClick={() => { setAwbInput(''); onChange('awb', ''); }} style={{ position: 'absolute', right: 4, background: 'transparent', border: 'none', cursor: 'pointer', color: '#94a3b8', padding: 2, display: 'flex' }} title="Clear AWB">
            <svg width={12} height={12} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        )}
      </div>

      <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10 }}>
        {lastUpdated && <span style={{ fontSize: 11, color: '#94a3b8' }}>Updated {lastUpdated}</span>}
        <button onClick={onRefresh} title="Refresh" style={{ background: '#f1f5f9', border: 'none', borderRadius: 8, padding: '6px 10px', cursor: 'pointer', color: '#64748b', display: 'flex', alignItems: 'center' }}>
          <svg width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>
        </button>
        <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#64748b', cursor: 'pointer', userSelect: 'none' }}>
          <div onClick={onToggleAutoRefresh} style={{
            width: 32, height: 18, borderRadius: 9, background: autoRefresh ? '#16a34a' : '#cbd5e1',
            position: 'relative', transition: 'background .2s', cursor: 'pointer', flexShrink: 0,
          }}>
            <div style={{ position: 'absolute', top: 2, left: autoRefresh ? 16 : 2, width: 14, height: 14, borderRadius: '50%', background: '#fff', transition: 'left .2s', boxShadow: '0 1px 3px rgba(0,0,0,.2)' }} />
          </div>
          Auto-refresh
        </label>
        <button onClick={() => window.print()} title="Print" style={{ background: '#f1f5f9', border: 'none', borderRadius: 8, padding: '6px 10px', cursor: 'pointer', color: '#64748b', display: 'flex', alignItems: 'center' }}>
          <svg width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
        </button>
      </div>
    </div>
  );
}

/* ─── Section Card ───────────────────────────────────────────────────────── */
function SectionCard({ title, subtitle, children, action }) {
  return (
    <div style={{ background: '#fff', borderRadius: 16, padding: '22px 24px', border: '1px solid rgba(0,0,0,0.06)', boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 18 }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 700, color: '#0f172a', fontFamily: "'Outfit', sans-serif" }}>{title}</div>
          {subtitle && <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>{subtitle}</div>}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

/* ─── Loading skeleton ───────────────────────────────────────────────────── */
function Skeleton({ h = 80, w = '100%' }) {
  return <div style={{ height: h, width: w, borderRadius: 12, background: 'linear-gradient(90deg,#f1f5f9 25%,#e2e8f0 50%,#f1f5f9 75%)', backgroundSize: '200% 100%', animation: 'shimmer 1.4s infinite' }} />;
}

/* ─── KPI Icons ──────────────────────────────────────────────────────────── */
const kpiIcons = {
  totalShipments: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path d="M21 10V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16v-2"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>,
  totalSales: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>,
  totalSupport: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>,
  verified: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>,
  ofd: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><rect x="1" y="3" width="15" height="13" rx="1"/><path d="M16 8h4l3 5v3h-7V8z"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>,
  delivered: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>,
  salesDelivered: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/><circle cx="12" cy="12" r="10" strokeOpacity={0.4}/></svg>,
  supportDelivered: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/><rect x="2" y="2" width="20" height="20" rx="4" strokeOpacity={0.4}/></svg>,
  undelivered: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>,
  rto: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>,
  rtoIntersite: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>,
  revenue: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>,
  deliveredRate: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>,
  rtoRate: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="16 12 12 8 8 12"/><line x1="12" y1="16" x2="12" y2="8"/></svg>,
  ndrRate: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/></svg>,
  fadr: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>,
  avgTat: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>,
  pickupPending: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path d="M5 8h14M5 8a2 2 0 1 1 0-4h14a2 2 0 1 1 0 4M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8m-9 4h4"/></svg>,
  inTransit: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>,
  blOfd: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><rect x="1" y="3" width="15" height="13" rx="1"/><path d="M16 8h4l3 5v3h-7V8z"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/><circle cx="12" cy="12" r="3" fill="currentColor" fillOpacity={0.2}/></svg>,
  blUndelivered: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/><circle cx="18" cy="18" r="4"/><polyline points="18 16 18 18 19 19"/></svg>,
  blRto: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/><circle cx="18" cy="18" r="4"/><polyline points="18 16 18 18 19 19"/></svg>,
  blRtoIntersite: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/><circle cx="19" cy="19" r="3" stroke="currentColor"/></svg>,
  interaktReplies: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>,
  replyReattempt: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>,
  replyDawa: <svg width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M8 12h8"/><path d="M12 8v8"/></svg>,
};


/* ─── TABS ────────────────────────────────────────────────────────────────── */
const TABS = [
  { id: 'overview', label: 'Overview', icon: <BarChart3 size={15} /> },
  { id: 'rto', label: 'RTO Reasons', icon: <RotateCcw size={15} /> },
  { id: 'aging', label: 'Aging', icon: <Clock size={15} /> },
  { id: 'leaderboard', label: 'Leaderboard', icon: <Trophy size={15} /> },
  { id: 'shipments', label: 'Shipments', icon: <Package size={15} /> },
  { id: 'interakt_replies', label: 'WhatsApp Replies', icon: <MessageSquare size={15} /> },
];

/* ─── Main Component ─────────────────────────────────────────────────────── */
export default function OpsDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('overview');
  const [filters, setFilters] = useState({ preset: 'today' });
  const [shipmentFilters, setShipmentFilters] = useState({ page: 1, limit: 50 });
  const [kpis, setKpis] = useState(() => getCachedOpsItem('/kpis', { preset: 'today' }));
  const [trend, setTrend] = useState(() => getCachedOpsItem('/trend', { preset: 'today' }) || []);
  const [funnel, setFunnel] = useState(() => getCachedOpsItem('/funnel', { preset: 'today' }));
  const [rtoReasons, setRtoReasons] = useState([]);
  const [aging, setAging] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [shipments, setShipments] = useState(null);
  const [alerts, setAlerts] = useState(() => getCachedOpsItem('/alerts', { preset: 'today' })?.alerts || []);
  const [loading, setLoading] = useState({});
  const [lastUpdated, setLastUpdated] = useState(null);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [lbSort, setLbSort] = useState({ key: 'deliveryRate', dir: 'desc' });
  const [verificationModalOpen, setVerificationModalOpen] = useState(false);
  const [verificationShipment, setVerificationShipment] = useState(null);
  const [interaktModalOpen, setInteraktModalOpen] = useState(false);
  const [interaktTargetShipment, setInteraktTargetShipment] = useState(null);
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [invoiceShipment, setInvoiceShipment] = useState(null);
  const [invoiceDeliveryIndex, setInvoiceDeliveryIndex] = useState(1);
  const [invoiceDoctorFee, setInvoiceDoctorFee] = useState(0);
  const [invoiceTaxMode, setInvoiceTaxMode] = useState('inter');
  const [bulkInvoiceModalOpen, setBulkInvoiceModalOpen] = useState(false);
  const autoRefreshTimer = useRef(null);
  const tabCacheRef = useRef({});

  const handleOpenInteraktModal = (shipment = null) => {
    setInteraktTargetShipment(shipment);
    setInteraktModalOpen(true);
  };

  const setLoad = (key, val) => setLoading(l => ({ ...l, [key]: val }));

  const handleVerifySuccess = (orderId, action, updatedOrder) => {
    // When sent to verification, permanently remove from RTO list and decrement counts immediately
    if (action === 'send_to_verification') {
      // 1. Remove from aging RTO intersite stuck list
      if (aging) {
        setAging(prev => ({
          ...prev,
          rto_intersite_stuck: (prev?.rto_intersite_stuck || []).filter(s =>
            String(s.order_id) !== String(orderId) &&
            String(s._id) !== String(orderId) &&
            String(s.awb_code) !== String(orderId)
          )
        }));
      }

      // 2. Remove from shipments list & decrement total count
      if (shipments?.shipments) {
        setShipments(prev => {
          const prevList = prev?.shipments || [];
          const remaining = prevList.filter(s =>
            String(s.order_id) !== String(orderId) &&
            String(s._id) !== String(orderId) &&
            String(s.awb_code) !== String(orderId)
          );
          const removedCount = prevList.length - remaining.length;
          return {
            ...prev,
            shipments: remaining,
            total: Math.max(0, (prev?.total || 0) - (removedCount || 1))
          };
        });
      }

      // 3. Decrement KPI card count immediately
      if (kpis?.kpis) {
        setKpis(prev => {
          if (!prev?.kpis) return prev;
          const newKpis = { ...prev.kpis };
          const statusKey = shipmentFilters.status;
          if (statusKey && newKpis[statusKey] && typeof newKpis[statusKey].value === 'number') {
            newKpis[statusKey] = {
              ...newKpis[statusKey],
              value: Math.max(0, newKpis[statusKey].value - 1)
            };
          } else {
            ['blRto', 'blRtoIntersite', 'rto', 'rtoIntersite'].forEach(k => {
              if (shipmentFilters.status === k && newKpis[k] && typeof newKpis[k].value === 'number') {
                newKpis[k] = { ...newKpis[k], value: Math.max(0, newKpis[k].value - 1) };
              }
            });
          }
          return { ...prev, kpis: newKpis };
        });
      }

      // 4. Invalidate cache and reload overview in background
      clearOpsDashboardCache();
      tabCacheRef.current = {};
      loadOverview(filters, true);
      return;
    }

    // Standard updates for wants_again or no_need
    if (aging) {
      setAging(prev => ({
        ...prev,
        rto_intersite_stuck: prev.rto_intersite_stuck.map(s => {
          if (s.order_id === orderId || s._id === orderId || s.awb_code === orderId) {
            return {
              ...s,
              ...(action ? { rto_verification_action: action } : {}),
              ...(updatedOrder?.comments ? { comments: updatedOrder.comments } : {})
            };
          }
          return s;
        })
      }));
    }
    // Update shipments locally
    if (shipments?.shipments) {
      setShipments(prev => ({
        ...prev,
        shipments: prev.shipments.map(s => {
          if (s.order_id === orderId || s._id === orderId || s.awb_code === orderId) {
            return {
              ...s,
              ...(action ? { rto_verification_action: action } : {}),
              ...(updatedOrder?.comments ? { comments: updatedOrder.comments } : {})
            };
          }
          return s;
        })
      }));
    }
  };

  const getCacheKey = (tab, f) => `${tab}:${JSON.stringify(f)}`;

  const loadOverview = useCallback(async (f, force = false) => {
    const key = getCacheKey('overview', f);
    const ck = !force && getCachedOpsItem('/kpis', f);
    if (tabCacheRef.current[key] && !force) {
      const { k, t, fn, al } = tabCacheRef.current[key];
      setKpis(k); setTrend(t || []); setFunnel(fn); setAlerts(al?.alerts || []);
    } else if (ck) {
      setKpis(ck);
      const ct = getCachedOpsItem('/trend', f);
      const cfn = getCachedOpsItem('/funnel', f);
      const cal = getCachedOpsItem('/alerts', f);
      if (ct) setTrend(ct);
      if (cfn) setFunnel(cfn);
      if (cal) setAlerts(cal.alerts || []);
    } else {
      setLoad('kpis', true); setLoad('trend', true); setLoad('funnel', true); setLoad('alerts', true);
    }
    try {
      const [k, t, fn, al] = await Promise.all([
        fetchKPIs(f).catch(() => null),
        fetchTrend(f).catch(() => []),
        fetchFunnel(f).catch(() => null),
        fetchAlerts(f).catch(() => ({ alerts: [] })),
      ]);
      setKpis(k); setTrend(t || []); setFunnel(fn); setAlerts(al?.alerts || []);
      tabCacheRef.current[key] = { k, t, fn, al };
      setLastUpdated(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));
    } finally {
      setLoad('kpis', false); setLoad('trend', false); setLoad('funnel', false); setLoad('alerts', false);
    }
  }, []);

  const loadRto = useCallback(async (f, force = false) => {
    const key = getCacheKey('rto', f);
    if (tabCacheRef.current[key] && !force) {
      setRtoReasons(tabCacheRef.current[key]);
    } else {
      setLoad('rto', true);
    }
    try {
      const d = await fetchRtoReasons(f).catch(() => []);
      setRtoReasons(d || []);
      tabCacheRef.current[key] = d || [];
    } finally { setLoad('rto', false); }
  }, []);

  const loadAging = useCallback(async (f, force = false) => {
    const key = getCacheKey('aging', f);
    if (tabCacheRef.current[key] && !force) {
      setAging(tabCacheRef.current[key]);
    } else {
      setLoad('aging', true);
    }
    try {
      const d = await fetchAging(f).catch(() => null);
      setAging(d);
      tabCacheRef.current[key] = d;
    } finally { setLoad('aging', false); }
  }, []);

  const loadLeaderboard = useCallback(async (f, force = false) => {
    const key = getCacheKey('lb', f);
    if (tabCacheRef.current[key] && !force) {
      setLeaderboard(tabCacheRef.current[key]);
    } else {
      setLoad('lb', true);
    }
    try {
      const d = await fetchLeaderboard(f).catch(() => []);
      setLeaderboard(d || []);
      tabCacheRef.current[key] = d || [];
    } finally { setLoad('lb', false); }
  }, []);

  const loadShipments = useCallback(async (f, force = false) => {
    const key = getCacheKey('ships', f);
    if (tabCacheRef.current[key] && !force) {
      setShipments(tabCacheRef.current[key]);
    } else {
      setLoad('ships', true);
    }
    try {
      const d = await fetchShipments(f).catch(() => null);
      setShipments(d);
      tabCacheRef.current[key] = d;
    } finally { setLoad('ships', false); }
  }, []);

  // Load on tab/filter change
  useEffect(() => {
    if (activeTab === 'overview') loadOverview(filters);
    else if (activeTab === 'rto') loadRto(filters);
    else if (activeTab === 'aging') loadAging(filters);
    else if (activeTab === 'leaderboard') loadLeaderboard(filters);
    else if (activeTab === 'shipments') loadShipments({ ...filters, ...shipmentFilters });
  }, [activeTab, filters]);

  useEffect(() => {
    if (activeTab === 'shipments') loadShipments({ ...filters, ...shipmentFilters });
  }, [shipmentFilters]);

  // Auto-refresh
  useEffect(() => {
    if (autoRefresh) {
      autoRefreshTimer.current = setInterval(() => {
        tabCacheRef.current = {};
        if (activeTab === 'overview') loadOverview(filters, true);
        else if (activeTab === 'shipments') loadShipments({ ...filters, ...shipmentFilters }, true);
      }, 15000);
    }
    return () => clearInterval(autoRefreshTimer.current);
  }, [autoRefresh, activeTab, filters, shipmentFilters]);

  const handleFilterChange = useCallback((key, val) => {
    setFilters(f => ({ ...f, [key]: val }));
  }, []);

  const handleShipmentFilterChange = useCallback((key, val) => {
    setShipmentFilters(f => ({ ...f, [key]: val, ...(key !== 'page' ? { page: 1 } : {}) }));
  }, []);

  const handleRefresh = () => {
    tabCacheRef.current = {};
    if (activeTab === 'overview') loadOverview(filters, true);
    else if (activeTab === 'rto') loadRto(filters, true);
    else if (activeTab === 'aging') loadAging(filters, true);
    else if (activeTab === 'leaderboard') loadLeaderboard(filters, true);
    else if (activeTab === 'shipments') loadShipments({ ...filters, ...shipmentFilters }, true);
  };

  // Leaderboard sort
  const sortedLeaderboard = [...leaderboard].sort((a, b) => {
    const va = a[lbSort.key]; const vb = b[lbSort.key];
    return lbSort.dir === 'asc' ? va - vb : vb - va;
  });
  const handleLbSort = (key) => setLbSort(s => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }));

  // CSV Export
  const handleExportCsv = () => {
    const rows = shipments?.shipments || [];
    if (!rows.length) return;
    const headers = ['AWB', 'Customer', 'City', 'State', 'Courier', 'Status', 'Platform', 'Order Date', 'Attempts', 'Amount'];
    const csv = [
      headers.join(','),
      ...rows.map(r => [
        r.awb_code, r.billing_customer_name, r.billing_city, r.billing_state,
        r.courier_name, r.status, r.platform,
        r.createdAt ? new Date(r.createdAt).toLocaleDateString('en-IN') : '',
        r.delivery_attempt, r.sub_total,
      ].map(v => `"${String(v || '').replace(/"/g, '""')}"`).join(','))
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url;
    a.download = `shipments_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click(); URL.revokeObjectURL(url);
  };

  // KPI cards config — role-based visibility
  const isAdminOrManager = ['admin', 'manager'].includes(user?.role?.toLowerCase());
  const kpiCards = kpis ? [
    { key: 'verified',     label: 'Verified (Total)',   color: STATUS_COLORS.verified,      formatter: fmtNum, subtext: 'Total verified orders sent from Verification to Ready to Ship' },
    { key: 'totalShipments', label: 'Total Shipments',  color: STATUS_COLORS.totalShipments,formatter: fmtNum, subtext: 'Orders created this period — all other cards are subsets of this number' },
    ...(isAdminOrManager ? [
      { key: 'verifiedSales',   label: 'Verified Sales',   color: '#0284c7', formatter: fmtNum, subtext: 'Sales team verified & sent to Ready to Ship' },
      { key: 'verifiedSupport', label: 'Verified Support', color: '#06b6d4', formatter: fmtNum, subtext: 'Support team verified & sent to Ready to Ship' },
      { key: 'totalSales',    label: 'Sales Orders',    color: '#7c3aed',                   formatter: fmtNum, subtext: 'Orders created by Sales team' },
      { key: 'totalSupport',  label: 'Support Orders',  color: '#0891b2',                   formatter: fmtNum, subtext: 'Orders created by Support team' },
    ] : []),
    { key: 'pickupPending', label: 'Pickup Pending', color: STATUS_COLORS.pickupPending, formatter: fmtNum, subtext: 'Orders created or manifested awaiting courier pickup' },
    { key: 'inTransit',    label: 'In Transit',         color: STATUS_COLORS.inTransit,     formatter: fmtNum, subtext: 'Shipments in transit within courier logistics network' },
    { key: 'ofd',          label: 'Out for Delivery',   color: STATUS_COLORS.ofd,           formatter: fmtNum },
    { key: 'delivered',    label: 'Delivered',          color: STATUS_COLORS.delivered,     formatter: fmtNum, subtext: 'Total successful deliveries completed during this period' },
    ...(isAdminOrManager ? [
      { key: 'salesDelivered',   label: 'Sales Delivered',   color: '#059669', formatter: fmtNum, subtext: 'Sales team delivered orders' },
      { key: 'supportDelivered', label: 'Support Delivered', color: '#0d9488', formatter: fmtNum, subtext: 'Support team delivered orders' },
    ] : []),
    { key: 'undelivered',  label: 'Undelivered',        color: STATUS_COLORS.undelivered,   formatter: fmtNum },
    { key: 'rto',          label: 'RTO',                color: STATUS_COLORS.rto,           formatter: fmtNum },
    { key: 'rtoIntersite', label: 'RTO Intersite',      color: STATUS_COLORS.rtoIntersite,  formatter: fmtNum },
    { key: 'blOfd',        label: 'Old OFD',            color: STATUS_COLORS.blOfd,         formatter: fmtNum, subtext: 'Backlog orders from prior periods currently out for delivery' },
    { key: 'blUndelivered',label: 'Old Undelivered',    color: STATUS_COLORS.blUndelivered, formatter: fmtNum, subtext: 'Backlog orders from prior periods currently undelivered / NDR' },
    { key: 'blRto',        label: 'Old RTO',            color: STATUS_COLORS.blRto,         formatter: fmtNum, subtext: 'Backlog orders from prior periods marked RTO' },
    { key: 'blRtoIntersite',label: 'Old RTO Intersite', color: STATUS_COLORS.blRtoIntersite,formatter: fmtNum, subtext: 'Backlog orders from prior periods returning in transit' },
    { key: 'deliveredRate',label: 'Delivery Rate',      color: '#16a34a',                   formatter: fmtPct, subtext: 'Delivered ÷ Total Shipments in this period' },
    { key: 'rtoRate',      label: 'RTO Rate',           color: '#dc2626',                   formatter: fmtPct },
    { key: 'ndrRate',      label: 'NDR Rate',           color: '#f59e0b',                   formatter: fmtPct },
    { key: 'fadr',         label: '1st Attempt Delivery', color: '#10b981',                formatter: fmtPct, subtext: 'Percentage of delivered orders succeeding on 1st attempt' },
    { key: 'avgTat',       label: 'Avg TAT',            color: '#6366f1',                   formatter: fmtDays, subtext: 'Average turnaround time to delivery' },
  ] : [];

  // Spark data from trend
  const sparkFor = (key) => trend.slice(-14).map(d => d[key] || 0);

  return (
    <div style={{ minHeight: '100vh', background: '#f0f4f0', fontFamily: "'Inter', sans-serif" }}>
      {/* Print styles injected */}
      <style>{`
        @keyframes shimmer { 0%{background-position:200% 0} 100%{background-position:-200% 0} }
        @media print {
          .no-print { display: none !important; }
          body { background: white !important; }
          .print-break { page-break-after: always; }
        }
      `}</style>

      <div style={{ maxWidth: 1400, margin: '0 auto', padding: '24px 20px' }}>
        {/* Header */}
        <div className="no-print" style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 24, flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <h1 style={{ margin: 0, fontSize: 26, fontWeight: 800, color: '#0f172a', fontFamily: "'Outfit', sans-serif", letterSpacing: -0.5, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Package size={26} style={{ color: '#16a34a' }} />
                <span>{['admin', 'manager'].includes(user?.role) ? 'Ops Dashboard' : 'My Ops Dashboard'}</span>
              </h1>
              {!['admin', 'manager'].includes(user?.role) && (
                <span style={{
                  background: '#fef3c7', color: '#92400e', border: '1px solid #fcd34d',
                  borderRadius: 8, fontSize: 11, fontWeight: 700, padding: '3px 10px',
                  display: 'flex', alignItems: 'center', gap: 4,
                }}>
                  <User size={12} /> My Data Only
                </span>
              )}
            </div>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
              {['admin', 'manager'].includes(user?.role)
                ? 'All shipments — company-wide view'
                : `Showing only your verified shipments — ${user?.name || user?.role}`}
            </p>
          </div>
          
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            {kpis && !loading.kpis && (
              <>
                <div style={{ background: 'linear-gradient(135deg, #f0fdf4, #dcfce7)', border: '1px solid #86efac', padding: '8px 16px', borderRadius: 12, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', boxShadow: '0 2px 4px rgba(22,163,74,0.1)' }}>
                  <span style={{ fontSize: 10, fontWeight: 800, color: '#16a34a', textTransform: 'uppercase', letterSpacing: 0.5 }}>Delivered Rate</span>
                  <span style={{ fontSize: 22, fontWeight: 900, color: '#15803d', lineHeight: 1.1 }}>
                    {kpis.kpis?.deliveredRate?.value || 0}%
                  </span>
                </div>
                <div style={{ background: 'linear-gradient(135deg, #fef2f2, #fee2e2)', border: '1px solid #fca5a5', padding: '8px 16px', borderRadius: 12, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', boxShadow: '0 2px 4px rgba(220,38,38,0.1)' }}>
                  <span style={{ fontSize: 10, fontWeight: 800, color: '#dc2626', textTransform: 'uppercase', letterSpacing: 0.5 }}>RTO Rate</span>
                  <span style={{ fontSize: 22, fontWeight: 900, color: '#b91c1c', lineHeight: 1.1 }}>
                    {kpis.kpis?.rtoRate?.value || 0}%
                  </span>
                </div>
              </>
            )}
            {/* Bulk Invoice Download Button */}
            <button
              onClick={() => setBulkInvoiceModalOpen(true)}
              title="Download all invoices for a month as PDF"
              style={{
                padding: '8px 16px', borderRadius: 12, border: '1.5px solid #16a34a',
                background: 'linear-gradient(135deg, #15803d 0%, #16a34a 100%)',
                color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer',
                display: 'flex', alignItems: 'center', gap: 7,
                boxShadow: '0 4px 12px rgba(22,163,74,0.3)',
                transition: 'all 0.2s',
              }}
              onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 6px 20px rgba(22,163,74,0.4)'; }}
              onMouseLeave={e => { e.currentTarget.style.transform = 'none'; e.currentTarget.style.boxShadow = '0 4px 12px rgba(22,163,74,0.3)'; }}
            >
              <FileText size={15} /> Bulk Invoices
            </button>
          </div>
        </div>

        {/* Alert banners */}
        <AlertBanner alerts={alerts} />

        {/* Filter bar */}
        <div className="no-print">
          <FilterBar filters={filters} onChange={handleFilterChange} lastUpdated={lastUpdated}
            onRefresh={handleRefresh} autoRefresh={autoRefresh} onToggleAutoRefresh={() => setAutoRefresh(v => !v)} />
        </div>

        {/* Tabs */}
        <div className="no-print" style={{ display: 'flex', gap: 4, marginBottom: 20, background: '#fff', borderRadius: 12, padding: 4, border: '1px solid rgba(0,0,0,0.06)', width: 'fit-content', flexWrap: 'wrap' }}>
          {TABS.map(t => {
            const isReplyStatus = ['interaktReplies', 'reply_reattempt', 'reply_dawa'].includes(shipmentFilters.status);
            const isSelected = (activeTab === t.id && t.id !== 'shipments') || 
                               (t.id === 'interakt_replies' && activeTab === 'shipments' && isReplyStatus) ||
                               (t.id === 'shipments' && activeTab === 'shipments' && !isReplyStatus);
            return (
              <button key={t.id} onClick={() => {
                if (t.id === 'interakt_replies') {
                  setActiveTab('shipments');
                  setShipmentFilters(f => ({ ...f, status: 'interaktReplies', page: 1 }));
                } else {
                  setActiveTab(t.id);
                  if (t.id === 'shipments' && isReplyStatus) {
                    setShipmentFilters(f => ({ ...f, status: '' }));
                  }
                }
              }} style={{
                padding: '8px 18px', borderRadius: 9, border: 'none', fontSize: 13, fontWeight: 600, cursor: 'pointer',
                background: isSelected ? '#16a34a' : 'transparent',
                color: isSelected ? '#fff' : '#64748b',
                transition: 'all .15s', display: 'flex', alignItems: 'center', gap: 6,
              }}>
                <span>{t.icon}</span> {t.label}
              </button>
            );
          })}
        </div>

        {/* ── Overview Tab ── */}
        {activeTab === 'overview' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            {/* KPI Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
              {loading.kpis && !kpis
                ? Array.from({ length: kpiCards.length || (isAdminOrManager ? 22 : 18) }).map((_, i) => <Skeleton key={i} h={130} />)
                : kpiCards.map(card => (
                  <KpiCard key={card.key} label={card.label} color={card.color} formatter={card.formatter}
                    value={kpis?.kpis?.[card.key]?.value}
                    change={kpis?.kpis?.[card.key]?.change}
                    sparkData={sparkFor(card.key)}
                    icon={kpiIcons[card.key]}
                    subtext={card.subtext}
                    onClick={['ndrRate', 'fadr', 'avgTat', 'deliveredRate', 'rtoRate', 'revenue'].includes(card.key) ? undefined : () => {
                      setActiveTab('shipments');
                      handleShipmentFilterChange('status', card.key === 'totalShipments' ? '' : card.key);
                    }}
                  />
                ))
              }
            </div>

            {/* Trend + Funnel row */}
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 16 }}>
              <SectionCard title="Shipment Trend" subtitle="Daily breakdown over the selected period">
                {loading.trend && !trend?.length ? <Skeleton h={200} /> : <TrendChart data={trend} />}
              </SectionCard>
              <SectionCard title="Delivery Funnel" subtitle="Verified ➔ OFD ➔ Outcome">
                {loading.funnel && !funnel ? <Skeleton h={200} /> : <FunnelChart data={{ ...funnel, delivered: kpis?.kpis?.delivered?.value ?? funnel?.delivered }} />}
              </SectionCard>
            </div>
          </div>
        )}

        {/* ── RTO Reasons Tab ── */}
        {activeTab === 'rto' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <SectionCard title="RTO Reason Breakdown" subtitle="Why shipments are being returned">
              {loading.rto && !rtoReasons?.length ? <Skeleton h={200} /> : <DonutChart reasons={rtoReasons} />}
            </SectionCard>
            <SectionCard title="Reason Details">
              {loading.rto && !rtoReasons?.length ? <Skeleton h={200} /> : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {rtoReasons.length ? rtoReasons.map((r, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: i < rtoReasons.length - 1 ? '1px solid #f1f5f9' : 'none' }}>
                      <span style={{ width: 10, height: 10, borderRadius: 3, background: RTO_REASON_COLORS[i] || '#94a3b8', flexShrink: 0 }} />
                      <span style={{ flex: 1, fontSize: 13, color: '#374151', fontWeight: 600 }}>{r.reason}</span>
                      <span style={{ fontSize: 18, fontWeight: 800, color: '#0f172a' }}>{r.count}</span>
                    </div>
                  )) : <div style={{ color: '#94a3b8', fontSize: 13, textAlign: 'center', padding: 32 }}>No RTO reason data available</div>}
                </div>
              )}
            </SectionCard>
          </div>
        )}

        {/* ── Aging Tab ── */}
        {activeTab === 'aging' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <SectionCard
              title={<span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Clock size={18} style={{ color: '#2563eb' }} /> OFD &gt; 2 Days</span>}
              subtitle="Shipments stuck out-for-delivery for over 48 hours"
            >
              {loading.aging && !aging ? <Skeleton h={120} /> : <AgingTable rows={aging?.ofd_stuck || []} title="OFD Stuck" color={STATUS_COLORS.ofd} emptyMsg="No OFD-stuck shipments" />}
            </SectionCard>
            <SectionCard
              title={<span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><RotateCcw size={18} style={{ color: '#d97706' }} /> Undelivered — 3+ Attempts</span>}
              subtitle="Shipments that have failed delivery 3 or more times"
              action={
                <button onClick={() => handleOpenInteraktModal(null)} style={{
                  padding: '6px 14px', borderRadius: 8, border: 'none', background: 'linear-gradient(135deg, #15803d 0%, #16a34a 100%)',
                  color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6,
                  boxShadow: '0 2px 6px rgba(22, 163, 74, 0.25)'
                }}>
                  <MessageSquare size={13} /> Interakt Template Send (Undelivered Data-Wise)
                </button>
              }
            >
              {loading.aging && !aging ? <Skeleton h={120} /> : <AgingTable rows={aging?.undelivered_3plus || []} title="3+ Attempts" color={STATUS_COLORS.undelivered} emptyMsg="No high-attempt shipments" showInterakt={true} onSendInterakt={handleOpenInteraktModal} />}
            </SectionCard>
            <SectionCard
              title={<span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Truck size={18} style={{ color: '#7c3aed' }} /> RTO Intersite &gt; 5 Days</span>}
              subtitle="Return-in-transit shipments stuck for over 5 days"
            >
              {loading.aging && !aging ? <Skeleton h={120} /> : <AgingTable rows={aging?.rto_intersite_stuck || []} title="RTO Intersite Stuck" color={STATUS_COLORS.rtoIntersite} emptyMsg="No stuck RTO intersite shipments" showVerify={true} onVerifyClick={(r) => { setVerificationShipment(r); setVerificationModalOpen(true); }} />}
            </SectionCard>
          </div>
        )}

        {/* ── Leaderboard Tab ── */}
        {activeTab === 'leaderboard' && (
          <SectionCard
            title={<span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Trophy size={18} style={{ color: '#eab308' }} /> Courier Leaderboard</span>}
            subtitle="Ranked by delivery success rate — click column headers to sort"
          >
            {loading.lb && !leaderboard?.length ? <Skeleton h={300} /> : <LeaderboardTable rows={sortedLeaderboard} sortKey={lbSort.key} sortDir={lbSort.dir} onSort={handleLbSort} />}
          </SectionCard>
        )}

        {/* ── Shipments Tab ── */}
        {activeTab === 'shipments' && (
          <SectionCard
            title={<span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><ClipboardList size={18} style={{ color: '#2563eb' }} /> Shipment Detail</span>}
            subtitle="All shipments with full filtering and export"
            action={
              shipmentFilters.status?.toLowerCase().includes('undelivered') ? (
                <div style={{ background: '#dcfce7', color: '#15803d', padding: '6px 12px', borderRadius: 8, fontSize: 12, fontWeight: 800, border: '1px solid #86efac', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Zap size={14} /> Undelivered Data-Wise Messaging Active
                </div>
              ) : undefined
            }
          >
            <ShipmentsTable loading={loading.ships} data={shipments} filters={shipmentFilters} onFilterChange={handleShipmentFilterChange} onExportCsv={handleExportCsv} onVerifyClick={(r) => { setVerificationShipment(r); setVerificationModalOpen(true); }} onSendInterakt={handleOpenInteraktModal} onCreateInvoice={(s, idx) => {
              setInvoiceShipment(s);
              setInvoiceDeliveryIndex(idx || 1);
              const cleanState = (s.billing_state || '').toLowerCase().replace(/[^a-z]/g, '');
              const isUP = cleanState === 'up' || cleanState === 'uttarpradesh' || cleanState.includes('uttarpradesh');
              setInvoiceTaxMode(isUP ? 'intra' : 'inter');
              setInvoiceModalOpen(true);
            }} />
          </SectionCard>
        )}
      </div>

      <RtoVerificationModal
        isOpen={verificationModalOpen}
        onClose={() => { setVerificationModalOpen(false); setVerificationShipment(null); }}
        shipment={verificationShipment}
        onSuccess={handleVerifySuccess}
      />
      <OpsInteraktModal
        isOpen={interaktModalOpen}
        onClose={() => { setInteraktModalOpen(false); setInteraktTargetShipment(null); }}
        targetShipment={interaktTargetShipment}
        filters={activeTab === 'shipments' ? shipmentFilters : { ...filters, status: 'undelivered' }}
        totalCount={interaktTargetShipment ? 1 : (activeTab === 'aging' ? aging?.undelivered_3plus?.length : shipments?.total)}
      />
      <InvoiceModal
        isOpen={invoiceModalOpen}
        onClose={() => { setInvoiceModalOpen(false); setInvoiceShipment(null); }}
        shipment={invoiceShipment}
        deliveryIndex={invoiceDeliveryIndex}
        doctorFee={invoiceDoctorFee}
        onDoctorFeeChange={setInvoiceDoctorFee}
        taxMode={invoiceTaxMode}
        onTaxModeChange={setInvoiceTaxMode}
      />
      <BulkInvoiceModal
        isOpen={bulkInvoiceModalOpen}
        onClose={() => setBulkInvoiceModalOpen(false)}
      />
    </div>
  );
}
