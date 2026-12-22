import React, { useState, useEffect, useMemo } from 'react';
import PasteAndSyncBar from './components/PasteAndSyncBar';
import {
  Sparkles,
  CheckCircle2,
  Calendar,
  ArrowRight,
  ChevronDown,
  Download,
  Plus,
  ExternalLink,
  Copy,
  Check,
  AlertTriangle,
  LogOut,
  Building2,
  User,
  Mail,
  Phone,
  Globe,
  X,
  CalendarPlus,
  Search,
  Trash2,
  Package,
  TrendingUp,
  Clock,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { db, auth, isFirebaseConfigured } from './firebase';
import { generateRestockMessage, exportToCSV, formatNaira } from './ai';
import { buildGoogleCalendarUrl, downloadICSInvite } from './emailService';
import AuthGate from './components/AuthGate';
import ProductModal from './components/ProductModal';
import BookingCalendar from './components/BookingCalendar';
import Reveal from './components/Reveal';

const FAQS = [
  {
    q: 'Do my staff need to stop selling on WhatsApp?',
    a: 'Not at all. Your sales reps keep closing orders on WhatsApp and Instagram DMs—Stokva sits quietly behind the scenes and keeps your website and WhatsApp stock counts identical in real time.',
  },
  {
    q: 'How long does setup take for my Shopify store?',
    a: 'Under 30 minutes. During your 14-day free pilot, we upload your first 20 SKUs and connect your Shopify webhook for you.',
  },
  {
    q: 'How do I pay in Nigeria?',
    a: 'All plans are billed in Naira (₦) via Paystack (Card or Bank Transfer / Direct Debit). Zero dollar-card headaches.',
  },
];

const SALE_CHANNELS = ['WhatsApp', 'Instagram DM', 'Shopify', 'Bank Transfer'];

function getNextBusinessDayISO() {
  const d = new Date();
  do {
    d.setDate(d.getDate() + 1);
  } while (d.getDay() === 0 || d.getDay() === 6);
  return d.toISOString().slice(0, 10);
}

function getTodayWATISO() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
}

function getSortMillis(item) {
  if (item?.serverCreatedAt?.toMillis) return item.serverCreatedAt.toMillis();
  const parsed = Date.parse(item?.createdAt || '');
  return Number.isNaN(parsed) ? 0 : parsed;
}

function formatTimeWAT(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return (
    d.toLocaleTimeString('en-NG', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Africa/Lagos',
    }) + ' WAT'
  );
}

function readLocalList(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function writeLocalList(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export default function ClientApp({ onSwitchToAdmin }) {
  const [page, setPage] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('portal') === '1' ? 'portal' : 'home';
    } catch {
      return 'home';
    }
  }); // 'home' | 'register' | 'portal'

  const [selectedPlan, setSelectedPlan] = useState('14-Day Free Pilot');
  const [openFaq, setOpenFaq] = useState(0);

  // Client Auth State (uses localStorage only when Firebase is not configured)
  const [clientUser, setClientUser] = useState(() => {
    if (isFirebaseConfigured) return null;
    try {
      return JSON.parse(localStorage.getItem('sf_auth_client') || 'null');
    } catch {
      return null;
    }
  });
  const [authReady, setAuthReady] = useState(!isFirebaseConfigured);

  // Client Workspace State (strictly empty until loaded for the signed-in merchant)
  const [portalBrand, setPortalBrand] = useState('Your Workspace');
  const [portalWh, setPortalWh] = useState('ALL');
  const [portalSearch, setPortalSearch] = useState('');
  const [portalItems, setPortalItems] = useState([]);
  const [portalWarehouses, setPortalWarehouses] = useState([]);
  const [portalOrders, setPortalOrders] = useState([]);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [portalNotice, setPortalNotice] = useState(null); // { type: 'success' | 'error', text: string }
  const [busyProductId, setBusyProductId] = useState(null);
  const [selectedChannels, setSelectedChannels] = useState({}); // { [productId]: channel }

  // Modals
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [showAddLocation, setShowAddLocation] = useState(false);
  const [newLocation, setNewLocation] = useState({ name: '', location: '' });
  const [savingLocation, setSavingLocation] = useState(false);
  const [aiDraft, setAiDraft] = useState({
    open: false,
    loading: false,
    text: '',
    copied: false,
    productName: '',
  });

  // Load real authenticated user & clients/{uid} profile
  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setAuthReady(true);
      return;
    }

    return onAuthStateChanged(auth, async (u) => {
      if (!u) {
        setClientUser(null);
        setPortalBrand('Your Workspace');
        setPortalItems([]);
        setPortalWarehouses([]);
        setPortalOrders([]);
        setPortalWh('ALL');
        setPortalSearch('');
        setAuthReady(true);
        return;
      }

      let profile = {
        uid: u.uid,
        email: u.email,
        brandName: 'Your Workspace',
        founderName: u.displayName || 'Founder',
        plan: '14-Day Free Pilot',
        whatsapp: '',
        role: 'client',
      };

      if (db) {
        try {
          const snap = await getDoc(doc(db, 'clients', u.uid));
          if (snap.exists()) {
            const data = snap.data();
            profile = {
              ...profile,
              brandName: data.brandName || data.name || profile.brandName,
              founderName: data.founderName || profile.founderName,
              plan: data.plan || profile.plan,
              whatsapp: data.whatsapp || '',
            };
          }
        } catch (err) {
          console.warn('Could not load client profile:', err?.message || err);
        }
      }

      setClientUser(profile);
      setPortalBrand(profile.brandName);
      setAuthReady(true);
    });
  }, []);

  // Load isolated per-merchant inventory, warehouses, and recent order_logs
  useEffect(() => {
    const uid = clientUser?.uid;
    if (!uid) {
      setPortalItems([]);
      setPortalWarehouses([]);
      setPortalOrders([]);
      setWorkspaceLoading(false);
      return;
    }

    setPortalWh('ALL');
    setPortalSearch('');

    // Offline / local fallback mode (still starts empty per merchant, no seed streetwear)
    if (!isFirebaseConfigured || !db) {
      setPortalItems(readLocalList(`sv_items_${uid}`));
      setPortalWarehouses(readLocalList(`sv_warehouses_${uid}`));
      setPortalOrders(readLocalList(`sv_orders_${uid}`));
      setWorkspaceLoading(false);
      return;
    }

    setWorkspaceLoading(true);
    let inventoryLoaded = false;
    let warehousesLoaded = false;

    const finishLoadingIfReady = () => {
      if (inventoryLoaded && warehousesLoaded) setWorkspaceLoading(false);
    };

    const invQuery = query(collection(db, 'inventory'), where('clientId', '==', uid));
    const whQuery = query(collection(db, 'warehouses'), where('clientId', '==', uid));
    const ordQuery = query(collection(db, 'order_logs'), where('clientId', '==', uid));

    const unsubInv = onSnapshot(
      invQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => getSortMillis(b) - getSortMillis(a));
        setPortalItems(list);
        inventoryLoaded = true;
        finishLoadingIfReady();
      },
      (err) => {
        console.warn('Inventory load error:', err?.message || err);
        setPortalNotice({
          type: 'error',
          text: `Could not load inventory (${err?.code || 'error'}). Check Firestore rules.`,
        });
        inventoryLoaded = true;
        finishLoadingIfReady();
      }
    );

    const unsubWh = onSnapshot(
      whQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => getSortMillis(a) - getSortMillis(b));
        setPortalWarehouses(list);
        warehousesLoaded = true;
        finishLoadingIfReady();
      },
      (err) => {
        console.warn('Warehouses load error:', err?.message || err);
        warehousesLoaded = true;
        finishLoadingIfReady();
      }
    );

    const unsubOrd = onSnapshot(
      ordQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => getSortMillis(b) - getSortMillis(a));
        setPortalOrders(list);
      },
      (err) => {
        console.warn('Order logs load error:', err?.message || err);
      }
    );

    return () => {
      unsubInv();
      unsubWh();
      unsubOrd();
    };
  }, [clientUser?.uid]);

  const showNotice = (text, type = 'success') => {
    setPortalNotice({ text, type });
  };

  const handleClientLogout = async () => {
    if (isFirebaseConfigured && auth) await signOut(auth).catch(() => {});
    localStorage.removeItem('sf_auth_client');
    setClientUser(null);
    setPortalBrand('Your Workspace');
    setPortalItems([]);
    setPortalWarehouses([]);
    setPortalOrders([]);
    setPortalNotice(null);
  };

  // Interactive Hero Mini Simulator (public marketing homepage only)
  const [heroStock, setHeroStock] = useState(6);
  const [heroLog, setHeroLog] = useState('Live sync active across Shopify + WhatsApp');

  // Booking Form State
  const defaultDateISO = useMemo(() => getNextBusinessDayISO(), []);
  const [form, setForm] = useState({
    brandName: '',
    founderName: '',
    email: '',
    whatsapp: '',
    storeUrl: '',
    channels: ['Shopify', 'WhatsApp'],
    monthlyOrders: '50–200 orders/mo',
    callDateISO: defaultDateISO,
    callTime: '11:30 AM WAT',
  });
  const [submitted, setSubmitted] = useState(false);

  const toggleChannel = (ch) => {
    setForm((prev) => ({
      ...prev,
      channels: prev.channels.includes(ch)
        ? prev.channels.filter((c) => c !== ch)
        : [...prev.channels, ch],
    }));
  };

  const triggerHeroSale = (channel) => {
    setHeroStock((prev) => {
      const next = prev > 0 ? prev - 1 : 6;
      setHeroLog(
        prev > 0
          ? `${channel} order received → Deducted 1 unit across all channels (${next} left)`
          : 'Restocked 6 units → Synced to Shopify & WhatsApp'
      );
      return next;
    });
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    const readableDate = new Date(`${form.callDateISO}T12:00:00`).toLocaleDateString('en-NG', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });

    const payload = {
      ...form,
      email: form.email.trim().toLowerCase(),
      callDate: readableDate,
      plan: selectedPlan,
      approved: false,
      createdAt: new Date().toISOString(),
    };

    try {
      const existing = readLocalList('sf_registrations');
      writeLocalList('sf_registrations', [{ id: 'reg-' + Date.now(), ...payload }, ...existing]);
    } catch {}

    if (isFirebaseConfigured && db) {
      await addDoc(collection(db, 'pilot_registrations'), {
        ...payload,
        serverCreatedAt: serverTimestamp(),
      }).catch(() => {});
    }

    setSubmitted(true);
  };

  // Fallback option so ProductModal works smoothly even before a merchant creates custom locations
  const modalWarehouses = useMemo(
    () =>
      portalWarehouses.length > 0
        ? portalWarehouses
        : [{ id: 'main', name: 'Main Location', location: 'Primary' }],
    [portalWarehouses]
  );

  const getWarehouseLabel = (warehouseId, fallbackName) => {
    if (fallbackName) return fallbackName;
    const match = portalWarehouses.find((w) => w.id === warehouseId);
    if (match) return match.name;
    return warehouseId === 'main' ? 'Main Location' : '';
  };

  // Add a new product to this merchant's isolated Firestore inventory
  const handleAddProduct = async (prod) => {
    const uid = clientUser?.uid;
    if (!uid) return;

    const { id: _ignoredId, ...cleanProd } = prod || {};
    const warehouseId = cleanProd.warehouseId || modalWarehouses[0]?.id || 'main';
    const warehouseObj = modalWarehouses.find((w) => w.id === warehouseId);

    const record = {
      ...cleanProd,
      clientId: uid,
      name: String(cleanProd.name || 'Untitled Product').trim(),
      sku: String(cleanProd.sku || `SKU-${Date.now().toString().slice(-5)}`).trim(),
      price: Math.max(0, Number(cleanProd.price) || 0),
      stock: Math.max(0, Number(cleanProd.stock) || 0),
      threshold: Math.max(1, Number(cleanProd.threshold) || 5),
      warehouseId,
      warehouseName: warehouseObj?.name || 'Main Location',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (isFirebaseConfigured && db) {
      try {
        await addDoc(collection(db, 'inventory'), {
          ...record,
          serverCreatedAt: serverTimestamp(),
        });
        showNotice(`Added "${record.name}" to your inventory.`);
      } catch (err) {
        showNotice(err?.message || 'Could not save product to Firestore.', 'error');
      }
      return;
    }

    const next = [{ id: 'inv-' + Date.now(), ...record }, ...portalItems];
    setPortalItems(next);
    writeLocalList(`sv_items_${uid}`, next);
    showNotice(`Added "${record.name}" to your workspace.`);
  };

  // Add a new warehouse / branch location
  const handleAddLocation = async (e) => {
    e.preventDefault();
    const uid = clientUser?.uid;
    const name = newLocation.name.trim();
    if (!uid || !name || savingLocation) return;

    setSavingLocation(true);
    const record = {
      clientId: uid,
      name,
      location: newLocation.location.trim(),
      createdAt: new Date().toISOString(),
    };

    try {
      if (isFirebaseConfigured && db) {
        await addDoc(collection(db, 'warehouses'), {
          ...record,
          serverCreatedAt: serverTimestamp(),
        });
      } else {
        const next = [...portalWarehouses, { id: 'wh-' + Date.now(), ...record }];
        setPortalWarehouses(next);
        writeLocalList(`sv_warehouses_${uid}`, next);
      }
      setNewLocation({ name: '', location: '' });
      setShowAddLocation(false);
      showNotice(`Added location "${name}".`);
    } catch (err) {
      showNotice(err?.message || 'Could not add location.', 'error');
    } finally {
      setSavingLocation(false);
    }
  };

  // Persist a stock count update for one product
  const updateProductStock = async (itemId, nextStock) => {
    const uid = clientUser?.uid;
    if (!uid) return;
    const safeStock = Math.max(0, Number(nextStock) || 0);

    if (isFirebaseConfigured && db) {
      await updateDoc(doc(db, 'inventory', itemId), {
        stock: safeStock,
        updatedAt: new Date().toISOString(),
        serverUpdatedAt: serverTimestamp(),
      });
      return;
    }

    setPortalItems((prev) => {
      const updated = prev.map((p) => (p.id === itemId ? { ...p, stock: safeStock } : p));
      writeLocalList(`sv_items_${uid}`, updated);
      return updated;
    });
  };

  // Delete a product cleanly
  const handleDeleteProduct = async (item) => {
    const uid = clientUser?.uid;
    if (!uid || busyProductId === item.id) return;
    const ok = window.confirm(`Remove "${item.name}" (${item.sku}) from your inventory?`);
    if (!ok) return;

    setBusyProductId(item.id);
    try {
      if (isFirebaseConfigured && db) {
        await deleteDoc(doc(db, 'inventory', item.id));
      } else {
        const next = portalItems.filter((p) => p.id !== item.id);
        setPortalItems(next);
        writeLocalList(`sv_items_${uid}`, next);
      }
      showNotice(`Removed "${item.name}".`);
    } catch (err) {
      showNotice(err?.message || 'Could not delete product.', 'error');
    } finally {
      setBusyProductId(null);
    }
  };

  const openPortalAi = async (item) => {
    setAiDraft({ open: true, loading: true, text: '', copied: false, productName: item.name });
    const res = await generateRestockMessage({
      brandName: portalBrand,
      productName: item.name,
      sku: item.sku,
      currentStock: item.stock,
      reorderQty: 25,
      supplierName: item.supplierName || 'My Supplier',
    });
    setAiDraft({
      open: true,
      loading: false,
      text: res.text,
      copied: false,
      productName: item.name,
    });
  };

  // Save sales tagged by channel + WAT date (feeds the 8 PM daily summary email)
  const recordOrderLog = async ({ channel, customerName, items, totalAmount, note, source }) => {
    const uid = clientUser?.uid;
    if (!uid) return;

    const entry = {
      clientId: uid,
      brandName: portalBrand,
      channel: channel || 'WhatsApp',
      customerName: customerName || 'Walk-in Customer',
      items,
      totalQty: items.reduce((sum, it) => sum + (Number(it.qty) || 0), 0),
      totalAmount: Number(totalAmount) || 0,
      note: note || '',
      source,
      dateISO: getTodayWATISO(),
      createdAt: new Date().toISOString(),
    };

    if (isFirebaseConfigured && db) {
      await addDoc(collection(db, 'order_logs'), {
        ...entry,
        serverCreatedAt: serverTimestamp(),
      });
      return;
    }

    const next = [{ id: 'ord-' + Date.now(), ...entry }, ...portalOrders];
    setPortalOrders(next);
    writeLocalList(`sv_orders_${uid}`, next);
  };

  // Handler for <PasteAndSyncBar /> confirmation
  const handleConfirmAiSale = async (sale) => {
    if (portalItems.length === 0) {
      showNotice('Add at least one product first so Paste & Sync can match your SKUs.', 'error');
      return;
    }

    const rawItems = Array.isArray(sale?.items) ? sale.items : [];
    const matched = [];
    const unmatched = [];

    for (const item of rawItems) {
      if (!item || item.sku === 'UNMATCHED') {
        if (item) unmatched.push(item.name || item.sku || 'Unknown item');
        continue;
      }

      const qty = Math.max(1, Number(item.qty) || 1);
      const skuLower = (item.sku || '').trim().toLowerCase();
      const target = portalItems.find(
        (p) =>
          (item.productId && p.id === item.productId) ||
          (skuLower && p.sku && p.sku.trim().toLowerCase() === skuLower)
      );

      if (target) {
        matched.push({
          productId: target.id,
          sku: target.sku,
          name: target.name,
          qty,
          unitPrice: Number(item.unitPrice) || Number(target.price) || 0,
        });
      } else {
        unmatched.push(item.name || item.sku || 'Unknown item');
      }
    }

    if (matched.length === 0) {
      showNotice(
        'No items matched your catalog SKUs. Check the SKU names or log the sale manually below.',
        'error'
      );
      return;
    }

    // Aggregate quantities per productId so duplicate lines in one DM both deduct
    const qtyById = matched.reduce((acc, it) => {
      acc[it.productId] = (acc[it.productId] || 0) + it.qty;
      return acc;
    }, {});

    try {
      await Promise.all(
        Object.entries(qtyById).map(([productId, deductQty]) => {
          const current = portalItems.find((p) => p.id === productId);
          if (!current) return Promise.resolve();
          return updateProductStock(productId, (Number(current.stock) || 0) - deductQty);
        })
      );

      const totalQty = matched.reduce((sum, it) => sum + it.qty, 0);
      const totalAmount = matched.reduce((sum, it) => sum + it.unitPrice * it.qty, 0);

      await recordOrderLog({
        channel: sale?.channel || 'WhatsApp',
        customerName: sale?.customerName || 'Walk-in Customer',
        items: matched,
        totalAmount,
        note: sale?.note || '',
        source: 'ai_paste_sync',
      });

      showNotice(
        `Synced ${totalQty} unit${totalQty === 1 ? '' : 's'} from ${sale?.channel || 'WhatsApp'}${
          unmatched.length ? ` (skipped unmatched: ${unmatched.join(', ')})` : ''
        }.`
      );
    } catch (err) {
      showNotice(err?.message || 'Could not sync sale to Firestore.', 'error');
    }
  };

  // Handler for the manual "-1" button on each product card
  const handleLogManualSale = async (item) => {
    if (busyProductId === item.id) return;
    if ((Number(item.stock) || 0) <= 0) {
      showNotice(`"${item.name}" is already at 0 stock. Restock first.`, 'error');
      return;
    }

    const channel = selectedChannels[item.id] || 'WhatsApp';
    setBusyProductId(item.id);
    try {
      await updateProductStock(item.id, (Number(item.stock) || 0) - 1);
      await recordOrderLog({
        channel,
        customerName: 'Manual Log',
        items: [
          {
            productId: item.id,
            sku: item.sku,
            name: item.name,
            qty: 1,
            unitPrice: Number(item.price) || 0,
          },
        ],
        totalAmount: Number(item.price) || 0,
        note: '',
        source: 'manual_button',
      });
      showNotice(`Logged 1× ${item.name} (${channel}).`);
    } catch (err) {
      showNotice(err?.message || 'Could not log sale.', 'error');
    } finally {
      setBusyProductId(null);
    }
  };

  const handleRestock = async (item, delta) => {
    if (busyProductId === item.id) return;
    setBusyProductId(item.id);
    try {
      await updateProductStock(item.id, (Number(item.stock) || 0) + delta);
      showNotice(`Added +${delta} units to "${item.name}".`);
    } catch (err) {
      showNotice(err?.message || 'Could not update stock.', 'error');
    } finally {
      setBusyProductId(null);
    }
  };

  // Filtered products & live workspace KPIs
  const filteredPortalItems = useMemo(() => {
    const q = portalSearch.trim().toLowerCase();
    return portalItems.filter((item) => {
      if (portalWh !== 'ALL' && item.warehouseId !== portalWh) return false;
      if (q) {
        return (
          String(item.name || '').toLowerCase().includes(q) ||
          String(item.sku || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [portalItems, portalWh, portalSearch]);

  const workspaceStats = useMemo(() => {
    const todayISO = getTodayWATISO();
    const totalUnits = portalItems.reduce((sum, i) => sum + (Number(i.stock) || 0), 0);
    const lowStockCount = portalItems.filter(
      (i) => (Number(i.stock) || 0) <= (Number(i.threshold) || 5)
    ).length;
    const todaysRevenue = portalOrders
      .filter((o) => o.dateISO === todayISO)
      .reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0);
    return { totalSkus: portalItems.length, totalUnits, lowStockCount, todaysRevenue };
  }, [portalItems, portalOrders]);

  const brandPrefix =
    (portalBrand || 'STK').replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase() || 'STK';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 backdrop-blur-md bg-slate-950/85 border-b border-slate-800/80">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <button onClick={() => setPage('home')} className="flex items-center gap-2.5 group">
            <div className="w-8 h-8 rounded-lg bg-emerald-500 flex items-center justify-center font-extrabold text-slate-950 text-sm group-hover:scale-105 transition">
              SV
            </div>
            <span className="font-extrabold text-white tracking-tight">Stokva</span>
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm text-slate-300">
            <button
              onClick={() => setPage('home')}
              className={page === 'home' ? 'text-emerald-400 font-semibold' : 'hover:text-white transition'}
            >
              Home
            </button>
            <button
              onClick={() => setPage('register')}
              className={page === 'register' ? 'text-emerald-400 font-semibold' : 'hover:text-white transition'}
            >
              Book Free Pilot
            </button>
            <button
              onClick={() => setPage('portal')}
              className={page === 'portal' ? 'text-emerald-400 font-semibold' : 'hover:text-white transition'}
            >
              {clientUser ? 'Client Portal' : 'Client Login'}
            </button>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setPage('portal')}
              className="px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 hover:border-emerald-500/50 text-xs font-semibold text-slate-200 transition"
            >
              {clientUser ? 'My Portal' : 'Client Login'}
            </button>
            <button
              onClick={() => {
                setSubmitted(false);
                setPage('register');
              }}
              className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition shadow-lg shadow-emerald-500/20"
            >
              Start 14-Day Free Pilot
            </button>
          </div>
        </div>
      </header>

      {/* PAGE 1: ANIMATED PUBLIC STORYTELLING HOMEPAGE */}
      {page === 'home' && (
        <main className="relative overflow-hidden">
          <div className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[780px] h-[360px] bg-emerald-500/10 blur-[130px] rounded-full" />

          {/* Hero */}
          <section className="max-w-6xl mx-auto px-4 py-16 md:py-24 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center relative z-10">
            <div className="space-y-6 animate-fade-in-up">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse-ring" />
                Built for Nigerian Multi-Channel Brands
              </div>
              <h1 className="text-4xl md:text-5xl font-extrabold text-white leading-tight">
                Stop Overselling Between <span className="text-emerald-400">WhatsApp, Instagram</span> &amp; Your Website.
              </h1>
              <p className="text-slate-400 text-base md:text-lg leading-relaxed">
                Whether you sell via WhatsApp, Instagram DMs, bank transfers, Shopify, or a custom website, Stokva keeps every order synced to one live stock brain—with AI Paste &amp; Sync, low-stock supplier restock drafts, and done-for-you setup.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  onClick={() => {
                    setSelectedPlan('14-Day Free Pilot');
                    setSubmitted(false);
                    setPage('register');
                  }}
                  className="px-6 py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm flex items-center gap-2 transition hover:-translate-y-0.5 shadow-lg shadow-emerald-500/25"
                >
                  Book Your Free Pilot <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setPage('portal')}
                  className="px-6 py-3.5 rounded-xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-white font-semibold text-sm transition"
                >
                  {clientUser ? 'Open Client Portal' : 'Client Login'}
                </button>
              </div>
            </div>

            {/* Interactive 5-Second Sync Simulator */}
            <div className="p-6 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-2xl space-y-5 animate-float-slow">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  Interactive Live Sync Demo
                </span>
                <span className="text-xs px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 font-semibold flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                  Real-Time
                </span>
              </div>
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between">
                <div>
                  <p className="font-bold text-white">Heavyweight 350gsm Tee (Black / L)</p>
                  <p className="text-xs text-slate-400 font-mono">SKU: NZD-TEE-350-BLK-L • ₦35,000</p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-slate-400">Live Stock</p>
                  <p className={`text-3xl font-extrabold transition-all ${heroStock <= 2 ? 'text-rose-400 scale-110' : 'text-emerald-400'}`}>
                    {heroStock}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => triggerHeroSale('Shopify')}
                  className="py-3 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-xs font-bold text-white transition"
                >
                  Simulate Shopify Sale (-1)
                </button>
                <button
                  onClick={() => triggerHeroSale('WhatsApp')}
                  className="py-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 active:scale-95 border border-emerald-500/40 text-xs font-bold text-emerald-300 transition"
                >
                  Simulate WhatsApp Sale (-1)
                </button>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300 font-mono">
                &gt; {heroLog}
              </div>
            </div>
          </section>

          {/* How It Works */}
          <section className="max-w-6xl mx-auto px-4 py-14 border-t border-slate-900">
            <Reveal>
              <div className="text-center max-w-2xl mx-auto mb-10">
                <h2 className="text-3xl font-extrabold text-white">Live in 3 Simple Steps</h2>
                <p className="text-slate-400 mt-2 text-sm">
                  Zero complex migrations. Your team keeps selling the exact way they already do.
                </p>
              </div>
            </Reveal>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[
                { step: '01', title: 'Connect Your Catalog', desc: 'We upload your SKUs and link your Shopify store & WhatsApp workflow in under 30 minutes.' },
                { step: '02', title: 'Auto-Sync Every Order', desc: 'Every sale on your website, WhatsApp, or Lekki pop-up deducts stock everywhere instantly.' },
                { step: '03', title: 'AI Supplier Restock', desc: 'When a bestseller drops below 5 units, Gemini AI drafts your supplier WhatsApp restock message.' },
              ].map((item, idx) => (
                <Reveal key={item.step} delay={idx * 120}>
                  <div className="p-6 rounded-3xl bg-slate-900/60 border border-slate-800 hover:border-emerald-500/40 hover:-translate-y-1 transition duration-300 h-full">
                    <span className="text-xs font-mono font-bold text-emerald-400">{item.step}</span>
                    <h3 className="text-lg font-bold text-white mt-2">{item.title}</h3>
                    <p className="text-sm text-slate-400 mt-2 leading-relaxed">{item.desc}</p>
                  </div>
                </Reveal>
              ))}
            </div>
          </section>

          {/* Pricing Section */}
          <section className="max-w-6xl mx-auto px-4 py-16 border-t border-slate-900">
            <Reveal>
              <div className="text-center max-w-2xl mx-auto mb-12">
                <h2 className="text-3xl font-extrabold text-white">Simple Naira Pricing. Zero Dollar Cards.</h2>
                <p className="text-slate-400 mt-2 text-sm">
                  Start with a done-for-you 14-day pilot. Upgrade seamlessly via Paystack when you love it.
                </p>
              </div>
            </Reveal>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[
                {
                  name: '14-Day Free Pilot',
                  price: '₦0',
                  desc: 'Test Stokva risk-free with your real products.',
                  features: ['Done-for-you setup of 20 SKUs', 'Live multi-channel dashboard', 'Zero commitment'],
                  highlight: false,
                },
                {
                  name: 'Growth Plan',
                  price: '₦40,000 / mo',
                  desc: 'Full automation for high-volume Nigerian brands.',
                  features: ['Unlimited SKUs & Warehouses', 'Shopify + WhatsApp real-time sync', 'Gemini AI Supplier Restock Agent'],
                  highlight: true,
                },
                {
                  name: 'Starter Plan',
                  price: '₦15,000 / mo',
                  desc: 'Perfect for growing Instagram & Shopify stores.',
                  features: ['Up to 100 SKUs', 'Automated low-stock alerts', 'CSV inventory & order exports'],
                  highlight: false,
                },
              ].map((tier, idx) => (
                <Reveal key={tier.name} delay={idx * 100}>
                  <div
                    className={`p-6 rounded-3xl border flex flex-col justify-between h-full transition duration-300 hover:-translate-y-1 ${
                      tier.highlight
                        ? 'bg-emerald-500/10 border-emerald-500 shadow-lg shadow-emerald-500/15'
                        : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div>
                      <h3 className="font-bold text-lg text-white">{tier.name}</h3>
                      <p className="text-3xl font-extrabold text-emerald-400 mt-2">{tier.price}</p>
                      <p className="text-xs text-slate-400 mt-2">{tier.desc}</p>
                      <ul className="mt-5 space-y-2.5 text-sm text-slate-300">
                        {tier.features.map((f) => (
                          <li key={f} className="flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            {f}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <button
                      onClick={() => {
                        setSelectedPlan(tier.name);
                        setSubmitted(false);
                        setPage('register');
                      }}
                      className={`mt-6 w-full py-3 rounded-xl font-bold text-sm transition ${
                        tier.highlight
                          ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                          : 'bg-slate-800 hover:bg-slate-700 text-white'
                      }`}
                    >
                      Select {tier.name}
                    </button>
                  </div>
                </Reveal>
              ))}
            </div>
          </section>

          {/* FAQ */}
          <section className="max-w-3xl mx-auto px-4 py-16 border-t border-slate-900">
            <Reveal>
              <h2 className="text-2xl font-extrabold text-white text-center mb-8">Frequently Asked Questions</h2>
              <div className="space-y-3">
                {FAQS.map((item, idx) => (
                  <div key={item.q} className="rounded-2xl bg-slate-900/70 border border-slate-800 overflow-hidden">
                    <button
                      onClick={() => setOpenFaq(openFaq === idx ? -1 : idx)}
                      className="w-full p-4 text-left flex items-center justify-between font-semibold text-sm text-white"
                    >
                      {item.q}
                      <ChevronDown className={`w-4 h-4 text-slate-400 transition ${openFaq === idx ? 'rotate-180' : ''}`} />
                    </button>
                    {openFaq === idx && <p className="px-4 pb-4 text-sm text-slate-400">{item.a}</p>}
                  </div>
                ))}
              </div>
            </Reveal>
          </section>
        </main>
      )}

      {/* PAGE 2: BOOKING PAGE WITH INTERACTIVE CALENDAR */}
      {page === 'register' && (
        <main className="max-w-5xl mx-auto px-4 py-12 animate-fade-in-up">
          {submitted ? (
            <div className="p-8 md:p-10 rounded-3xl bg-slate-900 border border-emerald-500/40 text-center space-y-6 animate-scale-in">
              <div className="w-16 h-16 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <div>
                <h2 className="text-2xl md:text-3xl font-extrabold text-white">You’re Booked, {form.founderName}!</h2>
                <p className="text-sm text-slate-300 max-w-lg mx-auto mt-2">
                  Your <strong>{selectedPlan}</strong> onboarding call for <strong>{form.brandName}</strong> is scheduled for{' '}
                  <span className="text-emerald-400 font-semibold">
                    {new Date(`${form.callDateISO}T12:00:00`).toLocaleDateString('en-NG', {
                      weekday: 'long',
                      month: 'long',
                      day: 'numeric',
                    })}{' '}
                    at {form.callTime}
                  </span>
                  . Once our team approves your workspace, you will automatically receive your welcome email at{' '}
                  <span className="text-white font-semibold">{form.email}</span>.
                </p>
              </div>

              <div className="flex flex-wrap justify-center gap-3 pt-2">
                <a
                  href={buildGoogleCalendarUrl({
                    dateISO: form.callDateISO,
                    timeSlot: form.callTime,
                    brandName: form.brandName,
                    founderName: form.founderName,
                    plan: selectedPlan,
                  })}
                  target="_blank"
                  rel="noreferrer"
                  className="px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-2 transition"
                >
                  <CalendarPlus className="w-4 h-4" /> Add to Google Calendar
                </a>
                <button
                  onClick={() =>
                    downloadICSInvite({
                      dateISO: form.callDateISO,
                      timeSlot: form.callTime,
                      brandName: form.brandName,
                      founderName: form.founderName,
                      plan: selectedPlan,
                    })
                  }
                  className="px-5 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs flex items-center gap-2 transition"
                >
                  <Download className="w-4 h-4" /> Download .ICS Invite
                </button>
                <a
                  href={`https://wa.me/${import.meta.env.VITE_WHATSAPP_ADMIN_NUMBER || '2348000000000'}?text=${encodeURIComponent(
                    `Hi Stokva! I just booked my ${selectedPlan} onboarding call for ${form.brandName} on ${form.callDateISO} at ${form.callTime}.`
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-5 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-500/30 font-semibold text-xs flex items-center gap-2 transition"
                >
                  <ExternalLink className="w-4 h-4" /> Confirm on WhatsApp
                </a>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="text-center max-w-2xl mx-auto">
                <span className="px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-semibold">
                  Selected Plan: {selectedPlan}
                </span>
                <h1 className="text-3xl font-extrabold text-white mt-3">
                  Book Your 30-Minute Live Onboarding Call
                </h1>
                <p className="text-sm text-slate-400 mt-1.5">
                  Enter your store details and pick a real date on our Lagos (WAT) calendar. We’ll set up your first 20 SKUs together.
                </p>
              </div>

              <form onSubmit={handleRegisterSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 p-6 md:p-7 rounded-3xl bg-slate-900/80 border border-slate-800 space-y-5">
                  <div className="border-b border-slate-800 pb-3">
                    <h2 className="text-lg font-bold text-white">1. Merchant Details</h2>
                    <p className="text-xs text-slate-400">We’ll use this to prepare your workspace and send your welcome email.</p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">Brand / Store Name *</label>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                        <input
                          required
                          placeholder="e.g. Lagos Drip"
                          value={form.brandName}
                          onChange={(e) => setForm({ ...form, brandName: e.target.value })}
                          className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-white outline-none transition"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">Founder Full Name *</label>
                      <div className="relative">
                        <User className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                        <input
                          required
                          placeholder="e.g. Emmanuel Adewale"
                          value={form.founderName}
                          onChange={(e) => setForm({ ...form, founderName: e.target.value })}
                          className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-white outline-none transition"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">Work Email *</label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                        <input
                          required
                          type="email"
                          placeholder="founder@yourbrand.com"
                          value={form.email}
                          onChange={(e) => setForm({ ...form, email: e.target.value })}
                          className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-white outline-none transition"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">WhatsApp Number *</label>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                        <input
                          required
                          placeholder="2348012345678"
                          value={form.whatsapp}
                          onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                          className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-white outline-none transition"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">Storefront URL (Optional)</label>
                      <div className="relative">
                        <Globe className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                        <input
                          placeholder="https://yourbrand.myshopify.com"
                          value={form.storeUrl}
                          onChange={(e) => setForm({ ...form, storeUrl: e.target.value })}
                          className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-white outline-none transition"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">Monthly Order Volume</label>
                      <select
                        value={form.monthlyOrders}
                        onChange={(e) => setForm({ ...form, monthlyOrders: e.target.value })}
                        className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none transition"
                      >
                        <option>Under 50 orders/mo</option>
                        <option>50–200 orders/mo</option>
                        <option>200–1,000 orders/mo</option>
                        <option>1,000+ orders/mo</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-2">Where do you currently sell?</label>
                    <div className="flex flex-wrap gap-2">
                      {['Shopify', 'WhatsApp', 'Instagram DM', 'Pop-up / Physical Store'].map((ch) => {
                        const selected = form.channels.includes(ch);
                        return (
                          <button
                            type="button"
                            key={ch}
                            onClick={() => toggleChannel(ch)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                              selected
                                ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                                : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600'
                            }`}
                          >
                            {selected ? '✓ ' : '+ '}
                            {ch}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-5 p-6 md:p-7 rounded-3xl bg-slate-900/80 border border-slate-800 flex flex-col justify-between space-y-5">
                  <div>
                    <div className="border-b border-slate-800 pb-3 mb-5">
                      <h2 className="text-lg font-bold text-white flex items-center gap-2">
                        <Calendar className="w-5 h-5 text-emerald-400" /> 2. Select Date &amp; Time
                      </h2>
                      <p className="text-xs text-slate-400">Syncs directly with Google Calendar &amp; .ICS</p>
                    </div>

                    <BookingCalendar
                      selectedDateISO={form.callDateISO}
                      onSelectDate={(iso) => setForm({ ...form, callDateISO: iso })}
                      selectedTime={form.callTime}
                      onSelectTime={(slot) => setForm({ ...form, callTime: slot })}
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm shadow-lg shadow-emerald-500/25 transition flex items-center justify-center gap-2"
                  >
                    Confirm Pilot &amp; Book Call <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </form>
            </div>
          )}
        </main>
      )}

      {/* PAGE 3: ISOLATED CLIENT PORTAL */}
      {page === 'portal' &&
        (!authReady ? (
          <div className="min-h-[70vh] flex items-center justify-center">
            <div className="text-sm text-slate-400 animate-pulse">Checking your session...</div>
          </div>
        ) : !clientUser ? (
          <AuthGate
            role="client"
            onAuthenticated={(user) => {
              setClientUser(user);
              if (user.brandName) setPortalBrand(user.brandName);
            }}
            onBack={() => setPage('home')}
          />
        ) : (
          <main className="max-w-6xl mx-auto px-4 py-10 space-y-6 animate-fade-in-up">
            {/* Portal Header */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                    Merchant Portal • {clientUser.email}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-900 border border-slate-700 text-slate-300">
                    {clientUser.plan || '14-Day Free Pilot'}
                  </span>
                </div>
                <h2 className="text-2xl font-extrabold text-white mt-0.5">{portalBrand}</h2>
              </div>

              <div className="flex flex-wrap gap-2">
                {portalItems.length > 0 && (
                  <button
                    onClick={() =>
                      exportToCSV(
                        `${portalBrand.toLowerCase().replace(/\s+/g, '-')}-stock.csv`,
                        filteredPortalItems
                      )
                    }
                    className="px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" /> Export CSV
                  </button>
                )}
                <button
                  onClick={() => setShowAddLocation(true)}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Building2 className="w-4 h-4 text-emerald-400" /> + Location
                </button>
                <button
                  onClick={() => setShowAddProduct(true)}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-emerald-500/20"
                >
                  <Plus className="w-4 h-4" /> Add Product
                </button>
                <button
                  onClick={handleClientLogout}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800 hover:border-rose-500/40 text-slate-300 hover:text-rose-300 text-xs font-semibold flex items-center gap-1.5"
                >
                  <LogOut className="w-4 h-4" /> Sign Out
                </button>
              </div>
            </div>

            {/* Live KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800">
                <p className="text-[11px] text-slate-400 font-medium">Products (SKUs)</p>
                <p className="text-2xl font-extrabold text-white mt-1">{workspaceStats.totalSkus}</p>
              </div>
              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800">
                <p className="text-[11px] text-slate-400 font-medium">Units in Stock</p>
                <p className="text-2xl font-extrabold text-emerald-400 mt-1">{workspaceStats.totalUnits}</p>
              </div>
              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800">
                <p className="text-[11px] text-slate-400 font-medium">Low Stock Alerts</p>
                <p className={`text-2xl font-extrabold mt-1 ${workspaceStats.lowStockCount > 0 ? 'text-rose-400' : 'text-white'}`}>
                  {workspaceStats.lowStockCount}
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800">
                <p className="text-[11px] text-slate-400 font-medium flex items-center gap-1">
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-400" /> Today&apos;s Sales (WAT)
                </p>
                <p className="text-2xl font-extrabold text-white mt-1">
                  {formatNaira(workspaceStats.todaysRevenue)}
                </p>
              </div>
            </div>

            {portalNotice && (
              <div
                className={`px-4 py-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
                  portalNotice.type === 'error'
                    ? 'bg-rose-500/10 border-rose-500/40 text-rose-300'
                    : 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                }`}
              >
                <span>{portalNotice.text}</span>
                <button type="button" onClick={() => setPortalNotice(null)} className="opacity-70 hover:opacity-100">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* AI Paste & Sync Bar */}
            <PasteAndSyncBar
              inventory={portalItems}
              plan={clientUser?.plan || '14-Day Free Pilot'}
              onConfirmSale={handleConfirmAiSale}
            />

            {/* Location Filters + Search */}
            {portalItems.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => setPortalWh('ALL')}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition ${
                      portalWh === 'ALL'
                        ? 'bg-emerald-500 text-slate-950 border-emerald-500'
                        : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    All Locations
                  </button>
                  {portalWarehouses.map((w) => (
                    <button
                      key={w.id}
                      onClick={() => setPortalWh(w.id)}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition ${
                        portalWh === w.id
                          ? 'bg-emerald-500 text-slate-950 border-emerald-500'
                          : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {w.name}
                    </button>
                  ))}
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                  <input
                    value={portalSearch}
                    onChange={(e) => setPortalSearch(e.target.value)}
                    placeholder="Search product or SKU..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-800 focus:border-emerald-500 text-xs text-white outline-none transition"
                  />
                </div>
              </div>
            )}

            {/* Loading / Empty State / Product Cards */}
            {workspaceLoading ? (
              <div className="p-10 rounded-3xl bg-slate-900/60 border border-slate-800 text-center text-sm text-slate-400 animate-pulse">
                Loading your live inventory...
              </div>
            ) : portalItems.length === 0 ? (
              <div className="p-10 md:p-12 rounded-3xl bg-slate-900/70 border border-dashed border-slate-700 text-center space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto">
                  <Package className="w-7 h-7" />
                </div>
                <div className="space-y-1.5 max-w-md mx-auto">
                  <h3 className="text-lg font-bold text-white">Your inventory is empty and ready</h3>
                  <p className="text-sm text-slate-400">
                    Add your first product with its price, SKU, and current stock count. Once saved, you can paste WhatsApp or Instagram DMs above to deduct stock automatically.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-3 pt-1">
                  <button
                    onClick={() => setShowAddProduct(true)}
                    className="px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-bold flex items-center gap-2 shadow-lg shadow-emerald-500/20 transition"
                  >
                    <Plus className="w-4 h-4" /> Add Your First Product
                  </button>
                  <button
                    onClick={() => setShowAddLocation(true)}
                    className="px-5 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-sm font-semibold flex items-center gap-2 transition"
                  >
                    <Building2 className="w-4 h-4 text-emerald-400" /> Add Store Location
                  </button>
                </div>
              </div>
            ) : filteredPortalItems.length === 0 ? (
              <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center space-y-2">
                <p className="text-sm font-semibold text-white">No products match your filter.</p>
                <button
                  onClick={() => {
                    setPortalWh('ALL');
                    setPortalSearch('');
                  }}
                  className="text-xs font-semibold text-emerald-400 hover:underline"
                >
                  Clear filters
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredPortalItems.map((item) => {
                  const threshold = Number(item.threshold) || 5;
                  const stock = Number(item.stock) || 0;
                  const isLow = stock <= threshold;
                  const isBusy = busyProductId === item.id;
                  const whLabel = getWarehouseLabel(item.warehouseId, item.warehouseName);

                  return (
                    <div
                      key={item.id}
                      className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800 hover:border-slate-700 transition space-y-4"
                    >
                      <div className="flex justify-between items-start gap-3">
                        <div className="min-w-0">
                          <h3 className="font-bold text-white truncate">{item.name}</h3>
                          <p className="text-xs font-mono text-slate-400">
                            {item.sku} • {formatNaira(item.price)}
                            {whLabel ? ` • ${whLabel}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 ${
                              isLow ? 'bg-rose-500/15 text-rose-400' : 'bg-emerald-500/15 text-emerald-400'
                            }`}
                          >
                            {isLow && <AlertTriangle className="w-3.5 h-3.5" />}
                            {stock} in stock
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(item)}
                            disabled={isBusy}
                            title="Delete product"
                            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-40 transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={selectedChannels[item.id] || 'WhatsApp'}
                          onChange={(e) =>
                            setSelectedChannels((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          aria-label="Sale channel"
                          className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-slate-300 outline-none focus:border-emerald-500"
                        >
                          {SALE_CHANNELS.map((ch) => (
                            <option key={ch} value={ch}>
                              {ch}
                            </option>
                          ))}
                        </select>
                        <button
                          onClick={() => handleLogManualSale(item)}
                          disabled={isBusy || stock <= 0}
                          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-semibold text-white transition"
                        >
                          Log Sale (-1)
                        </button>
                        <button
                          onClick={() => handleRestock(item, 1)}
                          disabled={isBusy}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-semibold text-emerald-300 transition"
                        >
                          +1
                        </button>
                        <button
                          onClick={() => handleRestock(item, 10)}
                          disabled={isBusy}
                          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-semibold text-emerald-300 transition"
                        >
                          +10 Restock
                        </button>
                        {isLow && (
                          <button
                            onClick={() => openPortalAi(item)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-xs font-semibold flex items-center gap-1 transition"
                          >
                            <Sparkles className="w-3.5 h-3.5" /> AI Restock
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Recent Synced Sales Feed */}
            {portalOrders.length > 0 && (
              <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
                <h3 className="font-bold text-white text-sm flex items-center gap-2">
                  <Clock className="w-4 h-4 text-emerald-400" /> Recent Synced Sales
                </h3>
                <div className="space-y-2">
                  {portalOrders.slice(0, 6).map((ord) => {
                    const summary = Array.isArray(ord.items)
                      ? ord.items.map((it) => `${it.qty}× ${it.name}`).join(', ')
                      : 'Order';
                    return (
                      <div
                        key={ord.id}
                        className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">{summary}</p>
                          <p className="text-slate-400">
                            {ord.channel} • {ord.customerName || 'Walk-in'} •{' '}
                            {formatTimeWAT(ord.createdAt)}
                          </p>
                        </div>
                        <span className="font-bold text-emerald-400 shrink-0">
                          {formatNaira(ord.totalAmount)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </main>
        ))}

      {/* AI Supplier Restock Draft Modal */}
      {aiDraft.open && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-4 animate-scale-in">
            <div className="flex justify-between items-center">
              <div>
                <h3 className="font-bold text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-400" /> AI Supplier Message
                </h3>
                {aiDraft.productName && (
                  <p className="text-[11px] text-slate-400 mt-0.5">{aiDraft.productName}</p>
                )}
              </div>
              <button onClick={() => setAiDraft({ ...aiDraft, open: false })}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            {aiDraft.loading ? (
              <p className="text-sm text-slate-400 py-4">Generating WhatsApp message...</p>
            ) : (
              <>
                <textarea
                  rows={5}
                  value={aiDraft.text}
                  onChange={(e) => setAiDraft({ ...aiDraft, text: e.target.value })}
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 p-3 text-sm text-slate-200"
                />
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(aiDraft.text);
                    setAiDraft((p) => ({ ...p, copied: true }));
                  }}
                  className="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  {aiDraft.copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {aiDraft.copied ? 'Copied to Clipboard!' : 'Copy WhatsApp Message'}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Add Store / Warehouse Location Modal */}
      {showAddLocation && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleAddLocation}
            className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-4 animate-scale-in"
          >
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-white flex items-center gap-2">
                <Building2 className="w-4 h-4 text-emerald-400" /> Add Store / Warehouse Location
              </h3>
              <button type="button" onClick={() => setShowAddLocation(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <div className="space-y-3">
              <input
                required
                placeholder="Location Name (e.g. Lekki Store, Main Warehouse)"
                value={newLocation.name}
                onChange={(e) => setNewLocation({ ...newLocation, name: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none transition"
              />
              <input
                placeholder="Area / City (Optional, e.g. Lekki Phase 1, Lagos)"
                value={newLocation.location}
                onChange={(e) => setNewLocation({ ...newLocation, location: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none transition"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddLocation(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingLocation}
                className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-xs"
              >
                {savingLocation ? 'Saving...' : 'Save Location'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Professional Add / Save Product Modal */}
      <ProductModal
        open={showAddProduct}
        onClose={() => setShowAddProduct(false)}
        warehouses={modalWarehouses}
        brandPrefix={brandPrefix}
        onSave={handleAddProduct}
      />
    </div>
  );
}