export type RampContactKind = 'none' | 'center' | 'edge-left' | 'edge-right';

export interface RampContactResult {
  kind: RampContactKind;
  /**
   * Sign for rotation.z in right-handed YXZ space (+X right, +Y up, +Z backward):
   * - +1 rolls counter-clockwise (right wheels lifted UP on ramp, left wheels underside)
   * - -1 rolls clockwise (left wheels lifted UP on ramp, right wheels underside)
   * - 0 for no roll / centered jump
   */
  rollDir: -1 | 0 | 1;
  /** Longitudinal progress from ramp mouth (0) to crest lip (1). */
  t: number;
  /** Deck height offset above the road at progress t. */
  deckOffsetY: number;
  /** True when the vehicle is far enough up the ramp to launch cleanly. */
  shouldLaunch: boolean;
}

export interface RampInteractionInput {
  playerZ: number;
  playerOffsetX: number;
  vehicleHalfWidth: number;
  rampZ: number;
  rampOffsetX: number;
  rampHalfWidth: number;
  rampHalfLength: number;
  rampHeight: number;
  /** Set to false for two-wheeled vehicles (bikes) so edge hits jump normally without barrel rolls. */
  allowBarrelRoll?: boolean;
}

/**
 * Classifies how the player's vehicle interacts with a jump ramp:
 * - 'center': all four wheels comfortably on the ramp deck (or any hit when allowBarrelRoll is false) -> normal straight jump
 * - 'edge-left': car straddles the ramp's left edge (right wheels on ramp, left on road) -> barrel roll (+1)
 * - 'edge-right': car straddles the ramp's right edge (left wheels on ramp, right on road) -> barrel roll (-1)
 * - 'none': vehicle is outside the ramp footprint
 */
export function evaluateRampInteraction(input: RampInteractionInput): RampContactResult {
  const {
    playerZ,
    playerOffsetX,
    vehicleHalfWidth,
    rampZ,
    rampOffsetX,
    rampHalfWidth,
    rampHalfLength,
    rampHeight,
    allowBarrelRoll = true,
  } = input;

  const noneResult: RampContactResult = {
    kind: 'none',
    rollDir: 0,
    t: 0,
    deckOffsetY: 0,
    shouldLaunch: false,
  };

  if (Math.abs(rampZ - playerZ) >= rampHalfLength) {
    return noneResult;
  }

  const dx = playerOffsetX - rampOffsetX;
  const absDx = Math.abs(dx);

  // Inner margin prevents brushing 10cm past the side rail from triggering an accidental flip
  const outerMissThreshold = rampHalfWidth + vehicleHalfWidth - 0.14;
  if (absDx >= outerMissThreshold) {
    return noneResult;
  }

  // Progress from ramp entry mouth (rampZ + rampHalfLength) to launch lip (rampZ - rampHalfLength)
  const rawT = (rampZ + rampHalfLength - playerZ) / (rampHalfLength * 2);
  const t = Math.max(0, Math.min(1, rawT));
  const deckOffsetY = t * rampHeight;

  // Center threshold: both left and right wheels rest comfortably inside the ramp deck
  const centerThreshold = Math.max(0.2, rampHalfWidth - vehicleHalfWidth + 0.1);
  if (!allowBarrelRoll || absDx <= centerThreshold) {
    return {
      kind: 'center',
      rollDir: 0,
      t,
      deckOffsetY,
      // Keep classic straight-jump launch point (upper half of ramp)
      shouldLaunch: playerZ < rampZ - 0.2,
    };
  }

  // Straddling an edge: inner wheels ride up the ramp, outer wheels remain on the road beside it
  if (dx < 0) {
    // Left edge of ramp: right (+X) wheels on ramp -> launch right side up -> roll CCW (+1)
    return {
      kind: 'edge-left',
      rollDir: 1,
      t,
      deckOffsetY,
      // Edge launches slightly earlier once ramp-side wheels climb onto the wedge
      shouldLaunch: playerZ < rampZ + 0.55,
    };
  }

  // Right edge of ramp: left (-X) wheels on ramp -> launch left side up -> roll CW (-1)
  return {
    kind: 'edge-right',
    rollDir: -1,
    t,
    deckOffsetY,
    shouldLaunch: playerZ < rampZ + 0.55,
  };
}

/**
 * Computes ballistic flight time from initial upward velocity, starting height above ground,
 * and gravity magnitude so a barrel roll completes cleanly just before wheels touch down.
 */
export function computeBarrelRollFlightDuration(
  initialVelY: number,
  heightAboveGround: number,
  gravity = 32.0
): number {
  const g = Math.max(1, gravity);
  const h = Math.max(0, heightAboveGround);
  const vy = Math.max(0, initialVelY);
  const totalTime = (vy + Math.sqrt(vy * vy + 2 * g * h)) / g;
  // Finish the full 360° roll at ~88% of flight time so the suspension settles flat just before touchdown
  return Math.max(0.58, totalTime * 0.88);
}

/**
 * Computes the continuous barrel roll angle (rad) from startAngle to rollDir * 2*PI.
 * Uses a smooth monotonic cosine ease so liftoff feels punchy, apex sits cleanly upside-down,
 * and landing finishes flat on all four wheels.
 */
export function computeBarrelRollAngle(
  startAngle: number,
  rollDir: -1 | 1,
  progress: number
): number {
  const u = Math.max(0, Math.min(1, progress));
  const eased = 0.5 - 0.5 * Math.cos(u * Math.PI);
  const targetAngle = rollDir * Math.PI * 2;
  return startAngle + (targetAngle - startAngle) * eased;
}

/**
 * Computes local (X, Y) shift for a root transform whose origin sits between the tires (y = 0)
 * so the vehicle rolls cleanly around its center of mass mid-air (never dipping its roof underground)
 * or around its planted road-side wheels while still climbing the ramp edge pre-launch.
 */
export function computeRollPivotOffset(params: {
  angle: number;
  pivotY: number;
  rollDir: -1 | 0 | 1;
  halfWidth: number;
  isPreLaunch: boolean;
  /** 0 = planted-wheel pivot (just leaving ramp), 1 = airborne center-of-mass pivot. */
  airBlend?: number;
}): { shiftX: number; shiftY: number } {
  const { angle, pivotY, rollDir, halfWidth, isPreLaunch, airBlend = 1 } = params;
  if (Math.abs(angle) < 1e-5) {
    return { shiftX: 0, shiftY: 0 };
  }

  // Center-of-mass pivot: keeps local point (0, pivotY, 0) fixed under Rz(angle)
  const comX = pivotY * Math.sin(angle);
  const comY = pivotY * (1 - Math.cos(angle));

  if (rollDir === 0 || (!isPreLaunch && airBlend >= 1)) {
    return { shiftX: comX, shiftY: comY };
  }

  // Grounded outer-wheel pivot: keeps low wheels at (-rollDir * halfWidth, 0, 0) fixed under Rz(angle)
  const px = -rollDir * halfWidth;
  const wheelX = px * (1 - Math.cos(angle));
  const wheelY = -px * Math.sin(angle);

  if (isPreLaunch) {
    return { shiftX: wheelX, shiftY: wheelY };
  }

  const b = Math.max(0, Math.min(1, airBlend));
  return {
    shiftX: wheelX + (comX - wheelX) * b,
    shiftY: wheelY + (comY - wheelY) * b,
  };
}
