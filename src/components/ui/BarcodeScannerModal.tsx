import React, { useEffect, useRef, useState } from 'react';
import { Camera, ScanLine } from 'lucide-react';
import { Modal } from './Modal';

export function BarcodeScannerModal({
  open,
  onClose,
  onDetected,
  title = 'مسح الباركود / السيريال',
}: {
  open: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
  title?: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'active' | 'unsupported' | 'denied'>('idle');

  useEffect(() => {
    if (!open) return;
    let active = true;
    let timer: number | undefined;

    async function startCamera() {
      const hasDetector = typeof window !== 'undefined' && 'BarcodeDetector' in window;
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraStatus('unsupported');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraStatus(hasDetector ? 'active' : 'unsupported');

        if (hasDetector && videoRef.current) {
          const DetectorClass = (window as unknown as { BarcodeDetector: new (opts: { formats: string[] }) => { detect: (el: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
          const detector = new DetectorClass({
            formats: ['code_128', 'ean_13', 'ean_8', 'qr_code', 'code_39', 'upc_a'],
          });
          const loop = async () => {
            if (!active || !videoRef.current) return;
            try {
              const results = await detector.detect(videoRef.current);
              if (results.length > 0 && results[0].rawValue) {
                onDetected(results[0].rawValue.trim());
                onClose();
                return;
              }
            } catch {
              // ignore frame errors
            }
            timer = window.setTimeout(loop, 350);
          };
          loop();
        }
      } catch {
        if (active) setCameraStatus('denied');
      }
    }

    startCamera();

    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      setCameraStatus('idle');
    };
  }, [open, onClose, onDetected]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualCode.trim();
    if (!cleaned) return;
    onDetected(cleaned);
    setManualCode('');
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={title} subtitle="استخدم الكاميرا أو قارئ الباركود اللاسلكي أو أدخل الكود يدوياً">
      <div className="space-y-4">
        <div className="relative flex h-56 w-full items-center justify-center overflow-hidden rounded-[6px] border border-[#DCE2E8] bg-[#16202A]">
          <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
          {cameraStatus === 'active' && (
            <div className="pointer-events-none absolute inset-6 rounded-[6px] border-2 border-[#E8F0F8]/80 flex items-center justify-center">
              <div className="h-0.5 w-full bg-[#4DA3FF]/80" />
            </div>
          )}
          {cameraStatus !== 'active' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#16202A]/90 px-4 text-center text-white">
              <Camera className="h-8 w-8 mb-2 opacity-70" />
              <p className="text-[13px] font-medium">
                {cameraStatus === 'denied'
                  ? 'تم رفض إذن الكاميرا. استخدم الإدخال اليدوي أو قارئ الباركود بالأسفل.'
                  : 'المسح التلقائي بالكاميرا غير متاح في هذا المتصفح. يمكنك استخدام قارئ الباركود USB/Bluetooth أو الكتابة.'}
              </p>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <div className="relative flex-1">
            <ScanLine className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A6875]" />
            <input
              type="text"
              autoFocus
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="امسح أو اكتب الباركود / IMEI / السيريال..."
              className="h-9 w-full rounded-[4px] border border-[#DCE2E8] bg-white ps-9 pe-3 text-[13px] focus:border-[#17548C] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="h-9 rounded-[4px] bg-[#17548C] px-4 text-[13px] font-semibold text-white hover:bg-[#123F69] transition"
          >
            إدخال
          </button>
        </form>
      </div>
    </Modal>
  );
}
