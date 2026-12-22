import React, { useState, useEffect, useMemo } from 'react';
import PasteAndSyncBar from './components/PasteAndSyncBar';
import {
  Zap,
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
  Lock,
  LogOut,
  Building2,
  User,
  Mail,
  Phone,
  Globe,
  X,
  CalendarPlus,
} from 'lucide-react';

import { addDoc, collection, doc, getDoc, serverTimestamp } from 'firebase/firestore';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { db, auth, isFirebaseConfigured } from './firebase';
import { generateRestockMessage, exportToCSV, formatNaira } from './ai';
import { buildGoogleCalendarUrl, downloadICSInvite } from './emailService';
import { INITIAL_INVENTORY, INITIAL_WAREHOUSES } from './seedData';
import AuthGate from './components/AuthGate';
import ProductModal from './components/ProductModal';
import BookingCalendar from './components/BookingCalendar';
import Reveal from './components/Reveal';

const FAQS = [
  {
    q: 'Do my staff need to stop selling on WhatsApp?',
    a: 'Not at all. Your sales reps keep closing orders on WhatsApp and Instagram DMs—SyncFlow sits quietly behind the scenes and keeps your website and WhatsApp stock counts identical in real time.',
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

function getNextBusinessDayISO() {
  const d = new Date();
  do {
    d.setDate(d.getDate() + 1);
  } while (d.getDay() === 0 || d.getDay() === 6);
  return d.toISOString().slice(0, 10);
}

export default function ClientApp({ onSwitchToAdmin }) {
  const [page, setPage] = useState('home'); // 'home' | 'register' | 'portal'
  const [selectedPlan, setSelectedPlan] = useState('14-Day Free Pilot');
  const [openFaq, setOpenFaq] = useState(0);

  // Client Auth State
  const [clientUser, setClientUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('sf_auth_client') || 'null');
    } catch {
      return null;
    }
  });

useEffect(() => {
    if (!isFirebaseConfigured || !auth) return;
    return onAuthStateChanged(auth, async (u) => {
      if (!u) {
        setClientUser(null);
        return;
      }
      let profile = {
        uid: u.uid,
        email: u.email,
        brandName: 'Your Workspace',
        plan: '14-Day Free Pilot',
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
              plan: data.plan || profile.plan,
            };
          }
        } catch (err) {
          console.warn('Could not load client profile:', err?.message || err);
        }
      }
      setClientUser(profile);
      setPortalBrand(profile.brandName);
    });
  }, []);

  const handleClientLogout = async () => {
    if (isFirebaseConfigured && auth) await signOut(auth).catch(() => {});
    localStorage.removeItem('sf_auth_client');
    setClientUser(null);
  };

  // Interactive Hero Mini Simulator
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

  // Client Portal State
  const [portalBrand, setPortalBrand] = useState('NZURIDRIP Streetwear');
  const [portalWh, setPortalWh] = useState('ALL');
  const [portalItems, setPortalItems] = useState(
    INITIAL_INVENTORY.filter((i) => i.clientId === 'client-nzuridrip')
  );
  const [portalNotice, setPortalNotice] = useState(null); // { type: 'success' | 'error', text: string }
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [aiDraft, setAiDraft] = useState({ open: false, loading: false, text: '', copied: false });

  const portalWarehouses = INITIAL_WAREHOUSES.filter((w) => w.clientId === 'client-nzuridrip');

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
      callDate: readableDate,
      plan: selectedPlan,
      approved: false,
      createdAt: new Date().toISOString(),
    };

    try {
      const existing = JSON.parse(localStorage.getItem('sf_registrations') || '[]');
      localStorage.setItem(
        'sf_registrations',
        JSON.stringify([{ id: 'reg-' + Date.now(), ...payload }, ...existing])
      );
    } catch {}

    if (isFirebaseConfigured && db) {
      await addDoc(collection(db, 'pilot_registrations'), {
        ...payload,
        serverCreatedAt: serverTimestamp(),
      }).catch(() => {});
    }

    setPortalBrand(form.brandName || 'NZURIDRIP Streetwear');
    setSubmitted(true);
  };

  const openPortalAi = async (item) => {
    setAiDraft({ open: true, loading: true, text: '', copied: false });
    const res = await generateRestockMessage({
      brandName: portalBrand,
      productName: item.name,
      sku: item.sku,
      currentStock: item.stock,
      reorderQty: 25,
      supplierName: 'Aba Premium Textiles',
    });
    setAiDraft({ open: true, loading: false, text: res.text, copied: false });
  };

  // Save sales tagged by channel + WAT date (feeds the 8 PM daily summary email)
  const recordOrderLog = async ({ channel, customerName, items, totalAmount, note, source }) => {
    const entry = {
      clientId: clientUser?.uid || 'client-nzuridrip',
      brandName: portalBrand,
      channel: channel || 'WhatsApp',
      customerName: customerName || 'Walk-in Customer',
      items,
      totalQty: items.reduce((sum, it) => sum + (Number(it.qty) || 0), 0),
      totalAmount: Number(totalAmount) || 0,
      note: note || '',
      source,
      dateISO: new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' }),
      createdAt: new Date().toISOString(),
    };

    try {
      const existing = JSON.parse(localStorage.getItem('sf_order_logs') || '[]');
      localStorage.setItem(
        'sf_order_logs',
        JSON.stringify([{ id: 'ord-' + Date.now(), ...entry }, ...existing])
      );
    } catch {}

    if (isFirebaseConfigured && db) {
      await addDoc(collection(db, 'order_logs'), {
        ...entry,
        serverCreatedAt: serverTimestamp(),
      }).catch((err) => console.warn('Could not save order log:', err?.message || err));
    }
  };

  // Handler for <PasteAndSyncBar /> confirmation
  const handleConfirmAiSale = async (sale) => {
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
      setPortalNotice({
        type: 'error',
        text: 'No items matched your catalog SKUs. Check the SKU names or log the sale manually below.',
      });
      return;
    }

    // Aggregate quantities per productId so duplicate lines in one DM both deduct
    const qtyById = matched.reduce((acc, it) => {
      acc[it.productId] = (acc[it.productId] || 0) + it.qty;
      return acc;
    }, {});

    setPortalItems((prev) =>
      prev.map((p) => (qtyById[p.id] ? { ...p, stock: Math.max(0, p.stock - qtyById[p.id]) } : p))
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

    setPortalNotice({
      type: 'success',
      text: `Synced ${totalQty} unit${totalQty === 1 ? '' : 's'} from ${sale?.channel || 'WhatsApp'}${
        unmatched.length ? ` (skipped unmatched: ${unmatched.join(', ')})` : ''
      }.`,
    });
  };

  // Handler for the manual "-1" button on each product card
  const handleLogManualSale = async (item, channel = 'WhatsApp') => {
    setPortalItems((prev) =>
      prev.map((p) => (p.id === item.id ? { ...p, stock: Math.max(0, p.stock - 1) } : p))
    );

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

    setPortalNotice({
      type: 'success',
      text: `Logged 1× ${item.name} (${channel}).`,
    });
  };

  const filteredPortalItems = portalItems.filter((i) => portalWh === 'ALL' || i.warehouseId === portalWh);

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
            <button onClick={() => setPage('home')} className={page === 'home' ? 'text-emerald-400 font-semibold' : 'hover:text-white transition'}>
              Home
            </button>
            <button onClick={() => setPage('register')} className={page === 'register' ? 'text-emerald-400 font-semibold' : 'hover:text-white transition'}>
              Book Free Pilot
            </button>
            <button onClick={() => setPage('portal')} className={page === 'portal' ? 'text-emerald-400 font-semibold' : 'hover:text-white transition'}>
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
          {/* Ambient glow */}
          <div className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[780px] h-[360px] bg-emerald-500/10 blur-[130px] rounded-full" />

          {/* Hero */}
          <section className="max-w-6xl mx-auto px-4 py-16 md:py-24 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center relative z-10">
            <div className="space-y-6 animate-fade-in-up">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse-ring" />
                Built for Nigerian Multi-Channel Brands
              </div>
              <h1 className="text-4xl md:text-5xl font-extrabold text-white leading-tight">
                Stop Overselling Between <span className="text-emerald-400">WhatsApp, Instagram</span> & Your Website.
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

          {/* How It Works (Scroll Reveal) */}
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
                  desc: 'Test SyncFlow risk-free with your real products.',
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

      {/* PAGE 2: REDESIGNED BOOKING PAGE WITH REAL INTERACTIVE CALENDAR */}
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

              {/* Real Calendar Integration Buttons */}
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
                    `Hi SyncFlow! I just booked my ${selectedPlan} onboarding call for ${form.brandName} on ${form.callDateISO} at ${form.callTime}.`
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
                {/* Left Column: Polished Input Details */}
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
                          placeholder="e.g. NZURIDRIP"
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

                {/* Right Column: Real Interactive Monthly Calendar */}
                <div className="lg:col-span-5 p-6 md:p-7 rounded-3xl bg-slate-900/80 border border-slate-800 flex flex-col justify-between space-y-5">
                  <div>
                    <div className="border-b border-slate-800 pb-3 mb-5">
                      <h2 className="text-lg font-bold text-white flex items-center gap-2">
                        <Calendar className="w-5 h-5 text-emerald-400" /> 2. Select Date & Time
                      </h2>
                      <p className="text-xs text-slate-400">Syncs directly with Google Calendar & .ICS</p>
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
                    Confirm Pilot & Book Call <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </form>
            </div>
          )}
        </main>
      )}

      {/* PAGE 3: CLIENT PORTAL WITH REAL LOGIN GATE */}
      {page === 'portal' &&
        (!clientUser ? (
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
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                  Merchant Portal • {clientUser.email}
                </span>
                <h2 className="text-2xl font-extrabold text-white">{portalBrand}</h2>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() =>
                    exportToCSV(`${portalBrand.toLowerCase().replace(/\s+/g, '-')}-stock.csv`, filteredPortalItems)
                  }
                  className="px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4" /> Export CSV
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

            {/* Warehouse filter */}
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

            {/* Product Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredPortalItems.map((item) => {
                const isLow = item.stock <= item.threshold;
                return (
                  <div
                    key={item.id}
                    className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800 hover:border-slate-700 transition space-y-4"
                  >
                    <div className="flex justify-between items-start gap-3">
                      <div>
                        <h3 className="font-bold text-white">{item.name}</h3>
                        <p className="text-xs font-mono text-slate-400">
                          {item.sku} • {formatNaira(item.price)}
                        </p>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 ${
                          isLow ? 'bg-rose-500/15 text-rose-400' : 'bg-emerald-500/15 text-emerald-400'
                        }`}
                      >
                        {isLow && <AlertTriangle className="w-3.5 h-3.5" />}
                        {item.stock} in stock
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => handleLogManualSale(item, 'WhatsApp')}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white transition"
                      >
                        Log WhatsApp Sale (-1)
                      </button>
                      <button
                        onClick={() =>
                          setPortalItems((prev) =>
                            prev.map((p) => (p.id === item.id ? { ...p, stock: p.stock + 10 } : p))
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-emerald-300 transition"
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
          </main>
        ))}

      {/* AI Draft Modal */}
      {aiDraft.open && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-4 animate-scale-in">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-400" /> AI Supplier Message
              </h3>
              <button onClick={() => setAiDraft({ ...aiDraft, open: false })}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            {aiDraft.loading ? (
              <p className="text-sm text-slate-400 py-4">Generating WhatsApp message...</p>
            ) : (
              <>
                <textarea
                  rows={4}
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

      {/* Professional Add / Save Product Modal */}
      <ProductModal
        open={showAddProduct}
        onClose={() => setShowAddProduct(false)}
        warehouses={portalWarehouses}
        brandPrefix={portalBrand.slice(0, 3).toUpperCase()}
        onSave={(prod) => {
          setPortalItems((prev) => [{ id: 'inv-' + Date.now(), clientId: 'client-nzuridrip', ...prod }, ...prev]);
        }}
      />
    </div>
  );
}