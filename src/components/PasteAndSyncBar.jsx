import React, { useState } from 'react';

export default function PasteAndSyncBar({ inventory = [], plan = 'Pilot', onConfirmSale }) {
  const [text, setText] = useState('');
  const [imagePreview, setImagePreview] = useState(null);
  const [imagePayload, setImagePayload] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);

  const canUploadScreenshot = /growth|pilot/i.test(plan);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      setImagePreview(result);
      setImagePayload({
        base64: result.split(',')[1],
        mimeType: file.type || 'image/jpeg',
      });
    };
    reader.readAsDataURL(file);
  };

  const handleParse = async () => {
    setError('');
    if (!text.trim() && !imagePayload) {
      setError('Paste a WhatsApp/IG order message or upload a screenshot first.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/parse-sale', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          imageBase64: imagePayload?.base64 || null,
          mimeType: imagePayload?.mimeType || 'image/jpeg',
          inventory,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not parse sale.');
      setPreview(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleQtyChange = (idx, nextQty) => {
    setPreview((prev) => {
      const items = prev.items.map((item, i) =>
        i === idx ? { ...item, qty: Math.max(1, Number(nextQty) || 1) } : item
      );
      const totalAmount = items.reduce((sum, it) => sum + (it.unitPrice || 0) * it.qty, 0);
      return { ...prev, items, totalAmount };
    });
  };

  const handleConfirm = async () => {
    if (!preview) return;
    await onConfirmSale(preview);
    setText('');
    setImagePreview(null);
    setImagePayload(null);
    setPreview(null);
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 mb-6">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-400" />
            AI Paste &amp; Sync (WhatsApp / IG / Bank Transfer)
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Paste any customer DM or order note — AI matches your SKUs and deducts stock in 1 tap.
          </p>
        </div>
        <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
          {plan}
        </span>
      </div>

      <textarea
        rows={2}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder='e.g. "Sold 2 Heavy Graphic Tee L and 1 Varsity Jacket M to Tunde on IG, paid via OPay"'
        className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
      />

      <div className="flex flex-wrap items-center justify-between gap-3 mt-3">
        <div className="flex items-center gap-3">
          {canUploadScreenshot ? (
            <label className="cursor-pointer text-xs font-semibold text-slate-300 hover:text-emerald-400 bg-slate-950 border border-slate-800 px-3 py-2 rounded-xl transition">
              {imagePreview ? '✓ Screenshot Attached' : '+ Upload DM / Receipt Screenshot'}
              <input type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
            </label>
          ) : (
            <span className="text-xs text-slate-500">
              Upgrade to Growth Plan for Screenshot / Receipt AI scanning
            </span>
          )}
          {imagePreview && (
            <button
              type="button"
              onClick={() => {
                setImagePreview(null);
                setImagePayload(null);
              }}
              className="text-xs text-rose-400 hover:underline"
            >
              Remove
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={handleParse}
          disabled={loading}
          className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold transition"
        >
          {loading ? 'Reading order...' : 'Parse Sale with AI'}
        </button>
      </div>

      {error && <p className="mt-3 text-xs text-rose-400">{error}</p>}

      {/* 1-Tap Confirmation Preview */}
      {preview && (
        <div className="mt-4 p-4 rounded-xl bg-slate-950 border border-emerald-500/40">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="text-xs text-slate-300">
              Customer: <strong className="text-white">{preview.customerName}</strong>
              {preview.note && <span className="text-slate-400"> • {preview.note}</span>}
            </div>
            <select
              value={preview.channel}
              onChange={(e) => setPreview({ ...preview, channel: e.target.value })}
              className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs font-semibold text-emerald-400"
            >
              <option value="WhatsApp">WhatsApp</option>
              <option value="Instagram">Instagram</option>
              <option value="Website">Website</option>
              <option value="Walk-in">Walk-in</option>
            </select>
          </div>

          <div className="space-y-2 mb-4">
            {preview.items?.map((item, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-2 text-xs bg-slate-900/80 px-3 py-2 rounded-lg border border-slate-800"
              >
                <div>
                  <span className="font-semibold text-white">{item.name}</span>
                  <span className="ml-2 text-slate-400">({item.sku})</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-slate-400">Qty:</span>
                  <input
                    type="number"
                    min="1"
                    value={item.qty}
                    onChange={(e) => handleQtyChange(idx, e.target.value)}
                    className="w-14 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-center text-white"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
            >
              Confirm &amp; Deduct Stock
            </button>
          </div>
        </div>
      )}
    </div>
  );
}