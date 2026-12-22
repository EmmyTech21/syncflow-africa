import React, { useState, useEffect } from 'react';
import { Lock, Mail, Eye, EyeOff, ArrowRight, ShieldCheck, Store, Sparkles } from 'lucide-react';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
} from 'firebase/auth';
import { auth, isFirebaseConfigured } from '../firebase';

export default function AuthGate({ role = 'client', onAuthenticated, onBack }) {
  const isAdmin = role === 'admin';
  const [mode, setMode] = useState('login'); // 'login' | 'signup'
  const [email, setEmail] = useState(() => {
    if (isAdmin) return import.meta.env.VITE_ADMIN_EMAIL || 'admin@syncflowafrica.com';
    return new URLSearchParams(window.location.search).get('email') || '';
  });
  const [password, setPassword] = useState('');
  const [brandName, setBrandName] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [error, setError] = useState('');
  const [resetMessage, setResetMessage] = useState('');

  useEffect(() => {
    if (isAdmin) return;
    const prefill = new URLSearchParams(window.location.search).get('email');
    if (prefill) setEmail(prefill);
  }, [isAdmin]);

  const handleSetPasswordLink = async () => {
    setError('');
    setResetMessage('');
    const cleanEmail = email.trim();

    if (!cleanEmail) {
      setError('Enter your approved email address first.');
      return;
    }
    if (!isFirebaseConfigured || !auth) {
      setError('Firebase Auth is not configured.');
      return;
    }

    setResetLoading(true);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setResetMessage(
        `If an approved account exists for ${cleanEmail}, check your inbox (and Spam) for your password setup link.`
      );
    } catch (err) {
      setError(err?.message?.replace('Firebase:', '').trim() || 'Could not send setup link.');
    } finally {
      setResetLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setResetMessage('');
    const cleanEmail = email.trim();

    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    const allowedAdminEmail = (
      import.meta.env.VITE_ADMIN_EMAIL || 'admin@syncflowafrica.com'
    ).toLowerCase();
    if (isAdmin && cleanEmail.toLowerCase() !== allowedAdminEmail) {
      setError('Access denied. This account does not have administrator privileges.');
      return;
    }

    setLoading(true);
    try {
      if (isFirebaseConfigured && auth) {
        if (mode === 'signup' && !isAdmin) {
          const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
          onAuthenticated({
            uid: cred.user.uid,
            email: cred.user.email,
            brandName: brandName.trim() || cleanEmail.split('@')[0],
            role,
          });
        } else {
          const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
          if (isAdmin && cred.user.email?.toLowerCase() !== allowedAdminEmail) {
            await auth.signOut();
            setError('Access denied. Administrator account required.');
            return;
          }
          onAuthenticated({
            uid: cred.user.uid,
            email: cred.user.email,
            brandName: brandName.trim() || '',
            role,
          });
        }
      } else {
        await new Promise((r) => setTimeout(r, 450));
        const userObj = {
          uid: (isAdmin ? 'admin-' : 'client-') + Date.now(),
          email: cleanEmail,
          brandName: isAdmin ? 'Stokva Admin' : brandName.trim() || 'Your Workspace',
          role,
        };
        localStorage.setItem(`sf_auth_${role}`, JSON.stringify(userObj));
        onAuthenticated(userObj);
      }
    } catch (err) {
      setError(
        err?.message?.replace('Firebase:', '').trim() ||
          'Authentication failed. Check credentials.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[82vh] flex items-center justify-center px-4 py-12 relative overflow-hidden">
      {/* Subtle animated glow */}
      <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[500px] h-[260px] bg-emerald-500/15 blur-[110px] rounded-full" />

      <div className="w-full max-w-md bg-slate-900/90 border border-slate-800 rounded-3xl p-7 md:p-8 shadow-2xl animate-scale-in relative z-10">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              {isAdmin ? <ShieldCheck className="w-6 h-6" /> : <Store className="w-6 h-6" />}
            </div>
            <div>
              <h2 className="text-xl font-extrabold text-white">
                {isAdmin
                  ? 'Admin Console Login'
                  : mode === 'login'
                  ? 'Client Portal Login'
                  : 'Create Client Account'}
              </h2>
              <p className="text-xs text-slate-400">
                {isAdmin ? 'Stokva SaaS Management' : 'Access your live multi-channel inventory'}
              </p>
            </div>
          </div>
        </div>

        {/* Status Pill */}
        <div className="mb-5 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between text-xs">
          <span className="text-slate-400 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
            {isFirebaseConfigured ? 'Firebase Auth Active' : 'Local Auth Mode (Add .env for Firebase)'}
          </span>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300">
            {error}
          </div>
        )}

        {resetMessage && (
          <div className="mb-4 p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300">
            {resetMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {!isAdmin && mode === 'signup' && (
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Brand / Store Name</label>
              <input
                required
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="e.g. NZURIDRIP Streetwear"
                className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none transition"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Work Email</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@brand.com"
                className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-white outline-none transition"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Password</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
              <input
                required
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password (min. 6 chars)"
                className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl pl-10 pr-10 py-2.5 text-sm text-white outline-none transition"
              />
              <button
                type="button"
                onClick={() => setShowPass(!showPass)}
                className="absolute right-3 top-2.5 text-slate-500 hover:text-slate-300"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || resetLoading}
            className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition shadow-lg shadow-emerald-500/20"
          >
            {loading
              ? 'Authenticating...'
              : isAdmin
              ? 'Sign In to Admin Console'
              : mode === 'login'
              ? 'Sign In to Client Portal'
              : 'Create Account & Enter Portal'}
            <ArrowRight className="w-4 h-4" />
          </button>

          {!isAdmin && mode === 'login' && (
            <div className="pt-1 text-center">
              <button
                type="button"
                onClick={handleSetPasswordLink}
                disabled={loading || resetLoading}
                className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 hover:underline disabled:opacity-50 transition"
              >
                {resetLoading
                  ? 'Sending setup link...'
                  : 'First time logging in or forgot password? Email me a setup link'}
              </button>
            </div>
          )}
        </form>

        <div className="mt-5 pt-4 border-t border-slate-800 flex items-center justify-between text-xs">
          {!isAdmin ? (
            <button
              type="button"
              onClick={() => {
                setError('');
                setResetMessage('');
                setMode(mode === 'login' ? 'signup' : 'login');
              }}
              className="text-emerald-400 hover:text-emerald-300 font-semibold"
            >
              {mode === 'login' ? 'New merchant? Create account' : 'Already have an account? Sign in'}
            </button>
          ) : (
            <span className="text-slate-500">Protected SaaS Route</span>
          )}
          {onBack && (
            <button type="button" onClick={onBack} className="text-slate-400 hover:text-white">
              ← Back to Site
            </button>
          )}
        </div>
      </div>
    </div>
  );
}