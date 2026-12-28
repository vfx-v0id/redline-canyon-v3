import { useEffect } from 'react';
import {
  Compass,
  Droplets,
  Flame,
  Maximize2,
  Mountain,
  Users,
  X,
} from 'lucide-react';
import {
  FREE_ROAM_LANDMARKS,
  FREE_ROAM_RADIUS,
  OASIS_COVE,
  OASIS_POOL,
  STONE_BRIDGE,
  type FreeRoamLandmark,
} from '../game/freeRoamWorld';

interface OtherPlayerMapInfo {
  id: string;
  username: string;
  x: number;
  z: number;
}

interface MinimapProps {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  otherPlayers?: OtherPlayerMapInfo[];
  isMobile: boolean;
  isEnlarged: boolean;
  onToggleEnlarge: () => void;
}

export function Minimap({
  playerX,
  playerZ,
  playerYaw,
  otherPlayers = [],
  isMobile,
  isEnlarged,
  onToggleEnlarge,
}: MinimapProps) {
  // Listen for M key to toggle enlarged map
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyM') {
        onToggleEnlarge();
      } else if (e.code === 'Escape' && isEnlarged) {
        onToggleEnlarge();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isEnlarged, onToggleEnlarge]);

  // World to SVG map coordinate transform
  // World space is centered at (0, 0), radius 1450m
  // SVG viewBox is 0 0 300 300 (center at 150, 150, radius 132)
  const mapCenter = 150;
  const mapRadius = 132;
  const worldScale = mapRadius / FREE_ROAM_RADIUS;

  const toMapX = (wx: number) => mapCenter + wx * worldScale;
  const toMapY = (wz: number) => mapCenter + wz * worldScale;

  const playerMapX = toMapX(playerX);
  const playerMapY = toMapY(playerZ);
  // Heading rotation: in Three.js, player yaw 0 faces -Z (North), rotating clockwise
  const playerRotDeg = (-playerYaw * 180) / Math.PI;

  const getLandmarkIcon = (icon: FreeRoamLandmark['icon']) => {
    switch (icon) {
      case 'flame':
        return <Flame className="h-3 w-3 text-red-400" />;
      case 'droplets':
        return <Droplets className="h-3 w-3 text-cyan-400" />;
      case 'mountain':
      default:
        return <Mountain className="h-3 w-3 text-amber-400" />;
    }
  };

  return (
    <>
      {/* 1. Live Circular Corner Minimap (Top-Left of Screen) */}
      <div
        data-testid="free-roam-minimap"
        className="safe-minimap-pos pointer-events-auto fixed z-30 select-none"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onToggleEnlarge}
          aria-label={isEnlarged ? 'Close full map' : 'Open full map'}
          title="Click or press M to enlarge map"
          className="group relative flex h-[clamp(5.75rem,18dvh,9rem)] w-[clamp(5.75rem,18dvh,9rem)] cursor-pointer flex-col items-center justify-center rounded-full border-2 border-sky-300/55 bg-[#101620]/90 p-1 shadow-[0_8px_24px_rgba(0,0,0,0.65)] transition-all hover:scale-105 hover:border-amber-300 active:scale-95"
        >
          {/* Compass Rose Ring */}
          <svg
            viewBox="0 0 300 300"
            className="h-full w-full overflow-visible"
            aria-hidden="true"
          >
            <defs>
              {/* Radial gradient for sectors */}
              <radialGradient id="minimap-bg" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#1e1610" />
                <stop offset="70%" stopColor="#150e09" />
                <stop offset="100%" stopColor="#0b0704" />
              </radialGradient>
              {/* Sector 2: Volcanic Biome Gradient (North-East) */}
              <radialGradient id="volcano-glow" cx="72%" cy="28%" r="40%">
                <stop offset="0%" stopColor="rgba(239, 68, 68, 0.45)" />
                <stop offset="50%" stopColor="rgba(185, 28, 28, 0.22)" />
                <stop offset="100%" stopColor="rgba(20, 12, 8, 0)" />
              </radialGradient>
              {/* Sector 3: Oasis Gradient (South-East) */}
              <radialGradient id="oasis-glow" cx="68%" cy="70%" r="35%">
                <stop offset="0%" stopColor="rgba(6, 182, 212, 0.45)" />
                <stop offset="55%" stopColor="rgba(16, 185, 129, 0.20)" />
                <stop offset="100%" stopColor="rgba(20, 12, 8, 0)" />
              </radialGradient>
            </defs>

            {/* Circular Map Body */}
            <circle
              cx={mapCenter}
              cy={mapCenter}
              r={mapRadius}
              fill="url(#minimap-bg)"
            />
            {/* Sector Glows */}
            <circle
              cx={mapCenter}
              cy={mapCenter}
              r={mapRadius}
              fill="url(#volcano-glow)"
            />
            <circle
              cx={mapCenter}
              cy={mapCenter}
              r={mapRadius}
              fill="url(#oasis-glow)"
            />

            {/* Grid & Contour Rings */}
            <circle
              cx={mapCenter}
              cy={mapCenter}
              r={mapRadius * 0.33}
              fill="none"
              stroke="rgba(245, 158, 11, 0.12)"
              strokeWidth="1.2"
              strokeDasharray="4 3"
            />
            <circle
              cx={mapCenter}
              cy={mapCenter}
              r={mapRadius * 0.66}
              fill="none"
              stroke="rgba(245, 158, 11, 0.14)"
              strokeWidth="1.2"
              strokeDasharray="4 3"
            />

            {/* Outer Circular Boundary Wall Ring */}
            <circle
              cx={mapCenter}
              cy={mapCenter}
              r={mapRadius}
              fill="none"
              stroke="#f59e0b"
              strokeWidth="2.4"
              strokeDasharray="6 4"
            />

            {/* Unified Oasis Pool + Narrow Cove (no outflow river or cavern) */}
            <g opacity="0.9">
              <circle
                cx={toMapX(OASIS_POOL.x)}
                cy={toMapY(OASIS_POOL.z)}
                r={OASIS_POOL.radius * worldScale}
                fill="#0891b2"
                stroke="#38bdf8"
                strokeWidth="0.9"
              />
              <line
                x1={toMapX(478)}
                y1={toMapY(492)}
                x2={toMapX(392)}
                y2={toMapY(434)}
                stroke="#0891b2"
                strokeWidth={29 * worldScale}
                strokeLinecap="round"
              />
              <circle
                cx={toMapX(OASIS_COVE.x)}
                cy={toMapY(OASIS_COVE.z)}
                r={OASIS_COVE.radius * worldScale}
                fill="#0891b2"
                stroke="#38bdf8"
                strokeWidth="0.9"
              />
            </g>

            {/* Three Major Open-World Landmarks */}
            {FREE_ROAM_LANDMARKS.map((lm) => {
              const lx = toMapX(lm.x);
              const ly = toMapY(lm.z);
              return (
                <g key={lm.id} transform={`translate(${lx}, ${ly})`}>
                  <circle
                    r="8"
                    fill={lm.color}
                    fillOpacity="0.25"
                    stroke={lm.color}
                    strokeWidth="1.5"
                  />
                  <circle r="3.2" fill={lm.color} />
                </g>
              );
            })}

            {/* Other Remote Players in Multiplayer Free Roam */}
            {otherPlayers.map((op) => {
              const ox = toMapX(op.x);
              const oy = toMapY(op.z);
              return (
                <g key={op.id} transform={`translate(${ox}, ${oy})`}>
                  <circle r="4.5" fill="#38bdf8" stroke="#ffffff" strokeWidth="1.2" />
                </g>
              );
            })}

            {/* Player Real-Time Position Arrow & Heading Indicator */}
            <g transform={`translate(${playerMapX}, ${playerMapY}) rotate(${playerRotDeg})`}>
              {/* Radar pulse ring */}
              <circle r="7.5" fill="none" stroke="#facc15" strokeWidth="1.2" opacity="0.6" />
              {/* Heading arrow */}
              <path
                d="M 0 -8 L 5 5 L 0 2 L -5 5 Z"
                fill="#facc15"
                stroke="#18181b"
                strokeWidth="1.4"
              />
            </g>

            {/* Cardinal Directions */}
            <text x="150" y="16" fill="#facc15" fontSize="12" fontWeight="bold" textAnchor="middle">
              N
            </text>
            <text x="290" y="154" fill="#fbbf24" fontSize="10" fontWeight="bold" textAnchor="middle">
              E
            </text>
            <text x="150" y="292" fill="#fbbf24" fontSize="10" fontWeight="bold" textAnchor="middle">
              S
            </text>
            <text x="10" y="154" fill="#fbbf24" fontSize="10" fontWeight="bold" textAnchor="middle">
              W
            </text>
          </svg>

          {/* Enlarge Hint Badge */}
          <div className="absolute -bottom-2 flex items-center gap-1 rounded-full border border-amber-400/35 bg-[#120c08] px-2 py-0.5 text-[9px] font-bold tracking-wider text-amber-200 uppercase shadow-xs">
            <Maximize2 className="h-2.5 w-2.5 text-amber-400" />
            <span>{isMobile ? 'Tap Map' : 'Map (M)'}</span>
          </div>
        </button>
      </div>

      {/* 2. Enlarged Full-Map Overlay Modal */}
      {isEnlarged && (
        <div
          data-testid="enlarged-full-map-overlay"
          className="safe-modal-pad pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) onToggleEnlarge();
          }}
        >
          <div
            className="canyon-scroll relative flex max-h-full w-full max-w-2xl flex-col overflow-y-auto rounded-3xl border border-amber-400/35 bg-[#140d08]/96 p-4 shadow-[0_32px_96px_rgba(0,0,0,0.85)] sm:p-6"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-amber-200/15 pb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-400/35 bg-emerald-500/15 text-emerald-300">
                  <Compass className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="font-display text-xl font-bold tracking-tight text-amber-50 sm:text-2xl">
                    Free Roam Open World
                  </h2>
                  <p className="text-xs text-amber-100/70">
                    3,000m × 3,000m Desert Sandbox · Bounded Exploration
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onToggleEnlarge}
                aria-label="Close full map"
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-amber-200/20 bg-black/40 text-amber-100/80 transition-colors hover:border-amber-300 hover:text-amber-50 active:scale-95"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Large Topographic Map Display */}
            <div className="relative mt-4 flex items-center justify-center overflow-hidden rounded-2xl border border-amber-400/20 bg-[#0c0704] p-3 sm:p-5">
              <svg
                viewBox="0 0 300 300"
                className="h-[min(16rem,46dvh)] w-[min(16rem,46dvh)] overflow-visible sm:h-[min(20rem,52dvh)] sm:w-[min(20rem,52dvh)]"
                aria-label="Enlarged open world map"
              >
                {/* Outer Map Disc */}
                <circle cx={mapCenter} cy={mapCenter} r={mapRadius} fill="url(#minimap-bg)" />
                <circle cx={mapCenter} cy={mapCenter} r={mapRadius} fill="url(#volcano-glow)" />
                <circle cx={mapCenter} cy={mapCenter} r={mapRadius} fill="url(#oasis-glow)" />

                {/* Radar Grid Circles */}
                <circle
                  cx={mapCenter}
                  cy={mapCenter}
                  r={mapRadius * 0.33}
                  fill="none"
                  stroke="rgba(245, 158, 11, 0.16)"
                  strokeWidth="1.2"
                  strokeDasharray="4 3"
                />
                <circle
                  cx={mapCenter}
                  cy={mapCenter}
                  r={mapRadius * 0.66}
                  fill="none"
                  stroke="rgba(245, 158, 11, 0.18)"
                  strokeWidth="1.2"
                  strokeDasharray="4 3"
                />
                <circle
                  cx={mapCenter}
                  cy={mapCenter}
                  r={mapRadius}
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth="2.8"
                />

                {/* Unified Oasis Pool + Narrow Cove */}
                <g opacity="0.92">
                  <circle
                    cx={toMapX(OASIS_POOL.x)}
                    cy={toMapY(OASIS_POOL.z)}
                    r={OASIS_POOL.radius * worldScale}
                    fill="#0891b2"
                    stroke="#38bdf8"
                    strokeWidth="1.2"
                  />
                  <line
                    x1={toMapX(478)}
                    y1={toMapY(492)}
                    x2={toMapX(392)}
                    y2={toMapY(434)}
                    stroke="#0891b2"
                    strokeWidth={29 * worldScale}
                    strokeLinecap="round"
                  />
                  <circle
                    cx={toMapX(OASIS_COVE.x)}
                    cy={toMapY(OASIS_COVE.z)}
                    r={OASIS_COVE.radius * worldScale}
                    fill="#0891b2"
                    stroke="#38bdf8"
                    strokeWidth="1.2"
                  />
                </g>

                {/* Arched Stone Bridge spanning perpendicular across the narrow cove waist */}
                <g
                  transform={`translate(${toMapX(STONE_BRIDGE.x)}, ${toMapY(STONE_BRIDGE.z)}) rotate(${(-STONE_BRIDGE.yaw * 180) / Math.PI})`}
                >
                  <line
                    x1={-(STONE_BRIDGE.length * worldScale) * 0.52}
                    y1={0}
                    x2={(STONE_BRIDGE.length * worldScale) * 0.52}
                    y2={0}
                    stroke="#d6b48a"
                    strokeWidth={Math.max(3.6, STONE_BRIDGE.width * worldScale * 0.85)}
                    strokeLinecap="round"
                  />
                </g>

                {/* Landmarks Markers & Text Labels */}
                {FREE_ROAM_LANDMARKS.map((lm) => {
                  const lx = toMapX(lm.x);
                  const ly = toMapY(lm.z);
                  return (
                    <g key={lm.id} transform={`translate(${lx}, ${ly})`}>
                      <circle
                        r="11"
                        fill={lm.color}
                        fillOpacity="0.25"
                        stroke={lm.color}
                        strokeWidth="2"
                      />
                      <circle r="4" fill={lm.color} />
                      <text
                        x="0"
                        y="18"
                        fill="#fef3c7"
                        fontSize="9"
                        fontWeight="bold"
                        textAnchor="middle"
                        stroke="#000"
                        strokeWidth="2"
                        paintOrder="stroke"
                      >
                        {lm.shortName}
                      </text>
                    </g>
                  );
                })}

                {/* Other Remote Players in Multiplayer Free Roam */}
                {otherPlayers.map((op) => {
                  const ox = toMapX(op.x);
                  const oy = toMapY(op.z);
                  return (
                    <g key={op.id} transform={`translate(${ox}, ${oy})`}>
                      <circle r="6" fill="#38bdf8" stroke="#ffffff" strokeWidth="1.5" />
                      <text
                        x="0"
                        y="-9"
                        fill="#e0f2fe"
                        fontSize="8"
                        fontWeight="bold"
                        textAnchor="middle"
                        stroke="#000"
                        strokeWidth="2"
                        paintOrder="stroke"
                      >
                        {op.username}
                      </text>
                    </g>
                  );
                })}

                {/* Player Live Arrow */}
                <g transform={`translate(${playerMapX}, ${playerMapY}) rotate(${playerRotDeg})`}>
                  <circle r="9" fill="none" stroke="#facc15" strokeWidth="1.6" />
                  <path
                    d="M 0 -11 L 6 6 L 0 2 L -6 6 Z"
                    fill="#facc15"
                    stroke="#18181b"
                    strokeWidth="1.6"
                  />
                </g>

                {/* Cardinal Markers */}
                <text x="150" y="16" fill="#facc15" fontSize="13" fontWeight="bold" textAnchor="middle">
                  N
                </text>
                <text x="290" y="154" fill="#fbbf24" fontSize="11" fontWeight="bold" textAnchor="middle">
                  E
                </text>
                <text x="150" y="292" fill="#fbbf24" fontSize="11" fontWeight="bold" textAnchor="middle">
                  S
                </text>
                <text x="10" y="154" fill="#fbbf24" fontSize="11" fontWeight="bold" textAnchor="middle">
                  W
                </text>
              </svg>
            </div>

            {/* Three Sector Guides and Legend */}
            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {FREE_ROAM_LANDMARKS.map((lm) => (
                <div
                  key={lm.id}
                  className="rounded-xl border p-2.5 sm:p-3"
                  style={{
                    backgroundColor: 'rgba(255, 255, 255, 0.03)',
                    borderColor: 'rgba(255, 224, 184, 0.16)',
                  }}
                >
                  <div className="flex items-center gap-2">
                    <div
                      className="flex h-6 w-6 items-center justify-center rounded-lg"
                      style={{ backgroundColor: `${lm.color}22` }}
                    >
                      {getLandmarkIcon(lm.icon)}
                    </div>
                    <span className="font-display text-xs font-bold text-amber-100">
                      {lm.shortName}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-amber-100/70">{lm.desc}</p>
                </div>
              ))}
            </div>

            {/* Telemetry info & other players count */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-200/80 border-t border-amber-200/10 pt-3">
              <div className="font-mono tabular-nums">
                Position: X: {Math.round(playerX)}m · Z: {Math.round(playerZ)}m · Radius: {FREE_ROAM_RADIUS}m
              </div>
              {otherPlayers.length > 0 && (
                <div className="flex items-center gap-1.5 text-sky-300">
                  <Users className="h-3.5 w-3.5" />
                  <span>{otherPlayers.length} other player{otherPlayers.length > 1 ? 's' : ''} in room</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
