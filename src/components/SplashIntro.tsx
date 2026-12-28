import { useEffect, useRef, useState } from 'react';

interface SplashIntroProps {
  muted: boolean;
  onComplete: () => void;
}

export function SplashIntro({ muted, onComplete }: SplashIntroProps) {
  const [currentVideo, setCurrentVideo] = useState<1 | 2>(1);
  const [isFadingOut, setIsFadingOut] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const videoSrc = currentVideo === 1 ? './assets/intro1.mp4' : './assets/intro2.mp4';

  const finishSplash = () => {
    if (isFadingOut) return;
    setIsFadingOut(true);
    window.setTimeout(() => {
      onComplete();
    }, 500); // Matches 0.5s CSS transition
  };

  const handleAdvance = () => {
    if (isFadingOut) return;
    if (currentVideo === 1) {
      setCurrentVideo(2);
      const v = videoRef.current;
      if (v) {
        v.src = './assets/intro2.mp4';
        v.muted = muted && hasInteracted ? false : muted;
        v.play().catch((err) => {
          console.warn('Intro 2 autoplay blocked or error:', err);
          finishSplash();
        });
      }
    } else {
      finishSplash();
    }
  };

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = true; // Start muted for policy compliance
    v.play().catch((err) => {
      console.warn('Intro 1 playback error:', err);
      if (currentVideo === 1) {
        setCurrentVideo(2);
        v.src = './assets/intro2.mp4';
        v.play().catch(() => finishSplash());
      } else {
        finishSplash();
      }
    });
  }, [currentVideo]);

  const handleUserInteraction = () => {
    if (!hasInteracted) {
      setHasInteracted(true);
    }
    const v = videoRef.current;
    if (v && !muted) {
      v.muted = false;
    }
    handleAdvance();
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        e.preventDefault();
        handleUserInteraction();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentVideo, isFadingOut, muted, hasInteracted]);

  return (
    <div
      role="region"
      aria-label="Splash Video Intro"
      onClick={handleUserInteraction}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black cursor-pointer select-none"
      style={{
        opacity: isFadingOut ? 0 : 1,
        transition: 'opacity 500ms ease-out',
      }}
    >
      <video
        ref={videoRef}
        src={videoSrc}
        playsInline
        preload="auto"
        muted={hasInteracted ? muted : true}
        className="h-full w-full object-contain sm:object-cover bg-black"
        onEnded={handleAdvance}
        onError={(e) => {
          console.warn(`Video ${currentVideo} error:`, e);
          handleAdvance();
        }}
      />

      <div className="pointer-events-none absolute bottom-6 right-6 z-10 rounded-lg bg-black/40 px-3 py-1.5 font-sans text-xs font-medium tracking-wide text-amber-200/60 backdrop-blur-xs">
        Tap to skip
      </div>
    </div>
  );
}
