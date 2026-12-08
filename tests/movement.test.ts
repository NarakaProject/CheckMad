import { describe, expect, it } from 'vitest';
import { algebraicToCoord, sameCoord } from '../src/engine/coords';
import { createInitialGameState, dispatchAction } from '../src/engine/engine';
import { getLegalMoves } from '../src/engine/rules';
import { GameState, Piece, PieceType, PlayerId } from '../src/engine/types';

function makeCustomState(pieces: Piece[], currentPlayer: PlayerId = 'P1'): GameState {
  const base = createInitialGameState();
  return {
    ...base,
    pieces,
    currentPlayer,
  };
}

function p(
  id: string,
  owner: PlayerId,
  type: PieceType,
  sq: string,
  extra: Partial<Piece> = {}
): Piece {
  const pos = algebraicToCoord(sq)!;
  return {
    id,
    owner,
    type,
    pos,
    kills: 0,
    statusEffects: [],
    coins: type === 'BANKER' ? 0 : undefined,
    godzillaPhase: type === 'GODZILLA' ? 'EGGS' : undefined,
    mimicMoveset: type === 'MIMIC' ? 'MIMIC' : undefined,
    ...extra,
  };
}

describe('Movement & Capture Rules (All 18 Types)', () => {
  it('validates Ninja 8-range diagonal jumping without slashing intermediate pieces', () => {
    const ninja = p('n1', 'P1', 'NINJA', 'A1');
    const blockerFriendly = p('f1', 'P1', 'PAWN', 'C3');
    const blockerEnemy = p('e1', 'P2', 'PAWN', 'E5');
    const targetEnemy = p('e2', 'P2', 'ROOK', 'I9'); // 8 diagonal steps from A1
    const tooFar = p('e3', 'P2', 'PAWN', 'J10'); // 9 diagonal steps from A1
    const p1King = p('k1', 'P1', 'KING', 'M1');
    const p2King = p('k2', 'P2', 'KING', 'M24');

    const state = makeCustomState([ninja, blockerFriendly, blockerEnemy, targetEnemy, tooFar, p1King, p2King]);
    const moves = getLegalMoves(ninja, state.pieces);

    expect(moves.some((m) => sameCoord(m.coord, algebraicToCoord('I9')!) && m.isCapture)).toBe(true);
    expect(moves.some((m) => sameCoord(m.coord, algebraicToCoord('J10')!))).toBe(false);

    // Execute capture at I9 and confirm intermediate E5 enemy is NOT eliminated
    const res = dispatchAction(state, {
      type: 'MOVE',
      pieceId: 'n1',
      to: algebraicToCoord('I9')!,
    });
    expect(res.ok).toBe(true);
    expect(res.state.pieces.some((x) => x.id === 'e1')).toBe(true); // jumped over, alive!
    expect(res.state.pieces.some((x) => x.id === 'f1')).toBe(true);
    expect(res.state.pieces.some((x) => x.id === 'e2')).toBe(false); // destination eliminated
  });

  it('validates Sniper four hollow 3x3 movement zones (center holes excluded) and capture on move', () => {
    const sniper = p('s1', 'P1', 'SNIPER', 'L12');
    const enemyInZone = p('e1', 'P2', 'PAWN', 'M14'); // inside upward hollow 3x3 zone
    const enemyInCenterHole = p('e2', 'P2', 'PAWN', 'L14'); // center hole of upward 3x3 (0, +2)
    const p1King = p('k1', 'P1', 'KING', 'A1');
    const p2King = p('k2', 'P2', 'KING', 'X24');

    const state = makeCustomState([sniper, enemyInZone, enemyInCenterHole, p1King, p2King]);
    const moves = getLegalMoves(sniper, state.pieces);

    // 4 hollow 3x3 zones (8 squares each) = 32 valid squares total
    expect(moves.length).toBe(32);
    expect(moves.some((m) => sameCoord(m.coord, algebraicToCoord('K13')!))).toBe(true); // up-left corner of up 3x3
    expect(moves.some((m) => sameCoord(m.coord, algebraicToCoord('O12')!))).toBe(true); // outer edge of right 3x3 (dc=+3, dr=0)
    // Center holes around L12 (col 11, row 11): L14 (up hole), L10 (down hole), N12 (right hole), J12 (left hole)
    expect(moves.some((m) => sameCoord(m.coord, algebraicToCoord('L14')!))).toBe(false);
    expect(moves.some((m) => sameCoord(m.coord, algebraicToCoord('L10')!))).toBe(false);
    expect(moves.some((m) => sameCoord(m.coord, algebraicToCoord('N12')!))).toBe(false);
    expect(moves.some((m) => sameCoord(m.coord, algebraicToCoord('J12')!))).toBe(false);
    expect(moves.some((m) => sameCoord(m.coord, algebraicToCoord('N14')!))).toBe(false); // diagonal outside 3x3 cross
    expect(moves.some((m) => sameCoord(m.coord, algebraicToCoord('M14')!) && m.isCapture)).toBe(true);

    // Sniper can move and capture inside valid hollow 3x3 square in 1 turn
    const capRes = dispatchAction(state, {
      type: 'MOVE',
      pieceId: 's1',
      to: algebraicToCoord('M14')!,
    });
    expect(capRes.ok).toBe(true);
    expect(capRes.state.pieces.some((x) => x.id === 'e1')).toBe(false);
    expect(sameCoord(capRes.state.pieces.find((x) => x.id === 's1')!.pos, algebraicToCoord('M14')!)).toBe(true);
  });

  it('validates Godzilla EGGS vs AWAKENED movement and capture', () => {
    const gzEggs = p('g1', 'P1', 'GODZILLA', 'G10', { godzillaPhase: 'EGGS' });
    const enemyAdj = p('e1', 'P2', 'PAWN', 'G11');
    const k1 = p('k1', 'P1', 'KING', 'M1');
    const k2 = p('k2', 'P2', 'KING', 'M24');

    const state1 = makeCustomState([gzEggs, enemyAdj, k1, k2]);
    const movesEggs = getLegalMoves(gzEggs, state1.pieces);
    expect(movesEggs.some((m) => sameCoord(m.coord, algebraicToCoord('G11')!))).toBe(false); // cannot capture in EGGS
    expect(movesEggs.length).toBe(7); // 8 adjacent minus occupied G11

    const gzAwake = p('g1', 'P1', 'GODZILLA', 'G10', { godzillaPhase: 'AWAKENED' });
    const state2 = makeCustomState([gzAwake, enemyAdj, k1, k2]);
    const movesAwake = getLegalMoves(gzAwake, state2.pieces);
    expect(movesAwake.some((m) => sameCoord(m.coord, algebraicToCoord('G11')!) && m.isCapture)).toBe(true);
    expect(movesAwake.some((m) => sameCoord(m.coord, algebraicToCoord('G12')!))).toBe(false); // blocked behind G11
    expect(movesAwake.some((m) => sameCoord(m.coord, algebraicToCoord('I10')!))).toBe(true); // 2 squares right
  });

  it('validates Nuclear Bomb 1-square orthogonal non-capturing movement', () => {
    const nuke = p('nk1', 'P1', 'NUKE', 'F10');
    const enemyOrtho = p('e1', 'P2', 'PAWN', 'F11');
    const k1 = p('k1', 'P1', 'KING', 'M1');
    const k2 = p('k2', 'P2', 'KING', 'M24');
    const state = makeCustomState([nuke, enemyOrtho, k1, k2]);

    const moves = getLegalMoves(nuke, state.pieces);
    expect(moves.length).toBe(3); // 4 orthogonal minus occupied F11
    expect(moves.some((m) => sameCoord(m.coord, algebraicToCoord('G10')!))).toBe(true);
    expect(moves.some((m) => sameCoord(m.coord, algebraicToCoord('G11')!))).toBe(false); // no diagonal
  });

  it('validates Saboteur 1-2 orthogonal no-jump movement and Holy Piece capture restriction', () => {
    const sab = p('sb1', 'P1', 'SABOTEUR', 'S10');
    const enemyQueen = p('q2', 'P2', 'QUEEN', 'S11');
    const enemyPawn = p('p2', 'P2', 'PAWN', 'T10');
    const k1 = p('k1', 'P1', 'KING', 'M1');
    const k2 = p('k2', 'P2', 'KING', 'M24');
    const state = makeCustomState([sab, enemyQueen, enemyPawn, k1, k2]);

    const moves = getLegalMoves(sab, state.pieces);
    expect(moves.some((m) => sameCoord(m.coord, algebraicToCoord('S11')!))).toBe(false); // cannot capture Queen
    expect(moves.some((m) => sameCoord(m.coord, algebraicToCoord('S12')!))).toBe(false); // blocked by Queen
    expect(moves.some((m) => sameCoord(m.coord, algebraicToCoord('T10')!) && m.isCapture)).toBe(true);
    expect(moves.some((m) => sameCoord(m.coord, algebraicToCoord('U10')!))).toBe(false); // blocked by T10
    expect(moves.some((m) => sameCoord(m.coord, algebraicToCoord('Q10')!))).toBe(true); // 2 left empty
  });

  it('validates Banker diagonal + local movement, Lawyer 1-2 8-dir, and Pawn promotion', () => {
    const banker = p('bk1', 'P1', 'BANKER', 'D4');
    const lawyer = p('lw1', 'P1', 'LAWYER', 'Q10');
    const pawn = p('pw1', 'P1', 'PAWN', 'I23', { hasMoved: true });
    const k1 = p('k1', 'P1', 'KING', 'M1');
    const k2 = p('k2', 'P2', 'KING', 'M24');
    const state = makeCustomState([banker, lawyer, pawn, k1, k2]);

    const bankerMoves = getLegalMoves(banker, state.pieces);
    expect(bankerMoves.some((m) => sameCoord(m.coord, algebraicToCoord('D5')!))).toBe(true); // local ortho
    expect(bankerMoves.some((m) => sameCoord(m.coord, algebraicToCoord('K11')!))).toBe(true); // unlimited diag

    const lawyerMoves = getLegalMoves(lawyer, state.pieces);
    expect(lawyerMoves.some((m) => sameCoord(m.coord, algebraicToCoord('S12')!))).toBe(true); // 2 diag
    expect(lawyerMoves.some((m) => sameCoord(m.coord, algebraicToCoord('T13')!))).toBe(false); // 3 diag invalid

    const res = dispatchAction(state, {
      type: 'MOVE',
      pieceId: 'pw1',
      to: algebraicToCoord('I24')!,
      promotion: 'QUEEN',
    });
    expect(res.ok).toBe(true);
    const promoted = res.state.pieces.find((x) => x.id === 'pw1')!;
    expect(promoted.type).toBe('QUEEN');
  });

  it('validates remaining classical and utility piece movements (KING, QUEEN, ROOK, BISHOP, KNIGHT, AEGIS, TELEPORTER, GAMBLER, WIZARD, MIMIC)', () => {
    const k1 = p('k1', 'P1', 'KING', 'M1');
    const q1 = p('q1', 'P1', 'QUEEN', 'L5');
    const r1 = p('r1', 'P1', 'ROOK', 'I5');
    const b1 = p('b1', 'P1', 'BISHOP', 'K5');
    const n1 = p('n1', 'P1', 'KNIGHT', 'J5');
    const ae1 = p('ae1', 'P1', 'AEGIS', 'C5');
    const tp1 = p('tp1', 'P1', 'TELEPORTER', 'B5');
    const gm1 = p('gm1', 'P1', 'GAMBLER', 'R5');
    const wz1 = p('wz1', 'P1', 'WIZARD', 'H5');
    const mm1 = p('mm1', 'P1', 'MIMIC', 'T5');
    const k2 = p('k2', 'P2', 'KING', 'M24');

    const state = makeCustomState([k1, q1, r1, b1, n1, ae1, tp1, gm1, wz1, mm1, k2]);

    expect(getLegalMoves(k1, state.pieces).length).toBe(5); // edge row 1
    expect(getLegalMoves(q1, state.pieces).some((m) => sameCoord(m.coord, algebraicToCoord('L24')!))).toBe(true);
    expect(getLegalMoves(r1, state.pieces).some((m) => sameCoord(m.coord, algebraicToCoord('I24')!))).toBe(true);
    expect(getLegalMoves(r1, state.pieces).some((m) => sameCoord(m.coord, algebraicToCoord('J6')!))).toBe(false);
    expect(getLegalMoves(b1, state.pieces).some((m) => sameCoord(m.coord, algebraicToCoord('O9')!))).toBe(true);
    expect(getLegalMoves(b1, state.pieces).some((m) => sameCoord(m.coord, algebraicToCoord('K6')!))).toBe(false);
    expect(getLegalMoves(n1, state.pieces).some((m) => sameCoord(m.coord, algebraicToCoord('K7')!))).toBe(true);
    expect(getLegalMoves(ae1, state.pieces).length).toBe(7); // B5 occupied by tp1
    expect(getLegalMoves(tp1, state.pieces).length).toBe(7); // C5 occupied by ae1
    expect(getLegalMoves(gm1, state.pieces).length).toBe(8);
    expect(getLegalMoves(wz1, state.pieces).some((m) => sameCoord(m.coord, algebraicToCoord('H7')!))).toBe(true);
    expect(getLegalMoves(mm1, state.pieces).length).toBe(8);
  });
});
