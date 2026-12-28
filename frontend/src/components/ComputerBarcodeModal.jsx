import { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export default function ComputerBarcodeModal({ computer, onClose }) {
  const svgRef = useRef(null);

  const code = computer?.registration_code || computer?.serial_number || '';
  const deviceLabel = [computer?.brand, computer?.model].filter(Boolean).join(' ') || 'Personal Computer';
  const ownerName = computer?.owner?.full_name || '—';
  const ownerId = computer?.owner?.identifier || '';
  const serial = computer?.serial_number || '—';

  useEffect(() => {
    if (!code || !svgRef.current) return;
    try {
      JsBarcode(svgRef.current, code, {
        format: 'CODE128',
        lineColor: '#0f2942',
        background: '#ffffff',
        width: 2.2,
        height: 68,
        margin: 10,
        displayValue: true,
        font: 'monospace',
        fontSize: 15,
        fontOptions: 'bold',
        textMargin: 4,
      });
    } catch {
      // Leave SVG blank if value cannot be encoded.
    }
  }, [code]);

  if (!computer) return null;

  function handlePrint() {
    const svgMarkup = svgRef.current?.outerHTML || '';
    const printWin = window.open('', '_blank', 'width=480,height=360');
    if (!printWin) {
      window.print();
      return;
    }

    printWin.document.open();
    printWin.document.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>WolloGate Sticker — ${escapeHtml(code)}</title>
    <style>
      @page { size: 90mm 58mm; margin: 4mm; }
      * { box-sizing: border-box; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; }
      body { margin: 0; display: flex; align-items: center; justify-content: center; min-height: 100vh; background: #fff; color: #0f172a; }
      .sticker { width: 82mm; border: 1.5px solid #0f2942; border-radius: 6px; padding: 8px 10px; background: #fff; }
      .top { display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #cbd5e1; padding-bottom: 5px; margin-bottom: 6px; }
      .brand { font-size: 11px; font-weight: 800; color: #0f2942; letter-spacing: 0.2px; }
      .brand span { color: #b45309; }
      .tag { font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #475569; border: 1px solid #cbd5e1; border-radius: 99px; padding: 1px 6px; }
      .barcode { text-align: center; }
      .barcode svg { max-width: 100%; height: auto; display: block; margin: 0 auto; }
      .meta { margin-top: 6px; border-top: 1px dashed #cbd5e1; padding-top: 5px; font-size: 9.5px; line-height: 1.35; }
      .row { display: flex; justify-content: space-between; gap: 6px; }
      .k { color: #64748b; }
      .v { font-weight: 700; color: #0f172a; text-align: right; }
      .mono { font-family: monospace; }
      @media print { body { min-height: auto; } }
    </style>
  </head>
  <body>
    <div class="sticker">
      <div class="top">
        <div class="brand">Wollo<span>Gate</span> · Wollo University</div>
        <div class="tag">PC Label</div>
      </div>
      <div class="barcode">${svgMarkup}</div>
      <div class="meta">
        <div class="row"><span class="k">Serial:</span><span class="v mono">${escapeHtml(serial)}</span></div>
        <div class="row"><span class="k">Device:</span><span class="v">${escapeHtml(deviceLabel)}</span></div>
        <div class="row"><span class="k">Owner:</span><span class="v">${escapeHtml(ownerName)}${ownerId ? ` (${escapeHtml(ownerId)})` : ''}</span></div>
      </div>
    </div>
    <script>
      window.addEventListener('load', function () {
        window.focus();
        setTimeout(function () { window.print(); }, 150);
      });
    </script>
  </body>
</html>`);
    printWin.document.close();
  }

  function handleDownloadPng() {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const svgText = new XMLSerializer().serializeToString(svgEl);
    const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();

    img.onload = () => {
      const width = 680;
      const height = 430;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);

      ctx.strokeStyle = '#0f2942';
      ctx.lineWidth = 4;
      ctx.strokeRect(16, 16, width - 32, height - 32);

      // Header
      ctx.fillStyle = '#0f2942';
      ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('WolloGate · Wollo University', 38, 56);

      ctx.fillStyle = '#475569';
      ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('PC BARCODE LABEL', width - 38, 54);

      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(36, 72);
      ctx.lineTo(width - 36, 72);
      ctx.stroke();

      // Barcode centered
      const targetW = Math.min(width - 80, Math.max(360, img.naturalWidth * 1.4));
      const scale = targetW / img.naturalWidth;
      const targetH = Math.min(200, img.naturalHeight * scale);
      ctx.drawImage(img, (width - targetW) / 2, 88, targetW, targetH);

      // Divider
      ctx.strokeStyle = '#cbd5e1';
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(36, 304);
      ctx.lineTo(width - 36, 304);
      ctx.stroke();
      ctx.setLineDash([]);

      // Metadata rows
      const drawRow = (label, value, y, isMono = false) => {
        ctx.textAlign = 'left';
        ctx.fillStyle = '#64748b';
        ctx.font = '18px system-ui, -apple-system, sans-serif';
        ctx.fillText(label, 38, y);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#0f172a';
        ctx.font = isMono ? 'bold 18px monospace' : 'bold 18px system-ui, -apple-system, sans-serif';
        ctx.fillText(value, width - 38, y);
      };

      drawRow('Serial Number:', serial, 338, true);
      drawRow('Device:', deviceLabel, 368);
      drawRow('Owner:', `${ownerName}${ownerId ? ` (${ownerId})` : ''}`, 398);

      URL.revokeObjectURL(url);

      const pngUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = pngUrl;
      link.download = `wologate-barcode-${code}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    };

    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Barcode sticker for ${code}`}
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">PC Barcode Sticker</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Print and stick this label on the computer. Scanning it loads the PC and owner details automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
          >
            Close
          </button>
        </div>

        <div
          className="rounded-xl border-2 p-4 space-y-2.5"
          style={{ backgroundColor: '#ffffff', borderColor: '#0f2942', color: '#0f172a' }}
        >
          <div className="flex items-center justify-between pb-2" style={{ borderBottom: '1px solid #cbd5e1' }}>
            <div className="flex items-center gap-2">
              <img
                src="/wollo-university-logo.png"
                alt="Wollo University"
                className="h-6 w-6 rounded-full object-cover"
              />
              <span className="text-xs font-extrabold" style={{ color: '#0f2942' }}>
                Wollo<span style={{ color: '#b45309' }}>Gate</span> · Wollo University
              </span>
            </div>
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
              style={{ border: '1px solid #cbd5e1', color: '#475569' }}
            >
              PC Label
            </span>
          </div>

          <div className="flex justify-center py-1">
            <svg ref={svgRef} className="max-w-full h-auto" aria-label={`Barcode ${code}`} />
          </div>

          <div className="pt-2 text-[11px] space-y-1" style={{ borderTop: '1px dashed #cbd5e1' }}>
            <div className="flex justify-between gap-2">
              <span style={{ color: '#64748b' }}>Serial:</span>
              <span className="font-mono font-bold" style={{ color: '#0f172a' }}>{serial}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span style={{ color: '#64748b' }}>Device:</span>
              <span className="font-semibold text-right" style={{ color: '#0f172a' }}>{deviceLabel}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span style={{ color: '#64748b' }}>Owner:</span>
              <span className="font-semibold text-right" style={{ color: '#0f172a' }}>
                {ownerName}
                {ownerId ? ` (${ownerId})` : ''}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={handleDownloadPng}
            className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            Download PNG
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            Print Barcode Sticker
          </button>
        </div>
      </div>
    </div>
  );
}
