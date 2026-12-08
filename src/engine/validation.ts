import { BOARD_SIZE } from '../config/boardPreset';
import { DEFAULT_BALANCE_CONFIG, BalanceConfig } from '../config/balanceConfig';
import { coordKey, isValidCoord } from './coords';
import { ALL_PIECE_TYPES, GameSnapshot, PieceType, PlayerId } from './types';

const VALID_TYPES = new Set<PieceType>(ALL_PIECE_TYPES);

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateGameSnapshot(
  snapshot: GameSnapshot,
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): ValidationResult {
  const errors: string[] = [];
  const seenPieceIds = new Set<string>();
  const occupied = new Map<string, string>();

  for (const piece of snapshot.pieces) {
    if (!piece.id) {
      errors.push('Piece missing id.');
    } else if (seenPieceIds.has(piece.id)) {
      errors.push(`Duplicate active piece id: ${piece.id}`);
    } else {
      seenPieceIds.add(piece.id);
    }

    if (!VALID_TYPES.has(piece.type)) {
      errors.push(`Invalid piece type on ${piece.id}: ${String(piece.type)}`);
    }

    if (piece.owner !== 'P1' && piece.owner !== 'P2') {
      errors.push(`Invalid owner on ${piece.id}: ${String(piece.owner)}`);
    }

    if (!isValidCoord(piece.pos)) {
      errors.push(
        `Piece ${piece.id} out of 24x24 bounds: (${piece.pos.col}, ${piece.pos.row})`
      );
    } else {
      const key = coordKey(piece.pos);
      if (occupied.has(key)) {
        errors.push(
          `Overlapping pieces at ${key}: ${occupied.get(key)} and ${piece.id}`
        );
      } else {
        occupied.set(key, piece.id);
      }
    }

    if (piece.kills < 0 || !Number.isFinite(piece.kills)) {
      errors.push(`Invalid kill count on ${piece.id}: ${piece.kills}`);
    }

    if (piece.type === 'BANKER') {
      const coins = piece.coins ?? 0;
      if (coins < 0 || !Number.isFinite(coins)) {
        errors.push(`Negative or invalid Banker coins on ${piece.id}: ${coins}`);
      }
    }

    if (piece.type === 'GODZILLA') {
      if (piece.godzillaPhase !== 'EGGS' && piece.godzillaPhase !== 'AWAKENED') {
        errors.push(`Invalid Godzilla phase on ${piece.id}: ${String(piece.godzillaPhase)}`);
      }
    }

    if (piece.type === 'MIMIC') {
      if (!piece.mimicMoveset || !VALID_TYPES.has(piece.mimicMoveset)) {
        errors.push(`Invalid Mimic moveset on ${piece.id}: ${String(piece.mimicMoveset)}`);
      }
      if (piece.mimicMoveset === 'KING' || piece.mimicMoveset === 'QUEEN') {
        errors.push(`Mimic ${piece.id} cannot hold Holy Piece moveset ${piece.mimicMoveset}`);
      }
    }
  }

  for (const dead of snapshot.graveyard) {
    if (seenPieceIds.has(dead.id)) {
      errors.push(`Piece ${dead.id} appears in both active pieces and graveyard.`);
    }
    seenPieceIds.add(dead.id);
  }

  const mineCounts: Record<PlayerId, number> = { P1: 0, P2: 0 };
  const mineIds = new Set<string>();
  const mineCoordByOwner = new Set<string>();

  for (const mine of snapshot.mines) {
    if (mineIds.has(mine.id)) {
      errors.push(`Duplicate mine id: ${mine.id}`);
    }
    mineIds.add(mine.id);

    if (!isValidCoord(mine.pos)) {
      errors.push(`Mine ${mine.id} out of bounds: (${mine.pos.col}, ${mine.pos.row})`);
    }
    mineCounts[mine.owner]++;
    const ownerKey = `${mine.owner}:${coordKey(mine.pos)}`;
    if (mineCoordByOwner.has(ownerKey)) {
      errors.push(`Duplicate mine for ${mine.owner} at ${coordKey(mine.pos)}`);
    }
    mineCoordByOwner.add(ownerKey);
  }

  if (mineCounts.P1 > config.saboteurMaxMines) {
    errors.push(`P1 exceeds max active mines (${mineCounts.P1} > ${config.saboteurMaxMines})`);
  }
  if (mineCounts.P2 > config.saboteurMaxMines) {
    errors.push(`P2 exceeds max active mines (${mineCounts.P2} > ${config.saboteurMaxMines})`);
  }

  if (snapshot.turnNumber < 1) {
    errors.push(`Invalid turnNumber: ${snapshot.turnNumber}`);
  }

  if (BOARD_SIZE !== 24) {
    errors.push(`Board size must be 24, got ${BOARD_SIZE}`);
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
