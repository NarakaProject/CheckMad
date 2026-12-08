import { Piece, PieceType, PlayerId } from '../engine/types';

export const BOARD_SIZE = 24;

// Classical center I..P (cols 8..15)
export const CLASSICAL_BACK_ORDER: readonly PieceType[] = [
  'ROOK',
  'KNIGHT',
  'BISHOP',
  'QUEEN',
  'KING',
  'BISHOP',
  'KNIGHT',
  'ROOK',
];

// Wing back rank: A..H (cols 0..7) and Q..X (cols 16..23)
// Paired specialists (NINJA, TELEPORTER, AEGIS, BANKER) are placed symmetrically
export const WING_LEFT_ORDER: readonly PieceType[] = [
  'NINJA',      // A (0)
  'TELEPORTER', // B (1)
  'AEGIS',      // C (2)
  'BANKER',     // D (3)
  'SNIPER',     // E (4)
  'NUKE',       // F (5)
  'BEHEMOTH',   // G (6)
  'WIZARD',     // H (7)
];

export const WING_RIGHT_ORDER: readonly PieceType[] = [
  'LAWYER',     // Q (16)
  'GAMBLER',    // R (17)
  'SABOTEUR',   // S (18)
  'MIMIC',      // T (19)
  'BANKER',     // U (20)
  'AEGIS',      // V (21)
  'TELEPORTER', // W (22)
  'NINJA',      // X (23)
];

function createPiece(
  id: string,
  owner: PlayerId,
  type: PieceType,
  col: number,
  row: number
): Piece {
  const piece: Piece = {
    id,
    owner,
    type,
    pos: { col, row },
    kills: 0,
    statusEffects: [],
    hasMoved: false,
  };

  if (type === 'BANKER') {
    piece.coins = 0;
  } else if (type === 'BEHEMOTH') {
    piece.behemothPhase = 'EGGS';
  } else if (type === 'MIMIC') {
    piece.mimicMoveset = 'MIMIC';
  }

  return piece;
}

function buildPlayerRoster(owner: PlayerId): Piece[] {
  const pieces: Piece[] = [];
  const backRow = owner === 'P1' ? 0 : 23; // Row 1 for P1, Row 24 for P2
  const frontRow = owner === 'P1' ? 1 : 22; // Row 2 for P1, Row 23 for P2
  const counters: Partial<Record<PieceType, number>> = {};

  const nextId = (type: PieceType): string => {
    const count = (counters[type] ?? 0) + 1;
    counters[type] = count;
    return `${owner}_${type}_${count}`;
  };

  // Wing Back Rank Left: A..H (0..7)
  WING_LEFT_ORDER.forEach((type, idx) => {
    pieces.push(createPiece(nextId(type), owner, type, idx, backRow));
  });

  // Classical Back Rank: I..P (8..15)
  CLASSICAL_BACK_ORDER.forEach((type, idx) => {
    pieces.push(createPiece(nextId(type), owner, type, 8 + idx, backRow));
  });

  // Wing Back Rank Right: Q..X (16..23)
  WING_RIGHT_ORDER.forEach((type, idx) => {
    pieces.push(createPiece(nextId(type), owner, type, 16 + idx, backRow));
  });

  // Wing Front Rank Left: A..H (0..7) -> 8 Pawns (includes A, B, C edge pawns)
  for (let col = 0; col <= 7; col++) {
    pieces.push(createPiece(nextId('PAWN'), owner, 'PAWN', col, frontRow));
  }

  // Classical Front Rank: I..P (8..15) -> 8 Pawns
  for (let col = 8; col <= 15; col++) {
    pieces.push(createPiece(nextId('PAWN'), owner, 'PAWN', col, frontRow));
  }

  // Wing Front Rank Right: Q..X (16..23) -> 8 Pawns (includes V, W, X edge pawns)
  for (let col = 16; col <= 23; col++) {
    pieces.push(createPiece(nextId('PAWN'), owner, 'PAWN', col, frontRow));
  }

  return pieces;
}

export function createInitialPieces(): Piece[] {
  return [...buildPlayerRoster('P1'), ...buildPlayerRoster('P2')];
}
