import { Home, RotateCcw } from 'lucide-react';
import type { RunSummary } from '../game/types';

interface GameOverModalProps {
  summary: RunSummary;
  onRestart: () => void;
  onQuitToTitle: () => void;
}

export function GameOverModal({ summary, onRestart, onQuitToTitle }: GameOverModalProps) {
  return (
    <div
      className="safe-modal-pad fixed inset-0 z-30 flex items-center justify-center"
      style={{ backgroundColor: 'rgba(12, 8, 5, 0.68)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="gameover-title"
    >
      <div
        className="canyon-scroll max-h-full w-full max-w-md overflow-y-auto rounded-2xl border p-4 shadow-2xl sm:p-6 [@media(max-height:520px)]:p-4"
        style={{
          backgroundColor: 'rgba(24, 17, 12, 0.95)',
          borderColor: 'rgba(255, 224, 184, 0.22)',
        }}
      >
        <div className="border-b border-amber-100/12 pb-3 sm:pb-4">
          <div className="text-[11px] font-medium text-amber-300 sm:text-xs">
            {summary.isNewBest ? 'New Personal Best' : 'Run Complete'}
          </div>
          <h2 id="gameover-title" className="font-display mt-0.5 text-[clamp(1.35rem,4vw,1.875rem)] font-bold tracking-tight text-amber-50 sm:mt-1">
            Out of Armor
          </h2>
        </div>

        <div className="mt-3.5 grid grid-cols-2 gap-3 sm:mt-5 sm:gap-4">
          <div>
            <div className="text-[11px] text-amber-100/65 sm:text-xs">Distance</div>
            <div className="font-display tabular-nums text-[clamp(1.1rem,3.6vw,1.5rem)] font-bold text-amber-50">
              {summary.distance.toLocaleString()} m
            </div>
            <div className="text-[10px] tabular-nums text-amber-200/55 sm:text-[11px]">
              Best {summary.bestDistance.toLocaleString()} m
            </div>
          </div>
          <div>
            <div className="text-[11px] text-amber-100/65 sm:text-xs">Score</div>
            <div className="font-display tabular-nums text-[clamp(1.1rem,3.6vw,1.5rem)] font-bold text-amber-400">
              {summary.score.toLocaleString()}
            </div>
            <div className="text-[10px] tabular-nums text-amber-200/55 sm:text-[11px]">
              Best {summary.bestScore.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-amber-100/65 sm:text-xs">Top Speed</div>
            <div className="font-display tabular-nums text-[clamp(1rem,3vw,1.25rem)] font-semibold text-amber-50">
              {summary.topSpeedKmh} km/h
            </div>
          </div>
          <div>
            <div className="text-[11px] text-amber-100/65 sm:text-xs">Overtakes · Air</div>
            <div className="font-display tabular-nums text-[clamp(1rem,3vw,1.25rem)] font-semibold text-amber-50">
              {summary.overtakes} · {summary.airTime}s
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:mt-6 sm:gap-2.5 [@media(max-height:460px)]:grid [@media(max-height:460px)]:grid-cols-2">
          <button
            type="button"
            onClick={onRestart}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-amber-500 font-display text-sm font-bold tracking-wide text-stone-950 transition-colors hover:bg-amber-400 active:scale-[0.98] sm:h-12 sm:text-base"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Race Again</span>
          </button>
          <button
            type="button"
            onClick={onQuitToTitle}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border text-xs font-semibold text-amber-50 transition-colors hover:border-amber-300/60 hover:bg-white/10 sm:h-11 sm:text-sm"
            style={{
              backgroundColor: 'rgba(255, 255, 255, 0.05)',
              borderColor: 'rgba(255, 224, 184, 0.18)',
            }}
          >
            <Home className="h-4 w-4" />
            <span>Title Screen</span>
          </button>
        </div>
      </div>
    </div>
  );
}
