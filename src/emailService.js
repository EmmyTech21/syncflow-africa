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
export async function sendClientWelcomeEmail({ brandName, founderName, email, plan }) {
  const portalUrl = `${window.location.origin}/`;
  const template = buildWelcomeEmailBody({ brandName, founderName, plan, portalUrl });

  const cloudEndpoint = import.meta.env.VITE_WELCOME_EMAIL_ENDPOINT;
  const emailJsService = import.meta.env.VITE_EMAILJS_SERVICE_ID;
  const emailJsTemplate = import.meta.env.VITE_EMAILJS_TEMPLATE_ID;
  const emailJsKey = import.meta.env.VITE_EMAILJS_PUBLIC_KEY;

  let deliveryMode = 'simulated';

  if (cloudEndpoint) {
    try {
      const res = await fetch(cloudEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: email,
          brandName,
          founderName,
          plan,
          portalUrl,
          subject: template.subject,
          text: template.body,
        }),
      });
      if (res.ok) deliveryMode = 'cloud_function';
    } catch (err) {
      console.warn('Cloud function email error, falling back:', err);
    }
  } else if (emailJsService && emailJsTemplate && emailJsKey) {
    try {
      const res = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service_id: emailJsService,
          template_id: emailJsTemplate,
          user_id: emailJsKey,
          template_params: {
            to_email: email,
            to_name: founderName,
            brand_name: brandName,
            plan_name: plan,
            portal_url: portalUrl,
            message: template.body,
          },
        }),
      });
      if (res.ok) deliveryMode = 'emailjs';
    } catch (err) {
      console.warn('EmailJS error, falling back:', err);
    }
  }

  return {
    id: 'mail-' + Date.now(),
    to: email,
    brandName,
    founderName,
    plan,
    subject: template.subject,
    body: template.body,
    deliveryMode,
    sentAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' WAT',
  };
}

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
