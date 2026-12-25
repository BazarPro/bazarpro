import { cn } from '../../lib/utils';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BarcodeDetector as ZXingBarcodeDetector } from 'barcode-detector/ponyfill';
import zxingWasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { Camera, CameraOff, Flashlight, FlashlightOff, RefreshCw } from 'lucide-react';
import { Button } from './button';
import i18n from '../../i18n';
import { preloadLater } from '../../lib/lazyPage';

// The decoder ships with the app instead of loading from a CDN: works offline and in the app
async function loadDecoder() {
  const decoder = await import('barcode-detector/ponyfill');
  decoder.prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) =>
        path.endsWith('.wasm') ? zxingWasmUrl : prefix + path,
    },
  });
  return decoder;
}
preloadLater(loadDecoder);

type Detector = Pick<ZXingBarcodeDetector, 'detect'>;

/** Pause between two reads, so a phone does not run hot at the cash desk */
const SCAN_INTERVAL_MS = 80;

/**
 * The browser's own detector where it reads QR codes (Chrome on Android uses the
 * system's), else ZXing-C++ as WebAssembly. Both read the whole camera frame.
 */
async function createDetector(): Promise<Detector> {
  const Native = (
    globalThis as {
      BarcodeDetector?: typeof ZXingBarcodeDetector;
    }
  ).BarcodeDetector;
  try {
    if (Native && (await Native.getSupportedFormats()).includes('qr_code')) {
      return new Native({ formats: ['qr_code'] });
    }
  } catch {
    // Some browsers have the API without a working implementation
  }
  const { BarcodeDetector } = await loadDecoder();
  return new BarcodeDetector({ formats: ['qr_code'] });
}

type TorchCapabilities = MediaTrackCapabilities & { torch?: boolean };

interface QRCodeScannerProps {
  onScanSuccess: (decodedText: string) => void;
  /** Less high on phones, when something else needs the room */
  compact?: boolean;
  /** Fills what is around it on phones (dialog on the desktop) */
  fullOnPhones?: boolean;
  active?: boolean;
  /** The line below the picture, when something else does not take its place */
  hint?: boolean | string;
}

/** What keeps the camera from starting, in the words of the texts. */
function failureOf(error: unknown): 'none' | 'denied' | 'busy' | 'other' {
  // Without https there is no camera at all
  if (!navigator.mediaDevices?.getUserMedia) return 'none';
  switch ((error as { name?: string } | null)?.name) {
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'none';
    case 'NotAllowedError':
    case 'SecurityError':
      return 'denied';
    case 'NotReadableError':
    case 'AbortError':
      return 'busy';
    default:
      return 'other';
  }
}

export function QRCodeScanner({
  onScanSuccess,
  active = true,
  compact,
  fullOnPhones,
  hint = true,
}: QRCodeScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onScanRef = useRef(onScanSuccess);
  const [state, setState] = useState<'starting' | 'scanning' | 'failed'>('starting');
  const [failure, setFailure] = useState<ReturnType<typeof failureOf>>('other');
  const [track, setTrack] = useState<MediaStreamTrack | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    onScanRef.current = onScanSuccess;
  }, [onScanSuccess]);

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const scan = async (detector: Detector, video: HTMLVideoElement) => {
      if (stopped) return;
      if (video.readyState >= video.HAVE_ENOUGH_DATA) {
        try {
          for (const code of await detector.detect(video)) {
            if (code.rawValue) onScanRef.current(code.rawValue);
          }
        } catch {
          // A frame that could not be read; the next one will do
        }
      }
      timer = setTimeout(() => void scan(detector, video), SCAN_INTERVAL_MS);
    };

    const start = async () => {
      setState('starting');
      try {
        const [detector, media] = await Promise.all([
          createDetector(),
          navigator.mediaDevices.getUserMedia({
            audio: false,
            // Small labels need resolution; the browser takes what the camera has
            video: {
              facingMode: 'environment',
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
          }),
        ]);
        stream = media;
        const video = videoRef.current;
        if (stopped || !video) {
          media.getTracks().forEach((t) => t.stop());
          return;
        }
        const [videoTrack] = media.getVideoTracks();
        await videoTrack
          .applyConstraints({
            advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
          })
          .catch(() => {});
        video.srcObject = media;
        await video.play();
        setTrack(videoTrack);
        setState('scanning');
        void scan(detector, video);
      } catch (err) {
        console.error('Failed to start scanner:', err);
        if (stopped) return;
        setFailure(failureOf(err));
        setState('failed');
      }
    };

    // Dialogs open with an animation; the camera starts once the video element is there
    const delay = setTimeout(() => void start(), 300);
    return () => {
      stopped = true;
      clearTimeout(delay);
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      setTrack(null);
      setTorchOn(false);
    };
  }, [active, attempt]);

  const hasTorch = !!(track?.getCapabilities?.() as TorchCapabilities | undefined)?.torch;

  const toggleTorch = useCallback(async () => {
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorchOn(next);
    } catch {
      // Torch not available after all
    }
  }, [track, torchOn]);

  return (
    <div
      className={cn(
        'flex flex-col items-center w-full',
        fullOnPhones && 'max-lg:absolute max-lg:inset-0'
      )}
    >
      <div
        className={cn(
          'w-full max-w-sm bg-black rounded-lg overflow-hidden border-2 border-primary/20 shadow-inner relative',
          compact
            ? 'aspect-video max-lg:max-h-[max(7.5rem,20svh)] max-lg:max-w-none lg:aspect-square'
            : 'aspect-square',
          fullOnPhones &&
            'max-lg:aspect-auto max-lg:h-full max-lg:max-w-none max-lg:rounded-none max-lg:border-0'
        )}
      >
        <video
          ref={videoRef}
          className="w-full h-full object-cover"
          playsInline
          muted
          aria-label={i18n.t('scanner.title', { ns: 'organizer' })}
        />

        {state === 'starting' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-muted-foreground bg-muted z-10">
            <Camera className="h-12 w-12 mb-2 animate-pulse text-primary/40" />
            <p className="text-sm">{i18n.t('scanner.cameraStarting', { ns: 'organizer' })}</p>
          </div>
        )}

        {state === 'failed' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-muted z-20">
            <CameraOff className="h-12 w-12 mb-4 text-destructive" />
            <p className="text-sm font-medium text-destructive mb-4">
              {i18n.t(`scanner.cameraFailed.${failure}`, { ns: 'organizer' })}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAttempt((n) => n + 1)}
              className="gap-2"
            >
              <RefreshCw className="h-4 w-4" />
              {i18n.t('scanner.retry', { ns: 'organizer' })}
            </Button>
          </div>
        )}

        {state === 'scanning' && (
          <>
            {/* Guide only: the whole frame is read */}
            <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
              <div
                className={cn(
                  'aspect-square border-2 border-white/70 rounded-lg shadow-[0_0_0_999px_rgba(0,0,0,0.25)]',
                  // The flat picture on phones is less high than 3/5 of its width
                  compact ? 'h-4/5 lg:h-3/5' : 'w-3/5'
                )}
              />
            </div>
            {hasTorch && (
              <Button
                type="button"
                variant="secondary"
                size="icon"
                className={cn(
                  'absolute bottom-3 right-3 z-10 rounded-full',
                  // Above the card of a scanned item
                  fullOnPhones &&
                    'max-lg:bottom-auto max-lg:top-[calc(4.5rem+env(safe-area-inset-top))]'
                )}
                onClick={() => void toggleTorch()}
                aria-pressed={torchOn}
                aria-label={i18n.t(torchOn ? 'scanner.torchOff' : 'scanner.torchOn', {
                  ns: 'organizer',
                })}
              >
                {torchOn ? (
                  <FlashlightOff className="h-4 w-4" />
                ) : (
                  <Flashlight className="h-4 w-4" />
                )}
              </Button>
            )}
          </>
        )}
      </div>
      {hint && state !== 'failed' && (
        <p
          className={cn(
            'text-xs text-muted-foreground mt-4 text-center px-4',
            fullOnPhones &&
              'max-lg:absolute max-lg:inset-x-0 max-lg:bottom-[calc(4.5rem+env(safe-area-inset-bottom))] max-lg:mt-0 max-lg:text-white max-lg:drop-shadow'
          )}
        >
          {typeof hint === 'string' ? hint : i18n.t('scanner.hint', { ns: 'organizer' })}
        </p>
      )}
    </div>
  );
}
