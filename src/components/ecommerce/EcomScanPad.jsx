import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Camera, Keyboard, Loader2, ScanLine, X } from 'lucide-react';

const DUPLICATE_WINDOW_MS = 2500;
const SCAN_IDLE_MS = 150;

export default function EcomScanPad({
  onScan,
  readyText = 'Press scan button to scan order QR',
  manualLabel = 'Manual entry',
  manualPlaceholder = 'Order number',
}) {
  const [lastScan, setLastScan] = useState('');
  const [buffer, setBuffer] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [manualValue, setManualValue] = useState('');

  const scanInputRef = useRef(null);
  const html5QrRef = useRef(null);
  const startTimerRef = useRef(null);
  const mountedRef = useRef(true);
  const bufferRef = useRef('');
  const idleTimerRef = useRef(null);
  const lastHandledRef = useRef({ text: '', time: 0 });
  const onScanRef = useRef(onScan);
  const rawId = useId();
  const regionId = `ecom-qr-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  const keepFocus = useCallback(() => {
    window.setTimeout(() => {
      const el = scanInputRef.current;
      if (!el || !mountedRef.current) return;
      const active = document.activeElement;
      const interactingElsewhere =
        !!active &&
        active !== el &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT' ||
          active.tagName === 'BUTTON' ||
          active.tagName === 'A' ||
          active.isContentEditable ||
          !!active.closest?.('button, select, a, [role="dialog"], [role="listbox"], [role="menu"]'));
      if (interactingElsewhere) return;
      el.focus({ preventScroll: true });
    }, 0);
  }, []);

  const emit = useCallback((raw) => {
    const value = (raw || '').trim();
    if (!value) return;
    const now = Date.now();
    const last = lastHandledRef.current;
    if (last.text === value && now - last.time < DUPLICATE_WINDOW_MS) return;
    lastHandledRef.current = { text: value, time: now };
    setLastScan(value);
    onScanRef.current(value);
  }, []);

  const processBuffer = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    const raw = bufferRef.current;
    bufferRef.current = '';
    setBuffer('');
    emit(raw);
  }, [emit]);

  const handleBufferChange = (e) => {
    const value = e.target.value;
    bufferRef.current = value;
    setBuffer(value);
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(processBuffer, SCAN_IDLE_MS);
  };

  const handleBufferKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      processBuffer();
    }
  };

  const stopCamera = useCallback(async () => {
    if (startTimerRef.current) {
      clearTimeout(startTimerRef.current);
      startTimerRef.current = null;
    }
    const scanner = html5QrRef.current;
    html5QrRef.current = null;
    if (scanner) {
      try {
        if (scanner.isScanning) await scanner.stop();
        scanner.clear();
      } catch {
        // ignore stop errors
      }
    }
  }, []);

  const openCamera = () => {
    setCameraError('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera unavailable. Open over HTTPS or use manual entry.');
      return;
    }
    setCameraStarting(true);
    setCameraOpen(true);

    startTimerRef.current = setTimeout(async () => {
      startTimerRef.current = null;
      if (!mountedRef.current) return;
      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        if (!mountedRef.current) return;
        const scanner = new Html5Qrcode(regionId);
        html5QrRef.current = scanner;
        const config = { fps: 10, qrbox: { width: 220, height: 220 }, aspectRatio: 1.0 };

        const onDecoded = (decodedText) => {
          if (!mountedRef.current) return;
          stopCamera().finally(() => {
            if (mountedRef.current) {
              setCameraOpen(false);
              setCameraStarting(false);
            }
            emit(decodedText);
            keepFocus();
          });
        };

        try {
          await scanner.start({ facingMode: 'environment' }, config, onDecoded, () => {});
        } catch (primaryErr) {
          if (!mountedRef.current || html5QrRef.current !== scanner) return;
          const cameras = await Html5Qrcode.getCameras();
          if (!mountedRef.current || html5QrRef.current !== scanner) return;
          if (!cameras || cameras.length === 0) throw primaryErr;
          const backCam =
            cameras.find((c) => /back|rear|environment/i.test(c.label)) ||
            cameras[cameras.length - 1];
          await scanner.start(backCam.id, config, onDecoded, () => {});
        }

        if (!mountedRef.current || html5QrRef.current !== scanner) {
          try {
            if (scanner.isScanning) await scanner.stop();
            scanner.clear();
          } catch {
            // ignore cleanup errors
          }
          return;
        }

        const container = document.getElementById(regionId);
        const video = container?.querySelector('video');
        if (video) {
          video.setAttribute('playsinline', 'true');
          video.muted = true;
        }
        if (mountedRef.current) setCameraStarting(false);
      } catch (err) {
        await stopCamera();
        if (!mountedRef.current) return;
        setCameraStarting(false);
        setCameraOpen(false);
        const msg = err?.message || '';
        if (/NotAllowedError|Permission/i.test(msg)) {
          setCameraError('Camera permission denied. Allow access or use scanner.');
        } else {
          setCameraError('Camera unavailable. Use hardware scanner or manual entry.');
        }
        keepFocus();
      }
    }, 120);
  };

  const closeCamera = () => {
    stopCamera();
    setCameraOpen(false);
    setCameraStarting(false);
    keepFocus();
  };

  const submitManual = (e) => {
    if (e) e.preventDefault();
    const value = manualValue.trim();
    if (!value) return;
    setManualValue('');
    setManualOpen(false);
    emit(value);
    keepFocus();
  };

  useEffect(() => {
    mountedRef.current = true;
    keepFocus();
    return () => {
      mountedRef.current = false;
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      stopCamera();
    };
  }, [keepFocus, stopCamera]);

  return (
    <div className="space-y-3" onClick={keepFocus}>
      <input
        ref={scanInputRef}
        type="text"
        value={buffer}
        onChange={handleBufferChange}
        onKeyDown={handleBufferKeyDown}
        onBlur={keepFocus}
        inputMode="none"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        aria-label="Scanner input"
        className="absolute w-px h-px opacity-0 pointer-events-none"
      />

      {cameraOpen ? (
        <div className="relative rounded-2xl overflow-hidden bg-black border border-[#1e293b] min-h-[260px] sm:min-h-[280px]">
          <div id={regionId} className="w-full max-w-full overflow-hidden" />
          {cameraStarting && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/80">
              <Loader2 className="w-8 h-8 text-cyan-400 animate-spin" />
            </div>
          )}
          <button
            type="button"
            onClick={closeCamera}
            className="absolute top-2 right-2 z-10 min-h-[40px] px-3 py-2 rounded-lg bg-[#111827]/90 border border-[#1e293b] text-white text-xs font-medium flex items-center gap-1 hover:bg-[#1e293b]"
          >
            <X className="w-4 h-4" />
            Close
          </button>
        </div>
      ) : (
        <div className="bg-[#111827] border border-[#1e293b] rounded-2xl p-5 sm:p-6 text-center">
          <div className="w-14 h-14 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center mx-auto mb-3">
            <ScanLine className="w-7 h-7 text-cyan-400" />
          </div>
          <p className="text-sm font-medium text-slate-100">{readyText}</p>
          <div className="mt-4 pt-3 border-t border-[#1e293b]">
            <p className="text-xs text-slate-400">Last scanned</p>
            <p className="text-sm font-semibold text-white break-all mt-0.5 font-mono">
              {lastScan || '—'}
            </p>
          </div>
        </div>
      )}

      {cameraError && (
        <p className="text-xs text-amber-400 text-center">{cameraError}</p>
      )}

      {!cameraOpen && (
        <button
          type="button"
          onClick={openCamera}
          className="w-full min-h-[48px] bg-[#131926] border border-[#1e293b] text-slate-100 hover:bg-[#1e2740] font-semibold py-3 rounded-xl flex items-center justify-center gap-2 active:scale-[0.98] transition text-sm"
        >
          <Camera className="w-4 h-4 text-cyan-400" />
          Camera Scanner
        </button>
      )}

      {!cameraOpen &&
        (manualOpen ? (
          <form onSubmit={submitManual} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={manualValue}
              onChange={(e) => setManualValue(e.target.value)}
              placeholder={manualPlaceholder}
              autoComplete="off"
              autoFocus
              className="w-full sm:flex-1 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0a0e17] border border-[#1e293b] text-slate-100 placeholder:text-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
            />
            <div className="flex gap-2 shrink-0">
              <button
                type="submit"
                disabled={!manualValue.trim()}
                className="flex-1 sm:flex-none min-h-[44px] px-4 rounded-xl bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-semibold text-sm disabled:opacity-50 transition"
              >
                Submit
              </button>
              <button
                type="button"
                onClick={() => {
                  setManualOpen(false);
                  setManualValue('');
                  keepFocus();
                }}
                aria-label="Cancel manual entry"
                className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-[#131926] border border-[#1e293b] text-slate-300 hover:text-white text-sm flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setManualOpen(true)}
            className="w-full min-h-[44px] text-slate-400 hover:text-slate-200 font-medium py-2.5 flex items-center justify-center gap-1.5 text-sm transition"
          >
            <Keyboard className="w-4 h-4" />
            {manualLabel}
          </button>
        ))}
    </div>
  );
}
