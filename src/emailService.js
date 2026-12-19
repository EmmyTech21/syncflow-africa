/**
 * SyncFlow Africa — Automatic Welcome Email & Calendar Invite Utilities
 */

export function buildWelcomeEmailBody({ brandName, founderName, plan, portalUrl }) {
  return {
    subject: `Welcome to SyncFlow Africa — Your ${brandName} Workspace is Live!`,
    body: `Hi ${founderName || 'Founder'},

Welcome to SyncFlow Africa! Your multi-channel inventory workspace for ${brandName} (${plan}) is now officially connected and ready.

Here is how to get started in 2 minutes:
1. Log in to your Client Portal: ${portalUrl}
2. Review your warehouses and live SKU stock counts.
3. Log WhatsApp & Instagram sales in 1 click—or let Shopify orders deduct automatically.

Need help uploading your full catalog or connecting your Shopify webhook? Simply reply to this email or message your onboarding specialist on WhatsApp.

Let's stop overselling and scale ${brandName}!
— The SyncFlow Africa Team`,
  };
}

/**
 * Automatically dispatches a welcome email when a client is connected/approved.
 * Priority:
 * 1. Deployed Firebase Cloud Function endpoint (VITE_WELCOME_EMAIL_ENDPOINT)
 * 2. EmailJS REST API (if VITE_EMAILJS_* keys are set)
 * 3. Instant local log + preview fallback in Demo Mode
 */
export async function sendClientWelcomeEmail(params = {}) {
  const to_email = params.toEmail || params.email || params.to_email;
  const to_name = params.founderName || params.founder || params.to_name || 'Founder';
  const brand_name = params.brandName || params.name || params.brand_name || 'Your Brand';
  const plan_name = params.plan || params.plan_name || '14-Day Free Pilot';
  const portal_url = params.portalUrl || params.portal_url || window.location.origin;

  const { subject, body } = buildWelcomeEmailBody({
    brandName: brand_name,
    founderName: to_name,
    plan: plan_name,
    portalUrl: portal_url,
  });

  const endpoint = import.meta.env.VITE_WELCOME_EMAIL_ENDPOINT;
  if (!endpoint) {
    console.warn('VITE_WELCOME_EMAIL_ENDPOINT is not set.');
    return { ok: false, status: 'simulated', simulated: true, provider: 'Demo Mode', subject, body };
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    redirect: 'follow',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify({
      to_email,
      to_name,
      brand_name,
      plan_name,
      portal_url,
    }),
  });

  const data = await res.json();
  if (data.status !== 'sent') {
    throw new Error(data.message || 'Google Apps Script failed to send email.');
  }

  return { ok: true, status: 'sent', provider: 'Google Apps Script', subject, body, data };
}

export const sendWelcomeEmail = sendClientWelcomeEmail;

/**
 * Generates a real Google Calendar event URL (converts WAT UTC+1 to UTC)
 */
export function buildGoogleCalendarUrl({ dateISO, timeSlot, brandName, founderName, plan }) {
  const [hourStr, minPart] = timeSlot.split(':');
  const isPM = timeSlot.includes('PM');
  let hour = parseInt(hourStr, 10);
  const minute = parseInt(minPart.slice(0, 2), 10);
  if (isPM && hour !== 12) hour += 12;
  if (!isPM && hour === 12) hour = 0;

  // WAT is UTC+1 -> subtract 1 hour for UTC
  const start = new Date(`${dateISO}T00:00:00Z`);
  start.setUTCHours(hour - 1, minute, 0, 0);
  const end = new Date(start.getTime() + 30 * 60 * 1000);

  const fmt = (d) => d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const title = encodeURIComponent(`SyncFlow Africa Onboarding — ${brandName}`);
  const details = encodeURIComponent(
    `30-minute live inventory sync onboarding call for ${brandName} (${founderName}).\nPlan: ${plan}\nWe will upload your first 20 SKUs and connect Shopify + WhatsApp.`
  );
  const location = encodeURIComponent('Google Meet / WhatsApp Video');

  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${fmt(start)}/${fmt(end)}&details=${details}&location=${location}`;
}

/**
 * Downloads a real .ics Calendar Invite file (Google, Apple, Outlook)
 */
export function downloadICSInvite({ dateISO, timeSlot, brandName, founderName, plan }) {
  const [hourStr, minPart] = timeSlot.split(':');
  const isPM = timeSlot.includes('PM');
  let hour = parseInt(hourStr, 10);
  const minute = parseInt(minPart.slice(0, 2), 10);
  if (isPM && hour !== 12) hour += 12;
  if (!isPM && hour === 12) hour = 0;

  const start = new Date(`${dateISO}T00:00:00Z`);
  start.setUTCHours(hour - 1, minute, 0, 0);
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  const fmt = (d) => d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SyncFlow Africa//Onboarding//EN',
    'BEGIN:VEVENT',
    `UID:syncflow-${Date.now()}@syncflowafrica.com`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(start)}`,
    `DTEND:${fmt(end)}`,
    `SUMMARY:SyncFlow Africa Onboarding — ${brandName}`,
    `DESCRIPTION:Live onboarding call for ${brandName} (${founderName}) on ${plan}.`,
    'LOCATION:Google Meet / WhatsApp Video',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `syncflow-onboarding-${brandName.toLowerCase().replace(/\s+/g, '-')}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
