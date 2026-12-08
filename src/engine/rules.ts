import { BalanceConfig, DEFAULT_BALANCE_CONFIG } from '../config/balanceConfig';
import {
  chebyshevDist,
  coordKey,
  DIAGONAL_DIRS,
  EIGHT_DIRS,
  euclideanDistSq,
  isValidCoord,
  KNIGHT_OFFSETS,
  opponentOf,
  ORTHOGONAL_DIRS,
  sameCoord,
} from './coords';
import { getEligibleBankers } from './economy';
import {
  Coord,
  GameSnapshot,
  BehemothSweepDirection,
  HOLY_PIECES,
  Piece,
  PieceType,
  PlayerAction,
  PlayerId,
} from './types';

export interface MoveTarget {
  coord: Coord;
  isCapture: boolean;
  targetPieceId?: string;
}

export interface SniperRayInfo {
  dir: Coord;
  squares: Coord[];
  firstBlocker: Piece | null;
}

export function buildPieceMap(pieces: readonly Piece[]): Map<string, Piece> {
  const map = new Map<string, Piece>();
  for (const p of pieces) {
    map.set(coordKey(p.pos), p);
  }
  return map;
}

export function isPieceExhausted(piece: Piece): boolean {
  return piece.statusEffects.includes('EXHAUSTED');
}

export function isKingShocked(pieces: readonly Piece[], owner: PlayerId): boolean {
  const king = pieces.find((p) => p.owner === owner && p.type === 'KING');
  return king ? king.statusEffects.includes('SHOCKED') : false;
}

export function isAegisActive(pieces: readonly Piece[], aegis: Piece): boolean {
  if (aegis.type !== 'AEGIS') return false;
  return pieces.some((p) => p.owner === aegis.owner && p.type === 'KING');
}

export function isSquareProtectedByAegis(
  pieces: readonly Piece[],
  coord: Coord,
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): boolean {
  for (const p of pieces) {
    if (p.type === 'AEGIS' && isAegisActive(pieces, p)) {
      if (chebyshevDist(p.pos, coord) <= config.aegisProtectionRadius) {
        return true;
      }
    }
  }
  return false;
}

export function getAegisProtectedSquares(
  pieces: readonly Piece[],
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): Coord[] {
  const seen = new Set<string>();
  const result: Coord[] = [];
  for (const p of pieces) {
    if (p.type === 'AEGIS' && isAegisActive(pieces, p)) {
      const r = config.aegisProtectionRadius;
      for (let dc = -r; dc <= r; dc++) {
        for (let dr = -r; dr <= r; dr++) {
          const sq = { col: p.pos.col + dc, row: p.pos.row + dr };
          if (!isValidCoord(sq)) continue;
          const k = coordKey(sq);
          if (!seen.has(k)) {
            seen.add(k);
            result.push(sq);
          }
        }
      }
    }
  }
  return result;
}

function addRayMoves(
  piece: Piece,
  pieceMap: Map<string, Piece>,
  dirs: readonly Coord[],
  maxSteps: number,
  canCapture: boolean,
  forbidHolyCapture: boolean,
  out: MoveTarget[]
): void {
  for (const dir of dirs) {
    for (let step = 1; step <= maxSteps; step++) {
      const next = {
        col: piece.pos.col + dir.col * step,
        row: piece.pos.row + dir.row * step,
      };
      if (!isValidCoord(next)) break;
      const occupant = pieceMap.get(coordKey(next));
      if (!occupant) {
        out.push({ coord: next, isCapture: false });
      } else {
        if (
          canCapture &&
          occupant.owner !== piece.owner &&
          (!forbidHolyCapture || !HOLY_PIECES.has(occupant.type))
        ) {
          out.push({ coord: next, isCapture: true, targetPieceId: occupant.id });
        }
        break;
      }
    }
  }
}

export function getSniperZoneSquares(origin: Coord): Coord[] {
  const squares: Coord[] = [];
  // Four 3x3 rectangular zones (up, down, right, left) with each zone's center square removed:
  // Upward center: (0, +2), Downward center: (0, -2), Rightward center: (+2, 0), Leftward center: (-2, 0)
  // Forms inverted-L hollow 3x3 patterns (8 squares per zone = 32 total).
  const zones: Array<{
    dcRange: [number, number];
    drRange: [number, number];
    hole: Coord;
  }> = [
    { dcRange: [-1, 1], drRange: [1, 3], hole: { col: 0, row: 2 } },
    { dcRange: [-1, 1], drRange: [-3, -1], hole: { col: 0, row: -2 } },
    { dcRange: [1, 3], drRange: [-1, 1], hole: { col: 2, row: 0 } },
    { dcRange: [-3, -1], drRange: [-1, 1], hole: { col: -2, row: 0 } },
  ];

  for (const z of zones) {
    for (let dc = z.dcRange[0]; dc <= z.dcRange[1]; dc++) {
      for (let dr = z.drRange[0]; dr <= z.drRange[1]; dr++) {
        if (dc === z.hole.col && dr === z.hole.row) continue;
        const sq = { col: origin.col + dc, row: origin.row + dr };
        if (isValidCoord(sq)) {
          squares.push(sq);
        }
      }
    }
  }
  return squares;
}

export function getBankerMoves(
  piece: Piece,
  pieceMap: Map<string, Piece>,
  config: BalanceConfig,
  forbidHolyCapture: boolean
): MoveTarget[] {
  const seen = new Set<string>();
  const out: MoveTarget[] = [];

  // Unlimited diagonal
  const diagMoves: MoveTarget[] = [];
  addRayMoves(piece, pieceMap, DIAGONAL_DIRS, 24, true, forbidHolyCapture, diagMoves);
  for (const m of diagMoves) {
    seen.add(coordKey(m.coord));
    out.push(m);
  }

  // Local neighborhood (Chebyshev <= bankerLocalRadius)
  const rad = config.bankerLocalRadius;
  for (let dc = -rad; dc <= rad; dc++) {
    for (let dr = -rad; dr <= rad; dr++) {
      if (dc === 0 && dr === 0) continue;
      const sq = { col: piece.pos.col + dc, row: piece.pos.row + dr };
      if (!isValidCoord(sq)) continue;
      const key = coordKey(sq);
      if (seen.has(key)) continue;
      const occupant = pieceMap.get(key);
      if (!occupant) {
        seen.add(key);
        out.push({ coord: sq, isCapture: false });
      } else if (
        occupant.owner !== piece.owner &&
        (!forbidHolyCapture || !HOLY_PIECES.has(occupant.type))
      ) {
        seen.add(key);
        out.push({ coord: sq, isCapture: true, targetPieceId: occupant.id });
      }
    }
  }

  return out;
}

function getMovesByPattern(
  piece: Piece,
  patternType: PieceType,
  pieceMap: Map<string, Piece>,
  config: BalanceConfig,
  isMimicCopy: boolean
): MoveTarget[] {
  const out: MoveTarget[] = [];
  const forbidHoly = isMimicCopy || patternType === 'SABOTEUR' || patternType === 'MIMIC';

  switch (patternType) {
    case 'KING': {
      addRayMoves(piece, pieceMap, EIGHT_DIRS, 1, true, forbidHoly, out);
      break;
    }
    case 'QUEEN': {
      addRayMoves(piece, pieceMap, EIGHT_DIRS, 24, true, forbidHoly, out);
      break;
    }
    case 'ROOK': {
      addRayMoves(piece, pieceMap, ORTHOGONAL_DIRS, 24, true, forbidHoly, out);
      break;
    }
    case 'BISHOP': {
      addRayMoves(piece, pieceMap, DIAGONAL_DIRS, 24, true, forbidHoly, out);
      break;
    }
    case 'KNIGHT': {
      for (const off of KNIGHT_OFFSETS) {
        const next = { col: piece.pos.col + off.col, row: piece.pos.row + off.row };
        if (!isValidCoord(next)) continue;
        const occupant = pieceMap.get(coordKey(next));
        if (!occupant) {
          out.push({ coord: next, isCapture: false });
        } else if (
          occupant.owner !== piece.owner &&
          (!forbidHoly || !HOLY_PIECES.has(occupant.type))
        ) {
          out.push({ coord: next, isCapture: true, targetPieceId: occupant.id });
        }
      }
      break;
    }
    case 'PAWN': {
      const forward = piece.owner === 'P1' ? 1 : -1;
      const startRow = piece.owner === 'P1' ? 1 : 22;

      const oneStep = { col: piece.pos.col, row: piece.pos.row + forward };
      if (isValidCoord(oneStep) && !pieceMap.has(coordKey(oneStep))) {
        out.push({ coord: oneStep, isCapture: false });

        if (piece.pos.row === startRow && !piece.hasMoved) {
          const twoStep = { col: piece.pos.col, row: piece.pos.row + forward * 2 };
          if (isValidCoord(twoStep) && !pieceMap.has(coordKey(twoStep))) {
            out.push({ coord: twoStep, isCapture: false });
          }
        }
      }

      for (const dc of [-1, 1]) {
        const capSq = { col: piece.pos.col + dc, row: piece.pos.row + forward };
        if (!isValidCoord(capSq)) continue;
        const occupant = pieceMap.get(coordKey(capSq));
        if (
          occupant &&
          occupant.owner !== piece.owner &&
          (!forbidHoly || !HOLY_PIECES.has(occupant.type))
        ) {
          out.push({ coord: capSq, isCapture: true, targetPieceId: occupant.id });
        }
      }
      break;
    }
    case 'BANKER': {
      return getBankerMoves(piece, pieceMap, config, forbidHoly);
    }
    case 'AEGIS':
    case 'TELEPORTER':
    case 'GAMBLER':
    case 'MIMIC': {
      addRayMoves(piece, pieceMap, EIGHT_DIRS, 1, true, forbidHoly, out);
      break;
    }
    case 'LAWYER':
    case 'WIZARD': {
      addRayMoves(piece, pieceMap, EIGHT_DIRS, 2, true, forbidHoly, out);
      break;
    }
    case 'SABOTEUR': {
      // 1-2 orthogonal without jumping; cannot normally capture King or Queen
      addRayMoves(piece, pieceMap, ORTHOGONAL_DIRS, 2, true, true, out);
      break;
    }
    case 'NINJA': {
      // Up to 8 diagonal squares, CAN jump over friendly and enemy pieces, never eliminates intermediate
      for (const dir of DIAGONAL_DIRS) {
        for (let step = 1; step <= config.ninjaMaxRange; step++) {
          const next = {
            col: piece.pos.col + dir.col * step,
            row: piece.pos.row + dir.row * step,
          };
          if (!isValidCoord(next)) break;
          const occupant = pieceMap.get(coordKey(next));
          if (!occupant) {
            out.push({ coord: next, isCapture: false });
          } else if (
            occupant.owner !== piece.owner &&
            (!forbidHoly || !HOLY_PIECES.has(occupant.type))
          ) {
            out.push({ coord: next, isCapture: true, targetPieceId: occupant.id });
          }
          // Ninja jumps over intermediate pieces regardless of ownership
        }
      }
      break;
    }
    case 'SNIPER': {
      const canCaptureOnMove = isMimicCopy ? true : config.sniperMoveCanCapture;
      for (const sq of getSniperZoneSquares(piece.pos)) {
        const occupant = pieceMap.get(coordKey(sq));
        if (!occupant) {
          out.push({ coord: sq, isCapture: false });
        } else if (
          canCaptureOnMove &&
          occupant.owner !== piece.owner &&
          (!forbidHoly || !HOLY_PIECES.has(occupant.type))
        ) {
          out.push({ coord: sq, isCapture: true, targetPieceId: occupant.id });
        }
      }
      break;
    }
    case 'NUKE': {
      // 1 square orthogonal; cannot capture through normal movement (unless Mimic copied it)
      const canCapture = isMimicCopy;
      addRayMoves(piece, pieceMap, ORTHOGONAL_DIRS, 1, canCapture, forbidHoly, out);
      break;
    }
    case 'BEHEMOTH': {
      if (isMimicCopy) {
        // Mimic copies base Behemoth movement (1 sq 8-dir, able to capture non-Holy)
        addRayMoves(piece, pieceMap, EIGHT_DIRS, 1, true, true, out);
      } else if (piece.behemothPhase === 'AWAKENED') {
        addRayMoves(piece, pieceMap, EIGHT_DIRS, 2, true, false, out);
      } else {
        // EGGS phase: 1 sq 8-dir, cannot capture
        addRayMoves(piece, pieceMap, EIGHT_DIRS, 1, false, false, out);
      }
      break;
    }
  }

  return out;
}

export function getPseudoLegalMoves(
  piece: Piece,
  pieces: readonly Piece[],
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): MoveTarget[] {
  if (isPieceExhausted(piece)) return [];
  const pieceMap = buildPieceMap(pieces);

  if (piece.type === 'MIMIC') {
    const pattern = piece.mimicMoveset ?? 'MIMIC';
    const isCopied = pattern !== 'MIMIC';
    return getMovesByPattern(piece, pattern, pieceMap, config, isCopied);
  }

  return getMovesByPattern(piece, piece.type, pieceMap, config, false);
}

function simulateMovePieces(
  pieces: readonly Piece[],
  moverId: string,
  to: Coord
): Piece[] {
  const out: Piece[] = [];
  for (const p of pieces) {
    if (p.id === moverId) {
      out.push({ ...p, pos: { ...to } });
    } else if (!sameCoord(p.pos, to)) {
      out.push(p);
    }
  }
  return out;
}

function simulateRemovePieces(
  pieces: readonly Piece[],
  removedIds: ReadonlySet<string>
): Piece[] {
  return pieces.filter((p) => !removedIds.has(p.id));
}

function simulatePlaceBlocker(
  pieces: readonly Piece[],
  owner: PlayerId,
  pos: Coord
): Piece[] {
  return [
    ...pieces,
    {
      id: '__sim_blocker__',
      owner,
      type: 'PAWN',
      pos: { ...pos },
      kills: 0,
      statusEffects: [],
    },
  ];
}

export function isKingInCheck(
  stateOrPieces: Pick<GameSnapshot, 'pieces'> | readonly Piece[],
  player: PlayerId,
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): boolean {
  const pieces = Array.isArray(stateOrPieces)
    ? stateOrPieces
    : (stateOrPieces as Pick<GameSnapshot, 'pieces'>).pieces;
  const king = pieces.find((p) => p.owner === player && p.type === 'KING');
  if (!king) return false;

  const enemy = opponentOf(player);
  for (const attacker of pieces) {
    if (attacker.owner !== enemy || isPieceExhausted(attacker)) continue;
    const moves = getPseudoLegalMoves(attacker, pieces, config);
    if (moves.some((m) => m.isCapture && m.targetPieceId === king.id)) {
      return true;
    }
    if (attacker.type === 'SNIPER') {
      const rays = getSniperLoSRays(attacker, pieces, config);
      if (rays.some((r) => r.firstBlocker?.id === king.id)) {
        return true;
      }
    }
  }
  return false;
}

export function getLegalMoves(
  piece: Piece,
  pieces: readonly Piece[],
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): MoveTarget[] {
  const pseudo = getPseudoLegalMoves(piece, pieces, config);
  const pieceMap = buildPieceMap(pieces);

  return pseudo.filter((m) => {
    const occupant = pieceMap.get(coordKey(m.coord));
    if (occupant && occupant.type === 'KING') return false;
    const sim = simulateMovePieces(pieces, piece.id, m.coord);
    return !isKingInCheck(sim, piece.owner, config);
  });
}

export function getSniperLoSRays(
  sniper: Piece,
  pieces: readonly Piece[],
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): SniperRayInfo[] {
  if (sniper.type !== 'SNIPER') return [];
  const pieceMap = buildPieceMap(pieces);
  const rays: SniperRayInfo[] = [];

  for (const dir of EIGHT_DIRS) {
    const squares: Coord[] = [];
    let firstBlocker: Piece | null = null;
    for (let step = 1; step <= config.sniperMaxRange; step++) {
      const sq = {
        col: sniper.pos.col + dir.col * step,
        row: sniper.pos.row + dir.row * step,
      };
      if (!isValidCoord(sq)) break;
      squares.push(sq);
      const occupant = pieceMap.get(coordKey(sq));
      if (occupant) {
        firstBlocker = occupant;
        break;
      }
    }
    rays.push({ dir, squares, firstBlocker });
  }

  return rays;
}

export function getSniperShootTargets(
  sniper: Piece,
  pieces: readonly Piece[],
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): Piece[] {
  if (sniper.type !== 'SNIPER' || isPieceExhausted(sniper)) return [];
  const rays = getSniperLoSRays(sniper, pieces, config);
  const targets: Piece[] = [];
  for (const r of rays) {
    const blocker = r.firstBlocker;
    if (!blocker || blocker.type === 'KING') continue;
    const sim = simulateRemovePieces(pieces, new Set([blocker.id]));
    if (!isKingInCheck(sim, sniper.owner, config)) {
      targets.push(blocker);
    }
  }
  return targets;
}

export function findTeleporterLandingSquare(
  pieces: readonly Piece[],
  teleporterPos: Coord,
  kingOwner: PlayerId
): Coord | null {
  const pieceMap = buildPieceMap(pieces);
  const candidates: Coord[] = [];

  for (let col = 0; col < 24; col++) {
    for (let row = 0; row < 24; row++) {
      const c = { col, row };
      if (sameCoord(c, teleporterPos)) continue;
      if (!pieceMap.has(coordKey(c))) {
        candidates.push(c);
      }
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const eucDiff = euclideanDistSq(a, teleporterPos) - euclideanDistSq(b, teleporterPos);
    if (eucDiff !== 0) return eucDiff;
    const chebDiff = chebyshevDist(a, teleporterPos) - chebyshevDist(b, teleporterPos);
    if (chebDiff !== 0) return chebDiff;
    // Home-side tie breaker: P1 prefers lower row, P2 prefers higher row
    const rowDiff = kingOwner === 'P1' ? a.row - b.row : b.row - a.row;
    if (rowDiff !== 0) return rowDiff;
    return a.col - b.col;
  });

  return candidates[0];
}

export function canUseTeleporterExtraction(
  teleporter: Piece,
  pieces: readonly Piece[],
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): { eligible: boolean; reason?: string; landing?: Coord } {
  if (teleporter.type !== 'TELEPORTER') {
    return { eligible: false, reason: 'Piece is not a Teleporter.' };
  }
  if (isPieceExhausted(teleporter)) {
    return { eligible: false, reason: 'Teleporter is Exhausted.' };
  }
  const king = pieces.find((p) => p.owner === teleporter.owner && p.type === 'KING');
  if (!king) {
    return { eligible: false, reason: 'Allied King is not on the board.' };
  }
  if (king.statusEffects.includes('SHOCKED')) {
    return { eligible: false, reason: 'King is SHOCKED and cannot use Teleporter this turn.' };
  }
  if (chebyshevDist(teleporter.pos, king.pos) > 1) {
    return {
      eligible: false,
      reason: 'Teleporter must be adjacent (1 square) to the allied King for Emergency Extraction.',
    };
  }
  const landing = findTeleporterLandingSquare(pieces, teleporter.pos, teleporter.owner);
  if (!landing) {
    return { eligible: false, reason: 'No empty square available around Teleporter.' };
  }
  const sim = simulateMovePieces(pieces, king.id, landing);
  if (isKingInCheck(sim, teleporter.owner, config)) {
    return {
      eligible: false,
      reason: 'Nearest Teleporter landing square leaves King in Check.',
      landing,
    };
  }
  return { eligible: true, landing };
}

export function getWizardReviveSquares(
  wizard: Piece,
  pieces: readonly Piece[],
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): Coord[] {
  if (wizard.type !== 'WIZARD') return [];
  const pieceMap = buildPieceMap(pieces);
  const squares: Coord[] = [];
  for (const dir of EIGHT_DIRS) {
    const sq = { col: wizard.pos.col + dir.col, row: wizard.pos.row + dir.row };
    if (isValidCoord(sq) && !pieceMap.has(coordKey(sq))) {
      const sim = simulatePlaceBlocker(pieces, wizard.owner, sq);
      if (!isKingInCheck(sim, wizard.owner, config)) {
        squares.push(sq);
      }
    }
  }
  return squares;
}

export function getEligibleRevivePieces(
  owner: PlayerId,
  graveyard: readonly Piece[]
): Piece[] {
  return graveyard.filter((p) => p.owner === owner && !HOLY_PIECES.has(p.type));
}

export function canWizardRevive(
  wizard: Piece,
  pieces: readonly Piece[],
  graveyard: readonly Piece[],
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): { eligible: boolean; reason?: string } {
  if (wizard.type !== 'WIZARD') {
    return { eligible: false, reason: 'Piece is not a Wizard.' };
  }
  if (isPieceExhausted(wizard)) {
    return { eligible: false, reason: 'Wizard is Exhausted.' };
  }
  if (wizard.kills < config.wizardMinKills) {
    return {
      eligible: false,
      reason: `Wizard needs ${config.wizardMinKills} kills (has ${wizard.kills}).`,
    };
  }
  const bankers = getEligibleBankers(pieces, wizard.owner, config.wizardNecromancyCost);
  if (bankers.length === 0) {
    return {
      eligible: false,
      reason: `Requires a Banker with at least ${config.wizardNecromancyCost} coins.`,
    };
  }
  const deadEligible = getEligibleRevivePieces(wizard.owner, graveyard);
  if (deadEligible.length === 0) {
    return { eligible: false, reason: 'No eligible dead allied non-Holy pieces to revive.' };
  }
  const emptySquares = getWizardReviveSquares(wizard, pieces, config);
  if (emptySquares.length === 0) {
    return {
      eligible: false,
      reason: 'No empty adjacent square resolves King Check or is available.',
    };
  }
  return { eligible: true };
}

export function canNukeResolveCheck(
  nuke: Piece,
  pieces: readonly Piece[],
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): boolean {
  if (nuke.type !== 'NUKE' || isPieceExhausted(nuke)) return false;
  const blastSet = new Set(
    getNuclearBlastAffectedSquares(nuke.pos, config).map(coordKey)
  );
  const removedIds = new Set<string>();
  for (const target of pieces) {
    if (!blastSet.has(coordKey(target.pos))) continue;
    if (target.id === nuke.id) {
      removedIds.add(target.id);
      continue;
    }
    if (target.type === 'KING' || target.type === 'BEHEMOTH') continue;
    if (isSquareProtectedByAegis(pieces, target.pos, config)) continue;
    removedIds.add(target.id);
  }
  const sim = simulateRemovePieces(pieces, removedIds);
  return !isKingInCheck(sim, nuke.owner, config);
}

export function getNuclearBlastAffectedSquares(
  center: Coord,
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): Coord[] {
  const squares: Coord[] = [];
  const r = config.nuclearBlastRadius;
  for (let dc = -r; dc <= r; dc++) {
    for (let dr = -r; dr <= r; dr++) {
      const sq = { col: center.col + dc, row: center.row + dr };
      if (isValidCoord(sq)) {
        squares.push(sq);
      }
    }
  }
  return squares;
}

const SWEEP_DIRECTION_VECTORS: Record<BehemothSweepDirection, Coord> = {
  UP: { col: 0, row: 1 },
  DOWN: { col: 0, row: -1 },
  LEFT: { col: -1, row: 0 },
  RIGHT: { col: 1, row: 0 },
};

export function getBehemothSweepDirectionFromTarget(
  origin: Coord,
  target: Coord
): BehemothSweepDirection | null {
  const dc = target.col - origin.col;
  const dr = target.row - origin.row;
  if (dc === 0 && dr > 0) return 'UP';
  if (dc === 0 && dr < 0) return 'DOWN';
  if (dr === 0 && dc < 0) return 'LEFT';
  if (dr === 0 && dc > 0) return 'RIGHT';
  return null;
}

export function getBehemothSweepAffectedSquares(
  behemoth: Piece,
  direction: BehemothSweepDirection,
  pieces: readonly Piece[],
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): {
  affectedCoords: Coord[];
  killedPieces: Piece[];
  blockedByAegis: Piece[];
  protectedPieces: Piece[];
} {
  const pieceMap = buildPieceMap(pieces);
  const dir = SWEEP_DIRECTION_VECTORS[direction];

  const affectedCoords: Coord[] = [];
  const killedPieces: Piece[] = [];
  const blockedByAegis: Piece[] = [];
  const protectedPieces: Piece[] = [];

  for (let step = 1; step < 24; step++) {
    const sq = {
      col: behemoth.pos.col + dir.col * step,
      row: behemoth.pos.row + dir.row * step,
    };
    if (!isValidCoord(sq)) break;
    const occupant = pieceMap.get(coordKey(sq));

    if (occupant && occupant.type === 'AEGIS' && isAegisActive(pieces, occupant)) {
      blockedByAegis.push(occupant);
      break; // Two-way blocking: sweep stops/nullifies at Aegis
    }

    affectedCoords.push(sq);

    if (occupant) {
      if (occupant.type === 'KING') {
        protectedPieces.push(occupant);
      } else if (isSquareProtectedByAegis(pieces, sq, config)) {
        protectedPieces.push(occupant);
      } else {
        killedPieces.push(occupant);
      }
    }
  }

  return { affectedCoords, killedPieces, blockedByAegis, protectedPieces };
}

export function canBehemothSweepResolveCheck(
  behemoth: Piece,
  direction: BehemothSweepDirection,
  pieces: readonly Piece[],
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): boolean {
  if (
    behemoth.type !== 'BEHEMOTH' ||
    behemoth.behemothPhase !== 'AWAKENED' ||
    isPieceExhausted(behemoth)
  ) {
    return false;
  }
  const sweep = getBehemothSweepAffectedSquares(behemoth, direction, pieces, config);
  const removedIds = new Set(sweep.killedPieces.map((p) => p.id));
  const sim = simulateRemovePieces(pieces, removedIds);
  return !isKingInCheck(sim, behemoth.owner, config);
}

export function getGamblerWagerDashTargets(
  gambler: Piece,
  pieces: readonly Piece[],
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): MoveTarget[] {
  if (gambler.type !== 'GAMBLER' || isPieceExhausted(gambler)) return [];
  const pieceMap = buildPieceMap(pieces);
  const raw: MoveTarget[] = [];
  addRayMoves(gambler, pieceMap, EIGHT_DIRS, config.gamblerDashMaxRange, true, false, raw);
  return raw.filter((m) => {
    const occupant = pieceMap.get(coordKey(m.coord));
    if (occupant && occupant.type === 'KING') return false;
    const sim = simulateMovePieces(pieces, gambler.id, m.coord);
    return !isKingInCheck(sim, gambler.owner, config);
  });
}

export function getGamblerAllInTargets(
  gambler: Piece,
  pieces: readonly Piece[],
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): Array<{ coord: Coord; willSucceed: boolean; occupant: Piece | null }> {
  if (gambler.type !== 'GAMBLER' || isPieceExhausted(gambler)) return [];
  const pieceMap = buildPieceMap(pieces);
  const rad = config.gamblerAllInRadius;
  const targets: Array<{ coord: Coord; willSucceed: boolean; occupant: Piece | null }> = [];
  const currentlyInCheck = isKingInCheck(pieces, gambler.owner, config);

  for (let dc = -rad; dc <= rad; dc++) {
    for (let dr = -rad; dr <= rad; dr++) {
      if (dc === 0 && dr === 0) continue;
      const sq = { col: gambler.pos.col + dc, row: gambler.pos.row + dr };
      if (!isValidCoord(sq)) continue;

      const occupant = pieceMap.get(coordKey(sq)) ?? null;
      if (occupant && occupant.type === 'KING') continue;

      let willSucceed = false;

      if (occupant && occupant.owner !== gambler.owner) {
        const absC = Math.abs(dc);
        const absR = Math.abs(dr);
        const isStraightRay = dc === 0 || dr === 0 || absC === absR;
        if (isStraightRay) {
          const dist = Math.max(absC, absR);
          if (dist === 1) {
            willSucceed = true;
          } else if (dist === 2) {
            const stepSq = {
              col: gambler.pos.col + Math.sign(dc),
              row: gambler.pos.row + Math.sign(dr),
            };
            if (!pieceMap.has(coordKey(stepSq))) {
              willSucceed = true;
            }
          }
        }
      }

      // Check safety after outcome
      if (willSucceed) {
        const sim = simulateMovePieces(pieces, gambler.id, sq);
        if (isKingInCheck(sim, gambler.owner, config)) continue;
      } else if (currentlyInCheck) {
        // Failed All-In leaves board unchanged so cannot resolve Check
        continue;
      }

      targets.push({ coord: sq, willSucceed, occupant });
    }
  }

  return targets;
}

export function getSaboteurPlantTargets(
  saboteur: Piece,
  pieces: readonly Piece[],
  ownMineCoords: readonly Coord[],
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): Coord[] {
  if (saboteur.type !== 'SABOTEUR' || isPieceExhausted(saboteur)) return [];
  if (isKingInCheck(pieces, saboteur.owner, config)) return [];
  const pieceMap = buildPieceMap(pieces);
  const ownMineSet = new Set(ownMineCoords.map(coordKey));
  const rad = config.saboteurMinePlantRadius;
  const targets: Coord[] = [];

  for (let dc = -rad; dc <= rad; dc++) {
    for (let dr = -rad; dr <= rad; dr++) {
      if (dc === 0 && dr === 0) continue;
      const sq = { col: saboteur.pos.col + dc, row: saboteur.pos.row + dr };
      if (!isValidCoord(sq)) continue;
      const k = coordKey(sq);
      if (!pieceMap.has(k) && !ownMineSet.has(k)) {
        targets.push(sq);
      }
    }
  }

  return targets;
}

export function getThreatenedPieces(
  pieces: readonly Piece[],
  byPlayer: PlayerId,
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): Set<string> {
  const threatened = new Set<string>();
  for (const attacker of pieces) {
    if (attacker.owner !== byPlayer || isPieceExhausted(attacker)) continue;
    const moves = getPseudoLegalMoves(attacker, pieces, config);
    for (const m of moves) {
      if (m.isCapture && m.targetPieceId) {
        threatened.add(m.targetPieceId);
      }
    }
    if (attacker.type === 'SNIPER') {
      for (const ray of getSniperLoSRays(attacker, pieces, config)) {
        if (ray.firstBlocker && ray.firstBlocker.owner !== byPlayer) {
          threatened.add(ray.firstBlocker.id);
        }
      }
    }
  }
  return threatened;
}

export function isKingInDanger(
  pieces: readonly Piece[],
  kingOwner: PlayerId,
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): boolean {
  return isKingInCheck(pieces, kingOwner, config);
}

export function getLegalActions(
  snapshot: Pick<GameSnapshot, 'pieces' | 'graveyard' | 'mines'>,
  player: PlayerId,
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): PlayerAction[] {
  const actions: PlayerAction[] = [];
  const pieces = snapshot.pieces;
  const bankers = pieces.filter((p) => p.owner === player && p.type === 'BANKER');
  const maxBankerCoins = bankers.reduce((m, b) => Math.max(m, b.coins ?? 0), 0);
  const bestBankerId =
    bankers.length > 0
      ? [...bankers].sort((a, b) => (b.coins ?? 0) - (a.coins ?? 0))[0].id
      : null;

  for (const piece of pieces) {
    if (piece.owner !== player || isPieceExhausted(piece)) continue;

    for (const m of getLegalMoves(piece, pieces, config)) {
      actions.push({ type: 'MOVE', pieceId: piece.id, to: m.coord });
    }

    if (piece.type === 'SNIPER') {
      for (const t of getSniperShootTargets(piece, pieces, config)) {
        actions.push({ type: 'SNIPER_SHOOT', pieceId: piece.id, target: t.pos });
      }
    }

    if (piece.type === 'TELEPORTER') {
      const tp = canUseTeleporterExtraction(piece, pieces, config);
      if (tp.eligible) {
        actions.push({ type: 'TELEPORTER_EXTRACT', pieceId: piece.id });
      }
    }

    if (piece.type === 'WIZARD' && bestBankerId && maxBankerCoins >= config.wizardNecromancyCost) {
      const check = canWizardRevive(piece, pieces, snapshot.graveyard, config);
      if (check.eligible) {
        const deadEligible = getEligibleRevivePieces(player, snapshot.graveyard);
        const squares = getWizardReviveSquares(piece, pieces, config);
        if (deadEligible.length > 0 && squares.length > 0) {
          for (const sq of squares) {
            actions.push({
              type: 'WIZARD_REVIVE',
              pieceId: piece.id,
              deadPieceId: deadEligible[0].id,
              target: sq,
              bankerId: bestBankerId,
            });
          }
        }
      }
    }

    if (piece.type === 'NUKE' && bestBankerId && maxBankerCoins >= config.nuclearBombCost) {
      if (canNukeResolveCheck(piece, pieces, config)) {
        actions.push({
          type: 'NUKE_DETONATE',
          pieceId: piece.id,
          bankerId: bestBankerId,
        });
      }
    }

    if (
      piece.type === 'BEHEMOTH' &&
      piece.behemothPhase === 'AWAKENED' &&
      bestBankerId &&
      maxBankerCoins >= config.behemothSweepCost
    ) {
      for (const dir of ['UP', 'DOWN', 'LEFT', 'RIGHT'] as BehemothSweepDirection[]) {
        if (canBehemothSweepResolveCheck(piece, dir, pieces, config)) {
          actions.push({
            type: 'BEHEMOTH_SWEEP',
            pieceId: piece.id,
            direction: dir,
            bankerId: bestBankerId,
          });
        }
      }
    }

    if (piece.type === 'GAMBLER' && bestBankerId) {
      if (maxBankerCoins >= config.gamblerDashCost) {
        for (const t of getGamblerWagerDashTargets(piece, pieces, config)) {
          actions.push({
            type: 'GAMBLER_WAGER_DASH',
            pieceId: piece.id,
            to: t.coord,
            bankerId: bestBankerId,
          });
        }
      }
      if (maxBankerCoins >= config.gamblerAllInCost) {
        for (const t of getGamblerAllInTargets(piece, pieces, config)) {
          actions.push({
            type: 'GAMBLER_ALL_IN',
            pieceId: piece.id,
            target: t.coord,
            bankerId: bestBankerId,
          });
        }
      }
    }

    if (piece.type === 'SABOTEUR' && bestBankerId && maxBankerCoins >= config.saboteurMineCost) {
      const ownMineCoords = snapshot.mines
        .filter((m) => m.owner === player)
        .map((m) => m.pos);
      for (const sq of getSaboteurPlantTargets(piece, pieces, ownMineCoords, config)) {
        actions.push({
          type: 'SABOTEUR_PLANT_MINE',
          pieceId: piece.id,
          target: sq,
          bankerId: bestBankerId,
        });
      }
    }
  }

  return actions;
}

export function hasAnyLegalAction(
  snapshot: Pick<GameSnapshot, 'pieces' | 'graveyard' | 'mines'>,
  player: PlayerId,
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): boolean {
  const pieces = snapshot.pieces;
  const bankers = pieces.filter((p) => p.owner === player && p.type === 'BANKER');
  const maxBankerCoins = bankers.reduce((m, b) => Math.max(m, b.coins ?? 0), 0);

  for (const piece of pieces) {
    if (piece.owner !== player || isPieceExhausted(piece)) continue;

    if (getLegalMoves(piece, pieces, config).length > 0) return true;

    if (piece.type === 'SNIPER' && getSniperShootTargets(piece, pieces, config).length > 0) {
      return true;
    }

    if (piece.type === 'TELEPORTER' && canUseTeleporterExtraction(piece, pieces, config).eligible) {
      return true;
    }

    if (
      piece.type === 'WIZARD' &&
      maxBankerCoins >= config.wizardNecromancyCost &&
      canWizardRevive(piece, pieces, snapshot.graveyard, config).eligible
    ) {
      return true;
    }

    if (
      piece.type === 'NUKE' &&
      maxBankerCoins >= config.nuclearBombCost &&
      canNukeResolveCheck(piece, pieces, config)
    ) {
      return true;
    }

    if (
      piece.type === 'BEHEMOTH' &&
      piece.behemothPhase === 'AWAKENED' &&
      maxBankerCoins >= config.behemothSweepCost
    ) {
      for (const dir of ['UP', 'DOWN', 'LEFT', 'RIGHT'] as BehemothSweepDirection[]) {
        if (canBehemothSweepResolveCheck(piece, dir, pieces, config)) return true;
      }
    }

    if (piece.type === 'GAMBLER') {
      if (
        maxBankerCoins >= config.gamblerDashCost &&
        getGamblerWagerDashTargets(piece, pieces, config).length > 0
      ) {
        return true;
      }
      if (
        maxBankerCoins >= config.gamblerAllInCost &&
        getGamblerAllInTargets(piece, pieces, config).length > 0
      ) {
        return true;
      }
    }

    if (piece.type === 'SABOTEUR' && maxBankerCoins >= config.saboteurMineCost) {
      const ownMineCoords = snapshot.mines
        .filter((m) => m.owner === player)
        .map((m) => m.pos);
      if (getSaboteurPlantTargets(piece, pieces, ownMineCoords, config).length > 0) {
        return true;
      }
    }
  }

  return false;
}
