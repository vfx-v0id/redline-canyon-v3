import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstalled, isIOS, canInstallPrompt, promptInstall } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || (!canInstallPrompt && !isIOS)) {
    return null;
  }

  const handleClick = async () => {
    if (canInstallPrompt) {
      await promptInstall();
      return;
    }
    if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label="Install app for fullscreen landscape launch"
        title="Install App (Fullscreen Landscape)"
        className="rally-btn-secondary flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl focus-visible:outline-2 focus-visible:outline-amber-400 sm:h-11 sm:w-auto sm:px-3.5 [@media(max-height:520px)]:h-9 [@media(max-height:520px)]:w-9 [@media(max-height:520px)]:px-0"
      >
        <Download className="h-4 w-4 text-amber-300 sm:h-4 sm:w-4" />
        <span className="hidden font-display text-xs font-bold tracking-wide text-amber-50 sm:inline [@media(max-height:520px)]:hidden">
          Install
        </span>
      </button>

      {showIOSGuide && (
        <div
          className="safe-modal-pad fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-heading"
        >
          <div
            className="w-full max-w-sm rounded-2xl border p-5 shadow-[0_24px_70px_rgba(0,0,0,0.75)]"
            style={{
              backgroundColor: 'rgba(18, 12, 8, 0.96)',
              borderColor: 'rgba(255, 224, 184, 0.28)',
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <h2
                id="ios-install-heading"
                className="font-display text-lg font-bold tracking-tight text-amber-50"
              >
                Install Redline Canyon
              </h2>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Close install guide"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-amber-200/20 text-amber-100/80 hover:border-amber-300/60 hover:text-amber-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-amber-100/80">
              Launch straight into full-screen landscape from your Home Screen:
            </p>
            <ol className="mt-3 space-y-2 text-xs text-amber-50/90">
              <li className="flex items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-[11px] font-bold text-amber-300">
                  1
                </span>
                <span>
                  Tap the <Share className="inline h-3.5 w-3.5 text-amber-300" /> Share button in
                  Safari.
                </span>
              </li>
              <li className="flex items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-[11px] font-bold text-amber-300">
                  2
                </span>
                <span>Choose &ldquo;Add to Home Screen&rdquo; and tap Add.</span>
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="rally-btn-primary mt-4 h-10 w-full cursor-pointer rounded-xl font-display text-sm font-bold tracking-wide"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
}
