import { describe, expect, it } from 'vitest';
import { BOARD_SIZE, createInitialPieces } from '../src/config/boardPreset';
import { algebraicToCoord, coordKey, coordToAlgebraic, isValidCoord } from '../src/engine/coords';
import { createInitialGameState, dispatchDebugAction } from '../src/engine/engine';
import { ALL_PIECE_TYPES, PieceType } from '../src/engine/types';
import { validateGameSnapshot } from '../src/engine/validation';

describe('Board & Initial Roster', () => {
  it('enforces 24x24 dimensions and valid coordinate conversion', () => {
    expect(BOARD_SIZE).toBe(24);
    expect(coordToAlgebraic({ col: 0, row: 0 })).toBe('A1');
    expect(coordToAlgebraic({ col: 23, row: 23 })).toBe('X24');
    expect(coordToAlgebraic({ col: 8, row: 0 })).toBe('I1');
    expect(coordToAlgebraic({ col: 15, row: 23 })).toBe('P24');

    expect(algebraicToCoord('A1')).toEqual({ col: 0, row: 0 });
    expect(algebraicToCoord('X24')).toEqual({ col: 23, row: 23 });
    expect(algebraicToCoord('M12')).toEqual({ col: 12, row: 11 });
    expect(algebraicToCoord('Y1')).toBeNull();
    expect(algebraicToCoord('A25')).toBeNull();
    expect(isValidCoord({ col: 0, row: 0 })).toBe(true);
    expect(isValidCoord({ col: 23, row: 23 })).toBe(true);
    expect(isValidCoord({ col: 24, row: 0 })).toBe(false);
    expect(isValidCoord({ col: -1, row: 5 })).toBe(false);
  });

  it('initializes 96 pieces (48 per player, 24 pawns each) with all 18 types and no overlaps', () => {
    const state = createInitialGameState();
    const validation = validateGameSnapshot(state);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);

    expect(state.pieces.length).toBe(96);
    const p1 = state.pieces.filter((p) => p.owner === 'P1');
    const p2 = state.pieces.filter((p) => p.owner === 'P2');
    expect(p1.length).toBe(48);
    expect(p2.length).toBe(48);

    const uniqueSquares = new Set(state.pieces.map((p) => coordKey(p.pos)));
    expect(uniqueSquares.size).toBe(96);

    // Verify all 18 PieceTypes exist for both players
    for (const playerPieces of [p1, p2]) {
      const counts = new Map<PieceType, number>();
      for (const p of playerPieces) {
        counts.set(p.type, (counts.get(p.type) ?? 0) + 1);
      }
      for (const t of ALL_PIECE_TYPES) {
        expect(counts.get(t) ?? 0).toBeGreaterThan(0);
      }
      expect(counts.get('KING')).toBe(1);
      expect(counts.get('QUEEN')).toBe(1);
      expect(counts.get('ROOK')).toBe(2);
      expect(counts.get('BISHOP')).toBe(2);
      expect(counts.get('KNIGHT')).toBe(2);
      expect(counts.get('PAWN')).toBe(24); // 8 classical + 16 wing (A-H & Q-X)
      expect(counts.get('BANKER')).toBe(2);
      expect(counts.get('AEGIS')).toBe(2);
      expect(counts.get('TELEPORTER')).toBe(2);
      expect(counts.get('NINJA')).toBe(2);
      expect(counts.get('SNIPER')).toBe(1);
      expect(counts.get('NUKE')).toBe(1);
      expect(counts.get('BEHEMOTH')).toBe(1);
      expect(counts.get('WIZARD')).toBe(1);
      expect(counts.get('LAWYER')).toBe(1);
      expect(counts.get('GAMBLER')).toBe(1);
      expect(counts.get('SABOTEUR')).toBe(1);
      expect(counts.get('MIMIC')).toBe(1);
    }
  });

  it('places classical and wing ranks across full A..X columns', () => {
    const pieces = createInitialPieces();
    const p1Back = pieces.filter((p) => p.owner === 'P1' && p.pos.row === 0);
    const p1Front = pieces.filter((p) => p.owner === 'P1' && p.pos.row === 1);
    const p2Back = pieces.filter((p) => p.owner === 'P2' && p.pos.row === 23);
    const p2Front = pieces.filter((p) => p.owner === 'P2' && p.pos.row === 22);

    expect(p1Back.length).toBe(24); // A..X full back rank
    expect(p1Front.length).toBe(24); // A..X full front rank (8 left + 8 center + 8 right)
    expect(p2Back.length).toBe(24);
    expect(p2Front.length).toBe(24);

    // P1 front rank spans A..X (cols 0..23)
    const p1FrontCols = p1Front.map((p) => p.pos.col).sort((a, b) => a - b);
    expect(p1FrontCols[0]).toBe(0);
    expect(p1FrontCols[p1FrontCols.length - 1]).toBe(23);

    // Verify exact A..X back rank order matching screenshot
    const p1BackSorted = [...p1Back]
      .sort((a, b) => a.pos.col - b.pos.col)
      .map((p) => p.type);
    expect(p1BackSorted).toEqual([
      'NINJA', 'TELEPORTER', 'AEGIS', 'BANKER', 'SNIPER', 'NUKE', 'BEHEMOTH', 'WIZARD',
      'ROOK', 'KNIGHT', 'BISHOP', 'QUEEN', 'KING', 'BISHOP', 'KNIGHT', 'ROOK',
      'LAWYER', 'GAMBLER', 'SABOTEUR', 'MIMIC', 'BANKER', 'AEGIS', 'TELEPORTER', 'NINJA',
    ]);
  });

  it('handles piece removal cleanly via debug action while preserving integrity', () => {
    const state = createInitialGameState();
    const target = state.pieces.find((p) => p.owner === 'P2' && p.type === 'PAWN')!;
    const res = dispatchDebugAction(state, {
      type: 'DEBUG_REMOVE_PIECE',
      pieceId: target.id,
    });
    expect(res.ok).toBe(true);
    expect(res.state.pieces.length).toBe(95);
    expect(res.state.graveyard.some((g) => g.id === target.id)).toBe(true);
    expect(validateGameSnapshot(res.state).valid).toBe(true);
  });
});
