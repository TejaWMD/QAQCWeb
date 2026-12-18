import React, { useEffect, useId, useRef, useState } from 'react';
import type { Html5Qrcode } from 'html5-qrcode';
import { Button } from '@/components/ui/button';
import { Camera, CameraOff } from 'lucide-react';

export function CameraQRScanner({ onDecode }: { onDecode: (decodedText: string) => void }) {
  const [active, setActive] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const startTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const decodedOnceRef = useRef(false);
  const onDecodeRef = useRef(onDecode);
  onDecodeRef.current = onDecode;
  const rawId = useId();
  const regionId = `camera-qr-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const stopScanner = async () => {
    if (startTimerRef.current) {
      clearTimeout(startTimerRef.current);
      startTimerRef.current = null;
    }
    try {
      if (scannerRef.current && scannerRef.current.isScanning) {
        await scannerRef.current.stop();
      }
      scannerRef.current?.clear();
    } catch {
      // ignore stop errors
    } finally {
      scannerRef.current = null;
      if (mountedRef.current) setActive(false);
    }
  };

  const startScanner = async () => {
    setErrMsg('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setErrMsg('Camera unavailable. Open over HTTPS and allow access.');
      return;
    }

    decodedOnceRef.current = false;
    setActive(true);
    startTimerRef.current = setTimeout(async () => {
      startTimerRef.current = null;
      if (!mountedRef.current) return;
      try {
        const { Html5Qrcode: Html5QrcodeLib } = await import('html5-qrcode');
        if (!mountedRef.current) return;
        const html5Qr = new Html5QrcodeLib(regionId);
        scannerRef.current = html5Qr;
        const config = {
          fps: 10,
          qrbox: { width: 220, height: 220 },
          aspectRatio: 1.0,
        };

        const handleSuccess = (decodedText: string) => {
          if (decodedOnceRef.current) return;
          decodedOnceRef.current = true;
          onDecodeRef.current(decodedText);
          stopScanner();
        };

        try {
          await html5Qr.start({ facingMode: 'environment' }, config, handleSuccess, () => {});
        } catch (primaryErr) {
          if (!mountedRef.current || scannerRef.current !== html5Qr) return;
          // Fallback for devices where facingMode: 'environment' is overconstrained
          const cameras = await Html5QrcodeLib.getCameras();
          if (!mountedRef.current || scannerRef.current !== html5Qr) return;
          if (!cameras || cameras.length === 0) {
            throw primaryErr;
          }
          const backCam =
            cameras.find((c) => /back|rear|environment/i.test(c.label)) ||
            cameras[cameras.length - 1];
          await html5Qr.start(backCam.id, config, handleSuccess, () => {});
        }

        if (!mountedRef.current || scannerRef.current !== html5Qr) {
          try {
            if (html5Qr.isScanning) await html5Qr.stop();
            html5Qr.clear();
          } catch {
            // ignore cleanup errors
          }
          return;
        }

        // Ensure iOS Safari / PWA plays video inline without going fullscreen
        const container = document.getElementById(regionId);
        const video = container?.querySelector('video');
        if (video) {
          video.setAttribute('playsinline', 'true');
          video.muted = true;
        }
      } catch (err: any) {
        const msg = err?.message || String(err || '');
        if (/NotAllowedError|Permission/i.test(msg)) {
          setErrMsg('Camera permission denied. Allow access in browser settings.');
        } else if (/NotFoundError|Requested device not found/i.test(msg)) {
          setErrMsg('No camera found.');
        } else {
          setErrMsg(msg || 'Camera unavailable or permission denied.');
        }
        setActive(false);
      }
    }, 120);
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopScanner();
    };
  }, []);

  return (
    <div className="space-y-2.5">
      {!active ? (
        <Button type="button" variant="outline" onClick={startScanner} className="w-full sm:w-auto min-h-[44px]">
          <Camera className="w-4 h-4 mr-1.5" /> Scan with Camera
        </Button>
      ) : (
        <div className="space-y-2.5">
          <div id={regionId} className="w-full max-w-sm mx-auto sm:mx-0 rounded-lg overflow-hidden border bg-black" />
          <Button type="button" variant="secondary" onClick={stopScanner} className="w-full sm:w-auto min-h-[44px]">
            <CameraOff className="w-4 h-4 mr-1.5" /> Stop Camera
          </Button>
        </div>
      )}
      {errMsg && <p className="text-xs text-rose-600">{errMsg}</p>}
    </div>
  );
}
