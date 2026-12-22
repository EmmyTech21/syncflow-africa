import React, { useState, useEffect, useMemo } from 'react';
import {
  Users,
  Package,
  Truck,
  Webhook,
  Plus,
  Download,
  Sparkles,
  CheckCircle2,
  Circle,
  AlertTriangle,
  ArrowRightLeft,
  Send,
  Copy,
  Check,
  Building2,
  ExternalLink,
  Search,
  Database,
  Globe,
  LogOut,
  Mail,
  X,
} from 'lucide-react';
import {
  collection,
  onSnapshot,
  updateDoc,
  doc,
  setDoc,
  addDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { db, auth, isFirebaseConfigured } from './firebase';
import { generateRestockMessage, exportToCSV, formatNaira } from './ai';
import { sendClientWelcomeEmail } from './emailService';
import {
  INITIAL_CLIENTS,
  INITIAL_WAREHOUSES,
  INITIAL_INVENTORY,
  INITIAL_SUPPLIERS,
  INITIAL_ORDERS,
} from './seedData';
import AuthGate from './components/AuthGate';
import ProductModal from './components/ProductModal';

const MILESTONE_LABELS = [
  { key: 'catalogUploaded', label: 'Catalog Uploaded' },
  { key: 'shopifyConnected', label: 'Shopify Connected' },
  { key: 'whatsappLinked', label: 'WhatsApp Linked' },
  { key: 'warehousesSet', label: 'Warehouses Set' },
  { key: 'firstLiveSync', label: 'First Live Sync' },
];

const MRR_BY_PLAN = { Pilot: 0, Starter: 15000, Growth: 40000 };
const PLAN_LABEL_BY_SHORT = {
  Pilot: '14-Day Free Pilot',
  Starter: 'Starter Plan',
  Growth: 'Growth Plan',
};

function usePersistentState(key, initialValue) {
  const [state, setState] = useState(() => {
    try {
      const saved = localStorage.getItem(key);
      return saved ? JSON.parse(saved) : initialValue;
    } catch {
      return initialValue;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch {}
  }, [key, state]);
  return [state, setState];
}

export default function AdminApp({ onSwitchToClient }) {
  // Admin Auth State
  const [adminUser, setAdminUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('sf_auth_admin') || 'null');
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) return;
    const allowedAdminEmail = (
      import.meta.env.VITE_ADMIN_EMAIL || 'admin@syncflowafrica.com'
    )
      .trim()
      .toLowerCase();

    return onAuthStateChanged(auth, (u) => {
      if (u && (u.email || '').toLowerCase() === allowedAdminEmail) {
        setAdminUser({ uid: u.uid, email: u.email, role: 'admin' });
      } else {
        setAdminUser(null);
      }
    });
  }, []);

  const handleAdminLogout = async () => {
    if (isFirebaseConfigured && auth) await signOut(auth).catch(() => {});
    localStorage.removeItem('sf_auth_admin');
    setAdminUser(null);
  };

  const [activeTab, setActiveTab] = useState('clients');
  const [clients, setClients] = usePersistentState('sf_clients', INITIAL_CLIENTS);
  const [warehouses, setWarehouses] = usePersistentState('sf_warehouses', INITIAL_WAREHOUSES);
  const [inventory, setInventory] = usePersistentState('sf_inventory', INITIAL_INVENTORY);
  const [suppliers, setSuppliers] = usePersistentState('sf_suppliers', INITIAL_SUPPLIERS);
  const [orders, setOrders] = usePersistentState('sf_orders', INITIAL_ORDERS);
  const [registrations, setRegistrations] = usePersistentState('sf_registrations', []);
  const [emailLogs, setEmailLogs] = usePersistentState('sf_email_logs', []);

  const [selectedClientId, setSelectedClientId] = useState(INITIAL_CLIENTS[0].id);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [toast, setToast] = useState(null); // { type: 'success' | 'error', text: string }
  const [busyKey, setBusyKey] = useState(null);
  const [previewEmail, setPreviewEmail] = useState(null);

  // Modals
  const [showAddClient, setShowAddClient] = useState(false);
  const [showAddSku, setShowAddSku] = useState(false);
  const [showAddWarehouse, setShowAddWarehouse] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [showAddSupplier, setShowAddSupplier] = useState(false);

  // AI Modal
  const [aiModal, setAiModal] = useState({
    open: false,
    loading: false,
    text: '',
    item: null,
    supplier: null,
    copied: false,
  });

  // Webhook Simulator State
  const [simChannel, setSimChannel] = useState('Shopify');
  const [simSkuId, setSimSkuId] = useState('');
  const [simQty, setSimQty] = useState(1);
  const [simStep, setSimStep] = useState(0);
  const [simRunning, setSimRunning] = useState(false);

  // Form states
  const [newClient, setNewClient] = useState({
    brandName: '',
    founderName: '',
    email: '',
    whatsapp: '',
    plan: 'Pilot',
  });
  const [newWarehouse, setNewWarehouse] = useState({ name: '', location: '' });
  const [transferData, setTransferData] = useState({ skuId: '', toWarehouseId: '', qty: 2 });
  const [newSupplier, setNewSupplier] = useState({
    name: '',
    contact: '',
    whatsapp: '',
    leadTime: '3-5 days',
    category: '',
  });

  const showToast = (text, type = 'success') => {
    setToast({ text, type });
    setTimeout(() => setToast(null), 5000);
  };

  // Live Firestore sync when .env keys are present
  useEffect(() => {
    if (!isFirebaseConfigured || !db || !adminUser) return;
    const unsubRegs = onSnapshot(collection(db, 'pilot_registrations'), (snap) => {
      setRegistrations(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    const unsubClients = onSnapshot(collection(db, 'clients'), (snap) => {
      if (!snap.empty) setClients(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    return () => {
      unsubRegs();
      unsubClients();
    };
  }, [adminUser]);

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || clients[0],
    [clients, selectedClientId]
  );

  const clientWarehouses = useMemo(
    () => warehouses.filter((w) => w.clientId === selectedClient?.id),
    [warehouses, selectedClient]
  );

  const clientInventory = useMemo(() => {
    return inventory.filter((item) => {
      if (item.clientId !== selectedClient?.id) return false;
      if (selectedWarehouseId !== 'ALL' && item.warehouseId !== selectedWarehouseId) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        return item.name.toLowerCase().includes(q) || item.sku.toLowerCase().includes(q);
      }
      return true;
    });
  }, [inventory, selectedClient, selectedWarehouseId, searchQuery]);

  const clientSuppliers = useMemo(
    () => suppliers.filter((s) => s.clientId === selectedClient?.id),
    [suppliers, selectedClient]
  );

  const clientOrders = useMemo(
    () => orders.filter((o) => o.clientId === selectedClient?.id),
    [orders, selectedClient]
  );

  useEffect(() => {
    setSelectedWarehouseId('ALL');
    const firstItem = inventory.find((i) => i.clientId === selectedClient?.id);
    setSimSkuId(firstItem?.id || '');
  }, [selectedClient?.id]);

  // Require real Admin Login before rendering console
  if (!adminUser) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100">
        <AuthGate role="admin" onAuthenticated={setAdminUser} onBack={onSwitchToClient} />
      </div>
    );
  }

  const totalMRR = clients.reduce((sum, c) => sum + Number(c.mrr || 0), 0);
  const activePilots = clients.filter((c) => c.plan === 'Pilot').length;

  const getProgress = (milestones = {}) => {
    const done = MILESTONE_LABELS.filter((m) => milestones[m.key]).length;
    return Math.round((done / MILESTONE_LABELS.length) * 100);
  };

  // Calls /api/invite-client to create Firebase Auth user, upsert clients/{uid}, & mint password setup link
  const inviteClientAccount = async ({ email, founderName, brandName, plan }) => {
    if (!isFirebaseConfigured) return null;
    if (!auth?.currentUser) {
      throw new Error('Sign in as Admin with Firebase Auth first.');
    }

    const idToken = await auth.currentUser.getIdToken();
    const inviteRes = await fetch('/api/invite-client', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        email: String(email || '').trim().toLowerCase(),
        founderName: founderName || 'Founder',
        brandName: brandName || 'Your Brand',
        plan: plan || '14-Day Free Pilot',
        portalUrl: window.location.origin,
      }),
    });

    const contentType = inviteRes.headers.get('content-type') || '';
    const inviteData = contentType.includes('application/json')
      ? await inviteRes.json()
      : {
          error: `Unexpected server response (${inviteRes.status}). Check vercel.json rewrites and Vercel API logs.`,
        };

    if (!inviteRes.ok) {
      throw new Error(inviteData.error || 'Could not create merchant login.');
    }

    return inviteData; // { uid, isNewUser, setPasswordUrl, portalUrl }
  };

  const dispatchWelcomeEmail = async ({
    brandName,
    founderName,
    email,
    plan,
    portalUrl,
    setPasswordUrl,
  }) => {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const planLabel = PLAN_LABEL_BY_SHORT[plan] || plan || '14-Day Free Pilot';

    const mailResult = await sendClientWelcomeEmail({
      toEmail: cleanEmail,
      founderName,
      brandName,
      plan: planLabel,
      portalUrl: portalUrl || window.location.origin,
      setPasswordUrl: setPasswordUrl || '',
    });

    const logEntry = {
      id: 'mail-' + Date.now(),
      to: cleanEmail,
      subject: mailResult.subject,
      body: mailResult.body,
      provider: mailResult.provider || 'Google Apps Script',
      status: mailResult.status || 'sent',
      sentAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' WAT',
      createdAt: new Date().toISOString(),
    };

    setEmailLogs((prev) => [logEntry, ...prev]);
    if (isFirebaseConfigured && db) {
      await addDoc(collection(db, 'email_logs'), {
        ...logEntry,
        serverSentAt: serverTimestamp(),
      }).catch(() => {});
    }

    showToast(
      mailResult.simulated
        ? `Simulated welcome email preview saved for ${cleanEmail}`
        : setPasswordUrl
        ? `Account ready & password-setup welcome email sent to ${cleanEmail}`
        : `Welcome email sent to ${cleanEmail}`
    );
    return mailResult;
  };

  const handleResendWelcome = async (client) => {
    if (busyKey) return;
    setBusyKey(client.id);
    try {
      const planLabel = PLAN_LABEL_BY_SHORT[client.plan] || client.plan || '14-Day Free Pilot';
      const inviteData = await inviteClientAccount({
        email: client.email,
        founderName: client.founderName,
        brandName: client.brandName,
        plan: planLabel,
      });

      await dispatchWelcomeEmail({
        brandName: client.brandName,
        founderName: client.founderName,
        email: client.email,
        plan: planLabel,
        portalUrl: inviteData?.portalUrl,
        setPasswordUrl: inviteData?.setPasswordUrl,
      });
    } catch (err) {
      showToast(err?.message || 'Could not resend welcome email.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const toggleMilestone = async (clientId, key) => {
    setClients((prev) =>
      prev.map((c) => {
        if (c.id !== clientId) return c;
        const updated = { ...c.milestones, [key]: !c.milestones?.[key] };
        if (isFirebaseConfigured && db) {
          setDoc(doc(db, 'clients', clientId), { ...c, milestones: updated }, { merge: true }).catch(() => {});
        }
        return { ...c, milestones: updated };
      })
    );
  };

  const handleAddClient = async (e) => {
    e.preventDefault();
    if (busyKey) return;

    const cleanEmail = newClient.email.trim().toLowerCase();
    const planShort = newClient.plan;
    const planLabel = PLAN_LABEL_BY_SHORT[planShort] || '14-Day Free Pilot';

    setBusyKey('new-client');
    try {
      // 1. Create Auth account & mint setup link first (keeps modal open if this fails)
      const inviteData = await inviteClientAccount({
        email: cleanEmail,
        founderName: newClient.founderName,
        brandName: newClient.brandName,
        plan: planLabel,
      });

      const id = inviteData?.uid || 'client-' + Date.now();
      const record = {
        id,
        clientId: id,
        brandName: newClient.brandName.trim(),
        founderName: newClient.founderName.trim(),
        email: cleanEmail,
        whatsapp: newClient.whatsapp.trim(),
        plan: planShort,
        mrr: MRR_BY_PLAN[planShort] ?? 0,
        status: planShort === 'Pilot' ? 'Pilot (14-Day)' : 'Active',
        channels: ['Shopify', 'WhatsApp'],
        milestones: {
          catalogUploaded: false,
          shopifyConnected: false,
          whatsappLinked: false,
          warehousesSet: true,
          firstLiveSync: false,
        },
        createdAt: new Date().toISOString().slice(0, 10),
      };

      setClients((prev) => [record, ...prev.filter((c) => c.id !== id)]);
      setWarehouses((prev) => [
        ...prev,
        { id: 'wh-' + Date.now(), clientId: id, name: 'Main Lagos Hub', location: 'Lagos, Nigeria' },
      ]);

      if (isFirebaseConfigured && db) {
        await setDoc(
          doc(db, 'clients', id),
          { ...record, serverCreatedAt: serverTimestamp() },
          { merge: true }
        ).catch(() => {});
      }

      setSelectedClientId(id);
      setShowAddClient(false);
      setNewClient({ brandName: '', founderName: '', email: '', whatsapp: '', plan: 'Pilot' });

      // 2. Send welcome email containing the one-click password-setup link
      try {
        await dispatchWelcomeEmail({
          ...record,
          plan: planLabel,
          portalUrl: inviteData?.portalUrl,
          setPasswordUrl: inviteData?.setPasswordUrl,
        });
      } catch (mailErr) {
        showToast(
          `Client created, but welcome email failed: ${mailErr?.message || 'Unknown error'}. Click Resend Welcome Mail to retry.`,
          'error'
        );
      }
    } catch (err) {
      showToast(err?.message || 'Could not create merchant login.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleApproveRegistration = async (reg) => {
    if (busyKey) return;

    const cleanEmail = String(reg.email || '').trim().toLowerCase();
    const planShort = reg.plan?.includes('Growth')
      ? 'Growth'
      : reg.plan?.includes('Starter')
      ? 'Starter'
      : 'Pilot';
    const planLabel = PLAN_LABEL_BY_SHORT[planShort] || reg.plan || '14-Day Free Pilot';

    setBusyKey(reg.id);
    try {
      // 1. Create Auth account & mint setup link first (keeps registration pending if this fails)
      const inviteData = await inviteClientAccount({
        email: cleanEmail,
        founderName: reg.founderName,
        brandName: reg.brandName,
        plan: planLabel,
      });

      const id = inviteData?.uid || 'client-' + Date.now();
      const record = {
        id,
        clientId: id,
        brandName: reg.brandName,
        founderName: reg.founderName,
        email: cleanEmail,
        whatsapp: reg.whatsapp,
        plan: planShort,
        mrr: MRR_BY_PLAN[planShort] ?? 0,
        status: planShort === 'Pilot' ? 'Pilot (14-Day)' : 'Active',
        channels: reg.channels || ['Shopify', 'WhatsApp'],
        milestones: {
          catalogUploaded: false,
          shopifyConnected: false,
          whatsappLinked: false,
          warehousesSet: true,
          firstLiveSync: false,
        },
        createdAt: new Date().toISOString().slice(0, 10),
      };

      setClients((prev) => [record, ...prev.filter((c) => c.id !== id)]);
      setWarehouses((prev) => [
        ...prev,
        { id: 'wh-' + Date.now(), clientId: id, name: 'Primary Warehouse', location: 'Lagos, Nigeria' },
      ]);
      setRegistrations((prev) => prev.filter((r) => r.id !== reg.id));

      if (isFirebaseConfigured && db) {
        await setDoc(doc(db, 'clients', id), record, { merge: true }).catch(() => {});
        await updateDoc(doc(db, 'pilot_registrations', reg.id), { approved: true }).catch(() => {});
      }

      setSelectedClientId(id);

      // 2. Send welcome email containing the one-click password-setup link
      try {
        await dispatchWelcomeEmail({
          ...record,
          plan: planLabel,
          portalUrl: inviteData?.portalUrl,
          setPasswordUrl: inviteData?.setPasswordUrl,
        });
      } catch (mailErr) {
        showToast(
          `Merchant approved & login created, but email failed: ${mailErr?.message || 'Unknown error'}. Click Resend Welcome Mail to retry.`,
          'error'
        );
      }
    } catch (err) {
      showToast(err?.message || 'Could not approve merchant.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddWarehouse = (e) => {
    e.preventDefault();
    setWarehouses((prev) => [
      ...prev,
      {
        id: 'wh-' + Date.now(),
        clientId: selectedClient.id,
        name: newWarehouse.name,
        location: newWarehouse.location,
      },
    ]);
    setNewWarehouse({ name: '', location: '' });
    setShowAddWarehouse(false);
  };

  const adjustStock = (itemId, delta) => {
    setInventory((prev) =>
      prev.map((item) =>
        item.id === itemId ? { ...item, stock: Math.max(0, item.stock + delta) } : item
      )
    );
  };

  const handleTransferStock = (e) => {
    e.preventDefault();
    const sourceItem = inventory.find((i) => i.id === transferData.skuId);
    const qty = Number(transferData.qty);
    if (!sourceItem || qty <= 0 || qty > sourceItem.stock || !transferData.toWarehouseId) return;

    setInventory((prev) => {
      const updated = prev.map((i) => (i.id === sourceItem.id ? { ...i, stock: i.stock - qty } : i));
      const existingDest = updated.find(
        (i) =>
          i.clientId === sourceItem.clientId &&
          i.warehouseId === transferData.toWarehouseId &&
          i.sku === sourceItem.sku
      );
      if (existingDest) {
        return updated.map((i) => (i.id === existingDest.id ? { ...i, stock: i.stock + qty } : i));
      }
      return [
        ...updated,
        { ...sourceItem, id: 'inv-' + Date.now(), warehouseId: transferData.toWarehouseId, stock: qty },
      ];
    });
    setShowTransferModal(false);
  };

  const handleAddSupplier = (e) => {
    e.preventDefault();
    setSuppliers((prev) => [
      ...prev,
      { id: 'sup-' + Date.now(), clientId: selectedClient.id, ...newSupplier },
    ]);
    setNewSupplier({ name: '', contact: '', whatsapp: '', leadTime: '3-5 days', category: '' });
    setShowAddSupplier(false);
  };

  const openAiRestock = async (item) => {
    const supplier = clientSuppliers.find((s) => s.id === item.supplierId) || clientSuppliers[0];
    const wh = warehouses.find((w) => w.id === item.warehouseId);
    setAiModal({ open: true, loading: true, text: '', item, supplier, copied: false });
    const res = await generateRestockMessage({
      brandName: selectedClient.brandName,
      productName: item.name,
      sku: item.sku,
      currentStock: item.stock,
      reorderQty: 30,
      supplierName: supplier?.name || 'Supplier',
      warehouseName: wh?.name || 'Main Hub',
    });
    setAiModal((prev) => ({ ...prev, loading: false, text: res.text }));
  };

  const runWebhookSimulation = () => {
    const target = inventory.find((i) => i.id === simSkuId);
    if (!target || simRunning) return;
    setSimRunning(true);
    setSimStep(1);
    setTimeout(() => setSimStep(2), 550);
    setTimeout(() => setSimStep(3), 1100);
    setTimeout(() => {
      setSimStep(4);
      const qty = Math.min(Number(simQty), target.stock);
      if (qty > 0) {
        adjustStock(target.id, -qty);
        const newOrd = {
          id: 'ord-' + Math.floor(1000 + Math.random() * 9000),
          clientId: selectedClient.id,
          warehouseId: target.warehouseId,
          channel: simChannel,
          sku: target.sku,
          productName: target.name,
          qty,
          total: qty * target.price,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' WAT',
        };
        setOrders((prev) => [newOrd, ...prev]);
      }
      setSimRunning(false);
    }, 1650);
  };

  const navItems = [
    { id: 'clients', label: 'Clients & Onboarding', icon: Users },
    { id: 'inventory', label: 'Inventory & Warehouses', icon: Package },
    { id: 'suppliers', label: 'Suppliers & AI Restock', icon: Truck },
    { id: 'webhooks', label: 'Live Sync & Webhooks', icon: Webhook },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col md:flex-row">
      {/* Live Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-2xl font-bold text-xs shadow-2xl flex items-center gap-2 animate-scale-in ${
            toast.type === 'error'
              ? 'bg-rose-500 text-white'
              : 'bg-emerald-500 text-slate-950'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : (
            <Mail className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Sidebar */}
      <aside className="w-full md:w-64 bg-slate-900/80 border-b md:border-b-0 md:border-r border-slate-800 p-4 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-2.5 px-2 mb-6">
            <div className="w-9 h-9 rounded-xl bg-emerald-500 flex items-center justify-center font-extrabold text-slate-950">
              SV
            </div>
            <div>
              <h1 className="font-bold text-white leading-tight">Stokva</h1>
              <span className="text-[11px] font-medium text-emerald-400">SaaS Admin Console</span>
            </div>
          </div>

          <div className="mb-5 p-3 rounded-xl bg-slate-950 border border-slate-800">
            <label className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold block mb-1.5">
              Active Client Workspace
            </label>
            <select
              value={selectedClient?.id || ''}
              onChange={(e) => setSelectedClientId(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.brandName}
                </option>
              ))}
            </select>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                    active
                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                      : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="mt-6 pt-4 border-t border-slate-800 space-y-2.5">
          <div className="flex items-center gap-2 text-xs px-2">
            <Database className={`w-3.5 h-3.5 ${isFirebaseConfigured ? 'text-emerald-400' : 'text-amber-400'}`} />
            <span className="text-slate-400 truncate">{adminUser.email}</span>
          </div>
          {onSwitchToClient && (
            <button
              onClick={onSwitchToClient}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 transition"
            >
              <Globe className="w-3.5 h-3.5 text-emerald-400" /> View Client Website
            </button>
          )}
          <button
            onClick={handleAdminLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 hover:border-rose-500/40 text-xs font-semibold text-slate-400 hover:text-rose-300 transition"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-5 md:p-8 overflow-y-auto animate-fade-in-up">
        {/* TAB 1: CLIENTS & ONBOARDING */}
        {activeTab === 'clients' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-2xl font-bold text-white">Clients & Onboarding Hub</h2>
                <p className="text-sm text-slate-400">
                  Connecting or approving any client creates their login and sends a password-setup welcome email.
                </p>
              </div>
              <div className="flex gap-2.5">
                <button
                  onClick={() =>
                    exportToCSV(
                      'stokva-clients.csv',
                      clients.map((c) => ({
                        Brand: c.brandName,
                        Founder: c.founderName,
                        Email: c.email,
                        WhatsApp: c.whatsapp,
                        Plan: c.plan,
                        MRR_NGN: c.mrr,
                        Onboarding_Pct: getProgress(c.milestones) + '%',
                      }))
                    )
                  }
                  className="px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-sm font-medium flex items-center gap-2"
                >
                  <Download className="w-4 h-4" /> Export CSV
                </button>
                <button
                  onClick={() => setShowAddClient(true)}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" /> Connect New Client
                </button>
              </div>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800">
                <p className="text-xs text-slate-400 font-medium">Total Merchants</p>
                <p className="text-2xl font-bold text-white mt-1">{clients.length}</p>
              </div>
              <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800">
                <p className="text-xs text-slate-400 font-medium">Monthly Recurring Revenue</p>
                <p className="text-2xl font-bold text-emerald-400 mt-1">{formatNaira(totalMRR)}</p>
              </div>
              <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800">
                <p className="text-xs text-slate-400 font-medium">Active 14-Day Pilots</p>
                <p className="text-2xl font-bold text-amber-400 mt-1">{activePilots}</p>
              </div>
              <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800">
                <p className="text-xs text-slate-400 font-medium">Auto Welcome Emails Sent</p>
                <p className="text-2xl font-bold text-sky-400 mt-1">{emailLogs.length}</p>
              </div>
            </div>

            {/* Incoming Pilot Registrations from Client Website */}
            {registrations.filter((r) => !r.approved).length > 0 && (
              <div className="p-5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30">
                <h3 className="font-bold text-emerald-300 text-sm mb-3 flex items-center gap-2">
                  <Sparkles className="w-4 h-4" /> New Pilot Bookings from Website
                </h3>
                <div className="space-y-2.5">
                  {registrations
                    .filter((r) => !r.approved)
                    .map((reg) => (
                      <div
                        key={reg.id}
                        className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-950/80 border border-slate-800"
                      >
                        <div>
                          <p className="font-semibold text-white text-sm">
                            {reg.brandName}{' '}
                            <span className="text-xs text-slate-400 font-normal">
                              ({reg.founderName} • {reg.email})
                            </span>
                          </p>
                          <p className="text-xs text-slate-400">
                            {reg.plan} • Call: {reg.callDate || reg.callDateISO} at {reg.callTime} • WA: {reg.whatsapp}
                          </p>
                        </div>
                        <button
                          onClick={() => handleApproveRegistration(reg)}
                          disabled={busyKey === reg.id}
                          className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold flex items-center gap-1.5"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          {busyKey === reg.id
                            ? 'Creating Login...'
                            : 'Approve & Send Welcome Email'}
                        </button>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* Recent Automatic Emails Dispatched */}
            {emailLogs.length > 0 && (
              <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-2.5">
                <h3 className="font-bold text-white text-sm flex items-center gap-2">
                  <Mail className="w-4 h-4 text-emerald-400" /> Automatic Welcome Emails Dispatched
                </h3>
                <div className="space-y-2">
                  {emailLogs.slice(0, 4).map((log) => (
                    <div
                      key={log.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-white">{log.to}</span>{' '}
                        <span className="text-slate-400">— {log.subject}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-emerald-400">{log.sentAt}</span>
                        <button
                          onClick={() => setPreviewEmail(log)}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold"
                        >
                          Preview
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Client List */}
            <div className="space-y-4">
              {clients.map((client) => {
                const progress = getProgress(client.milestones);
                return (
                  <div
                    key={client.id}
                    className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2.5">
                          <h3 className="text-lg font-bold text-white">{client.brandName}</h3>
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                            {client.plan} ({formatNaira(client.mrr)}/mo)
                          </span>
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Founder: {client.founderName} • {client.email} • WhatsApp: +{client.whatsapp}
                        </p>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <button
                          onClick={() => handleResendWelcome(client)}
                          disabled={busyKey === client.id}
                          className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 hover:border-emerald-500/40 disabled:opacity-50 text-xs font-semibold text-emerald-300 flex items-center gap-1.5"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          {busyKey === client.id ? 'Sending...' : 'Resend Welcome Mail'}
                        </button>
                        <button
                          onClick={() => {
                            setSelectedClientId(client.id);
                            setActiveTab('inventory');
                          }}
                          className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white"
                        >
                          Open Workspace →
                        </button>
                      </div>
                    </div>

                    <div className="w-full h-2 bg-slate-950 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all duration-300"
                        style={{ width: `${progress}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {MILESTONE_LABELS.map((m) => {
                        const done = Boolean(client.milestones?.[m.key]);
                        return (
                          <button
                            key={m.key}
                            onClick={() => toggleMilestone(client.id, m.key)}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                              done
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600'
                            }`}
                          >
                            {done ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Circle className="w-3.5 h-3.5" />}
                            {m.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 2: INVENTORY & MULTI-WAREHOUSE */}
        {activeTab === 'inventory' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-2xl font-bold text-white">{selectedClient?.brandName} — Inventory</h2>
                <p className="text-sm text-slate-400">
                  Multi-warehouse stock control, transfers, low-stock alerts, and CSV export.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => setShowAddWarehouse(true)}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Building2 className="w-4 h-4" /> + Warehouse
                </button>
                <button
                  onClick={() => {
                    setTransferData({
                      skuId: clientInventory[0]?.id || '',
                      toWarehouseId: clientWarehouses[1]?.id || clientWarehouses[0]?.id || '',
                      qty: 2,
                    });
                    setShowTransferModal(true);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5"
                >
                  <ArrowRightLeft className="w-4 h-4" /> Transfer Stock
                </button>
                <button
                  onClick={() =>
                    exportToCSV(
                      `${selectedClient?.brandName.toLowerCase().replace(/\s+/g, '-')}-inventory.csv`,
                      clientInventory
                    )
                  }
                  className="px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4" /> Export CSV
                </button>
                <button
                  onClick={() => setShowAddSku(true)}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-lg shadow-emerald-500/20"
                >
                  <Plus className="w-4 h-4" /> Add Product
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => setSelectedWarehouseId('ALL')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border ${
                    selectedWarehouseId === 'ALL'
                      ? 'bg-emerald-500 text-slate-950 border-emerald-500'
                      : 'bg-slate-900 text-slate-300 border-slate-800'
                  }`}
                >
                  All Warehouses ({clientWarehouses.length})
                </button>
                {clientWarehouses.map((w) => (
                  <button
                    key={w.id}
                    onClick={() => setSelectedWarehouseId(w.id)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border ${
                      selectedWarehouseId === w.id
                        ? 'bg-emerald-500 text-slate-950 border-emerald-500'
                        : 'bg-slate-900 text-slate-300 border-slate-800'
                    }`}
                  >
                    {w.name}
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search SKU or product..."
                  className="pl-9 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="rounded-2xl bg-slate-900/70 border border-slate-800 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-950/70 text-slate-400 text-xs uppercase border-b border-slate-800">
                  <tr>
                    <th className="p-4">Product / SKU</th>
                    <th className="p-4">Warehouse</th>
                    <th className="p-4">Price</th>
                    <th className="p-4">Live Stock</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {clientInventory.map((item) => {
                    const isLow = item.stock <= item.threshold;
                    const wh = warehouses.find((w) => w.id === item.warehouseId);
                    return (
                      <tr key={item.id} className="hover:bg-slate-800/30">
                        <td className="p-4">
                          <p className="font-semibold text-white">{item.name}</p>
                          <p className="text-xs font-mono text-slate-400">{item.sku}</p>
                        </td>
                        <td className="p-4 text-xs text-slate-300">{wh?.name || 'Main Hub'}</td>
                        <td className="p-4 font-semibold text-slate-200">{formatNaira(item.price)}</td>
                        <td className="p-4">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold ${
                              isLow
                                ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                                : 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            }`}
                          >
                            {isLow && <AlertTriangle className="w-3.5 h-3.5" />}
                            {item.stock} units
                          </span>
                        </td>
                        <td className="p-4 text-right space-x-2 whitespace-nowrap">
                          <button
                            onClick={() => adjustStock(item.id, 10)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white"
                          >
                            +10 Stock
                          </button>
                          {isLow && (
                            <button
                              onClick={() => openAiRestock(item)}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-xs font-semibold inline-flex items-center gap-1"
                            >
                              <Sparkles className="w-3.5 h-3.5" /> AI Restock
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: SUPPLIERS */}
        {activeTab === 'suppliers' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-2xl font-bold text-white">Suppliers & AI Restock</h2>
                <p className="text-sm text-slate-400">
                  Manage vendor WhatsApp contacts and draft instant restock requests with Gemini AI.
                </p>
              </div>
              <button
                onClick={() => setShowAddSupplier(true)}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> Add Supplier
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {clientSuppliers.map((sup) => (
                <div key={sup.id} className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="font-bold text-white">{sup.name}</h3>
                      <p className="text-xs text-slate-400">{sup.category}</p>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs text-emerald-400">
                      Lead time: {sup.leadTime}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">
                    Contact: <span className="font-medium text-white">{sup.contact}</span> • WhatsApp: +{sup.whatsapp}
                  </p>
                  <a
                    href={`https://wa.me/${sup.whatsapp}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-500/25"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Open WhatsApp
                  </a>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: LIVE WEBHOOK SIMULATOR */}
        {activeTab === 'webhooks' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-2xl font-bold text-white">Live Sync & Webhook Simulator</h2>
                <p className="text-sm text-slate-400">
                  Simulate incoming Shopify, WhatsApp, or Instagram orders and watch stock deduct in real time.
                </p>
              </div>
              <button
                onClick={() => exportToCSV('stokva-orders.csv', clientOrders)}
                className="px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" /> Export Orders CSV
              </button>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="p-6 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-4">
                <h3 className="font-bold text-white">Fire Test Order Webhook</h3>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-slate-400 block mb-1">Sales Channel</label>
                    <select
                      value={simChannel}
                      onChange={(e) => setSimChannel(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
                    >
                      <option>Shopify</option>
                      <option>WhatsApp</option>
                      <option>Instagram DM</option>
                      <option>Pop-up POS</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-slate-400 block mb-1">Quantity Sold</label>
                    <input
                      type="number"
                      min="1"
                      max="10"
                      value={simQty}
                      onChange={(e) => setSimQty(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">Target Product SKU</label>
                  <select
                    value={simSkuId}
                    onChange={(e) => setSimSkuId(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
                  >
                    {inventory
                      .filter((i) => i.clientId === selectedClient?.id)
                      .map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.sku} — {i.name} ({i.stock} left)
                        </option>
                      ))}
                  </select>
                </div>
                <button
                  onClick={runWebhookSimulation}
                  disabled={simRunning || !simSkuId}
                  className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-sm flex items-center justify-center gap-2"
                >
                  <Send className="w-4 h-4" /> {simRunning ? 'Syncing Pipeline...' : `Dispatch ${simChannel} Order`}
                </button>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                  {['1. POST Received', '2. SKU Verified', '3. Stock Deducted', '4. Synced Live'].map((label, idx) => (
                    <div
                      key={label}
                      className={`p-2.5 rounded-xl border text-center text-xs font-semibold transition ${
                        simStep >= idx + 1
                          ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                          : 'bg-slate-950 border-slate-800 text-slate-500'
                      }`}
                    >
                      {label}
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-6 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
                <h3 className="font-bold text-white">Live Synced Transaction Log</h3>
                <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                  {clientOrders.map((ord) => (
                    <div
                      key={ord.id}
                      className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-sm font-semibold text-white">{ord.productName}</p>
                        <p className="text-xs text-slate-400">
                          {ord.channel} • Qty: {ord.qty} • {ord.timestamp}
                        </p>
                      </div>
                      <span className="text-sm font-bold text-emerald-400">{formatNaira(ord.total)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* EMAIL PREVIEW MODAL */}
      {previewEmail && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-lg w-full p-6 space-y-4 animate-scale-in">
            <div className="flex justify-between items-center border-b border-slate-800 pb-3">
              <div>
                <h3 className="font-bold text-white text-sm">{previewEmail.subject}</h3>
                <p className="text-xs text-slate-400">
                  To: {previewEmail.to} • Sent {previewEmail.sentAt}
                </p>
              </div>
              <button onClick={() => setPreviewEmail(null)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <pre className="whitespace-pre-wrap font-sans text-xs text-slate-300 bg-slate-950 p-4 rounded-xl border border-slate-800 leading-relaxed">
              {previewEmail.body}
            </pre>
            <div className="flex justify-end">
              <button
                onClick={() => setPreviewEmail(null)}
                className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AI RESTOCK MODAL */}
      {aiModal.open && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-lg w-full p-6 space-y-4 animate-scale-in">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-white flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-emerald-400" /> AI Supplier Restock Draft
              </h3>
              <button onClick={() => setAiModal({ ...aiModal, open: false })}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            {aiModal.loading ? (
              <p className="text-sm text-slate-400 py-6 text-center">Drafting WhatsApp message with Gemini AI...</p>
            ) : (
              <>
                <textarea
                  rows={5}
                  value={aiModal.text}
                  onChange={(e) => setAiModal({ ...aiModal, text: e.target.value })}
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 p-3 text-sm text-slate-200"
                />
                <div className="flex gap-2.5">
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(aiModal.text);
                      setAiModal((p) => ({ ...p, copied: true }));
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white flex items-center justify-center gap-1.5"
                  >
                    {aiModal.copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                    {aiModal.copied ? 'Copied!' : 'Copy Message'}
                  </button>
                  <a
                    href={`https://wa.me/${aiModal.supplier?.whatsapp || ''}?text=${encodeURIComponent(aiModal.text)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-4 h-4" /> Send on WhatsApp
                  </a>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* PROFESSIONAL ADD / SAVE PRODUCT MODAL */}
      <ProductModal
        open={showAddSku}
        onClose={() => setShowAddSku(false)}
        warehouses={clientWarehouses}
        brandPrefix={(selectedClient?.brandName || 'SV').slice(0, 3).toUpperCase()}
        onSave={(prod) => {
          setInventory((prev) => [
            { id: 'inv-' + Date.now(), clientId: selectedClient.id, supplierId: clientSuppliers[0]?.id || '', ...prod },
            ...prev,
          ]);
        }}
      />

      {/* CONNECT NEW CLIENT MODAL */}
      {showAddClient && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleAddClient}
            className="bg-slate-900 border border-slate-700 rounded-3xl max-w-md w-full overflow-hidden animate-scale-in"
          >
            <div className="px-6 py-4 border-b border-slate-800 bg-slate-950/60 flex justify-between items-center">
              <div>
                <h3 className="font-bold text-white text-sm">Connect New Merchant</h3>
                <p className="text-[11px] text-emerald-400">Creates login & sends welcome email on save</p>
              </div>
              <button type="button" onClick={() => setShowAddClient(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <div className="p-6 space-y-3.5">
              <input
                required
                placeholder="Brand Name (e.g. Lagos Drip)"
                value={newClient.brandName}
                onChange={(e) => setNewClient({ ...newClient, brandName: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-white"
              />
              <input
                required
                placeholder="Founder Name"
                value={newClient.founderName}
                onChange={(e) => setNewClient({ ...newClient, founderName: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-white"
              />
              <input
                required
                type="email"
                placeholder="Founder Email (receives welcome mail)"
                value={newClient.email}
                onChange={(e) => setNewClient({ ...newClient, email: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-white"
              />
              <input
                required
                placeholder="WhatsApp (e.g. 2348012345678)"
                value={newClient.whatsapp}
                onChange={(e) => setNewClient({ ...newClient, whatsapp: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-white"
              />
              <select
                value={newClient.plan}
                onChange={(e) => setNewClient({ ...newClient, plan: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-white"
              >
                <option value="Pilot">14-Day Free Pilot (₦0)</option>
                <option value="Starter">Starter Plan (₦15,000/mo)</option>
                <option value="Growth">Growth Plan (₦40,000/mo)</option>
              </select>
            </div>
            <div className="px-6 py-4 bg-slate-950/80 border-t border-slate-800 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowAddClient(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-semibold text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyKey === 'new-client'}
                className="px-5 py-2 rounded-xl bg-emerald-500 disabled:opacity-50 text-slate-950 font-bold text-xs flex items-center gap-1.5"
              >
                <Mail className="w-3.5 h-3.5" />
                {busyKey === 'new-client' ? 'Connecting...' : 'Connect & Send Email'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ADD WAREHOUSE MODAL */}
      {showAddWarehouse && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleAddWarehouse}
            className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-3 animate-scale-in"
          >
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-white">Add Warehouse Location</h3>
              <button type="button" onClick={() => setShowAddWarehouse(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <input
              required
              placeholder="Warehouse Name (e.g. Abuja Store)"
              value={newWarehouse.name}
              onChange={(e) => setNewWarehouse({ ...newWarehouse, name: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white"
            />
            <input
              required
              placeholder="Location (e.g. Wuse 2, Abuja)"
              value={newWarehouse.location}
              onChange={(e) => setNewWarehouse({ ...newWarehouse, location: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddWarehouse(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs">
                Save Warehouse
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TRANSFER STOCK MODAL */}
      {showTransferModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleTransferStock}
            className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-3 animate-scale-in"
          >
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-white">Transfer Stock Between Warehouses</h3>
              <button type="button" onClick={() => setShowTransferModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <select
              value={transferData.skuId}
              onChange={(e) => setTransferData({ ...transferData, skuId: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white"
            >
              {clientInventory.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({i.stock} available)
                </option>
              ))}
            </select>
            <select
              value={transferData.toWarehouseId}
              onChange={(e) => setTransferData({ ...transferData, toWarehouseId: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white"
            >
              {clientWarehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  To: {w.name}
                </option>
              ))}
            </select>
            <input
              required
              type="number"
              min="1"
              value={transferData.qty}
              onChange={(e) => setTransferData({ ...transferData, qty: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white"
              placeholder="Quantity to transfer"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowTransferModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs">
                Confirm Transfer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ADD SUPPLIER MODAL */}
      {showAddSupplier && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleAddSupplier}
            className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-3 animate-scale-in"
          >
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-white">Add Supplier</h3>
              <button type="button" onClick={() => setShowAddSupplier(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <input
              required
              placeholder="Supplier Name"
              value={newSupplier.name}
              onChange={(e) => setNewSupplier({ ...newSupplier, name: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white"
            />
            <input
              required
              placeholder="Contact Person"
              value={newSupplier.contact}
              onChange={(e) => setNewSupplier({ ...newSupplier, contact: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white"
            />
            <input
              required
              placeholder="WhatsApp (234...)"
              value={newSupplier.whatsapp}
              onChange={(e) => setNewSupplier({ ...newSupplier, whatsapp: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white"
            />
            <input
              required
              placeholder="Category (e.g. Fabrics, Packaging)"
              value={newSupplier.category}
              onChange={(e) => setNewSupplier({ ...newSupplier, category: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddSupplier(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs">
                Save Supplier
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}