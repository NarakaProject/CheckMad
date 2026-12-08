import { describe, expect, it } from 'vitest';
import { computeMatchSummaryStats } from '../src/engine/analyzer';
import { algebraicToCoord, sameCoord } from '../src/engine/coords';
import {
  createInitialGameState,
  dispatchAction,
  dispatchDebugAction,
  exportMatchJson,
  getRescueActionSummaries,
  getSnapshotAtHistoryIndex,
  getValidatedRescueActions,
  importMatchJson,
  isCheckmate,
  redoMove,
  undoMove,
} from '../src/engine/engine';
import { getLegalActions, isKingInCheck } from '../src/engine/rules';
import { GameState, Piece, PieceType, PlayerId } from '../src/engine/types';
import { validateGameSnapshot } from '../src/engine/validation';

function makeCustom(pieces: Piece[], currentPlayer: PlayerId = 'P1', turnNumber = 1): GameState {
  const base = createInitialGameState();
  return {
    ...base,
    pieces,
    currentPlayer,
    turnNumber,
  };
}

function mkPiece(
  id: string,
  owner: PlayerId,
  type: PieceType,
  sq: string,
  extra: Partial<Piece> = {}
): Piece {
  return {
    id,
    owner,
    type,
    pos: algebraicToCoord(sq)!,
    kills: 0,
    statusEffects: [],
    coins: type === 'BANKER' ? 0 : undefined,
    godzillaPhase: type === 'GODZILLA' ? 'EGGS' : undefined,
    mimicMoveset: type === 'MIMIC' ? 'MIMIC' : undefined,
    ...extra,
  };
}

describe('Economy, State Integrity, Undo/Redo, JSON I/O, Analyzer & Replay', () => {
  it('prevents partial mutation on invalid actions and negative Banker balances', () => {
    const state = createInitialGameState();
    const p1Nuke = state.pieces.find((p) => p.owner === 'P1' && p.type === 'NUKE')!;
    const p1Banker = state.pieces.find((p) => p.owner === 'P1' && p.type === 'BANKER')!;

    // Attempt Nuke detonation with 0 coins
    const res = dispatchAction(state, {
      type: 'NUKE_DETONATE',
      pieceId: p1Nuke.id,
      bankerId: p1Banker.id,
    });

    expect(res.ok).toBe(false);
    expect(res.state).toBe(state);
    expect(res.state.turnNumber).toBe(1);
    expect(res.state.currentPlayer).toBe('P1');
    expect(p1Banker.coins).toBe(0);
  });

  it('supports deterministic turn progression, Undo/Redo, and JSON export/import', () => {
    let state = createInitialGameState();
    const p1Pawn = state.pieces.find(
      (p) => p.owner === 'P1' && p.type === 'PAWN' && sameCoord(p.pos, algebraicToCoord('I2')!)
    )!;

    const r1 = dispatchAction(state, {
      type: 'MOVE',
      pieceId: p1Pawn.id,
      to: algebraicToCoord('I4')!,
    });
    expect(r1.ok).toBe(true);
    state = r1.state;
    expect(state.currentPlayer).toBe('P2');
    expect(state.turnNumber).toBe(2);
    expect(state.history.length).toBe(1);
    expect(state.history[0].analysis).toBeDefined();

    // Debug action does not advance turn and is marked isDebug=true
    const p1Banker = state.pieces.find((p) => p.owner === 'P1' && p.type === 'BANKER')!;
    const rDbg = dispatchDebugAction(state, {
      type: 'DEBUG_SET_BANKER_COINS',
      pieceId: p1Banker.id,
      coins: 5000,
    });
    expect(rDbg.ok).toBe(true);
    state = rDbg.state;
    expect(state.currentPlayer).toBe('P2');
    expect(state.history[1].isDebug).toBe(true);
    expect(state.pieces.find((p) => p.id === p1Banker.id)!.coins).toBe(5000);

    // Export & Import round-trip
    const json = exportMatchJson(state);
    const imported = importMatchJson(json);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.state.pieces.length).toBe(96);
      expect(imported.state.pieces.find((p) => p.id === p1Banker.id)!.coins).toBe(5000);
      expect(validateGameSnapshot(imported.state).valid).toBe(true);
    }

    // Undo and Redo
    const undone = undoMove(state);
    expect(undone.pieces.find((p) => p.id === p1Banker.id)!.coins).toBe(0);
    expect(undone.future.length).toBe(1);

    const redone = redoMove(undone);
    expect(redone.pieces.find((p) => p.id === p1Banker.id)!.coins).toBe(5000);

    // Non-mutating Time-Travel Replay inspection
    const snap0 = getSnapshotAtHistoryIndex(redone, 0);
    expect(snap0.turnNumber).toBe(2);
    expect(snap0.pieces.find((p) => p.id === p1Banker.id)!.coins).toBe(0);
    // Active match untouched
    expect(redone.pieces.find((p) => p.id === p1Banker.id)!.coins).toBe(5000);
  });

  it('rejects malformed JSON or invalid board state on import', () => {
    const bad = importMatchJson('{"not":"valid"}');
    expect(bad.ok).toBe(false);
  });

  it('supports bulk player/all Banker coin injection and reset via debug actions', () => {
    let state = createInitialGameState();
    const rAddP1 = dispatchDebugAction(state, {
      type: 'DEBUG_SET_PLAYER_BANKERS_COINS',
      target: 'P1',
      mode: 'ADD',
      coins: 5000,
    });
    expect(rAddP1.ok).toBe(true);
    state = rAddP1.state;
    const p1Bankers = state.pieces.filter((p) => p.owner === 'P1' && p.type === 'BANKER');
    expect(p1Bankers.length).toBe(2);
    expect(p1Bankers.every((b) => b.coins === 5000)).toBe(true);

    const rZeroAll = dispatchDebugAction(state, {
      type: 'DEBUG_SET_PLAYER_BANKERS_COINS',
      target: 'ALL',
      mode: 'SET',
      coins: 0,
    });
    expect(rZeroAll.ok).toBe(true);
    expect(
      rZeroAll.state.pieces
        .filter((p) => p.type === 'BANKER')
        .every((b) => b.coins === 0)
    ).toBe(true);
  });

  it('prevents King elimination, enforces Check resolution in getLegalActions, and detects Checkmate', () => {
    // P2 King in corner A24, P1 Rooks at B22 & C23 -> P1 moves Rook C23->C24? Better: Rook at B23 & Queen at C22 delivering back-rank Checkmate!
    const k1 = mkPiece('k1', 'P1', 'KING', 'M1');
    const r1 = mkPiece('r1', 'P1', 'ROOK', 'H24');
    const r2 = mkPiece('r2', 'P1', 'ROOK', 'G23');
    const p1Pawn = mkPiece('p1', 'P1', 'PAWN', 'A2');
    const k2 = mkPiece('k2', 'P2', 'KING', 'A24');
    const p2Pawn = mkPiece('p2', 'P2', 'PAWN', 'M10');

    // First verify Nuke blast cannot eliminate King
    const nukeCheckState = makeCustom([
      k1,
      mkPiece('nk1', 'P1', 'NUKE', 'B23'),
      mkPiece('bk1', 'P1', 'BANKER', 'D1', { coins: 4000 }),
      k2,
    ]);
    const nukeRes = dispatchAction(nukeCheckState, {
      type: 'NUKE_DETONATE',
      pieceId: 'nk1',
      bankerId: 'bk1',
    });
    expect(nukeRes.ok).toBe(true);
    expect(nukeRes.state.pieces.some((p) => p.id === 'k2')).toBe(true); // King NEVER eliminated!

    // Check & forced resolution: P2 King at A24 checked by Rook at B24 (only A23 or capture B24 resolves if unprotected; put r2 on C23 so A23 is safe, B24 is protected by nothing -> King can capture or move to A23, but p2Pawn at M10 CANNOT move!)
    const checkState = makeCustom([k1, r1, p1Pawn, k2, p2Pawn], 'P1');
    const deliverCheck = dispatchAction(checkState, {
      type: 'MOVE',
      pieceId: 'r1',
      to: algebraicToCoord('C24')!,
    });
    expect(deliverCheck.ok).toBe(true);
    expect(deliverCheck.state.inCheck).toBe('P2');
    expect(isKingInCheck(deliverCheck.state, 'P2')).toBe(true);

    // Unrelated p2Pawn move must be rejected while P2 is in Check
    const illegalPawn = dispatchAction(deliverCheck.state, {
      type: 'MOVE',
      pieceId: 'p2',
      to: algebraicToCoord('M9')!,
    });
    expect(illegalPawn.ok).toBe(false);
    const legalForP2 = getLegalActions(deliverCheck.state, 'P2');
    expect(legalForP2.every((a) => 'pieceId' in a && a.pieceId === 'k2')).toBe(true);

    // Now test Checkmate: P2 King at A24, P1 Rook r2 controls row 23 (G23), P1 Rook r1 moves H22 -> H24
    const mateSetup = makeCustom([k1, mkPiece('r1', 'P1', 'ROOK', 'H22'), r2, k2], 'P1');
    const mateRes = dispatchAction(mateSetup, {
      type: 'MOVE',
      pieceId: 'r1',
      to: algebraicToCoord('H24')!,
    });
    expect(mateRes.ok).toBe(true);
    expect(mateRes.state.gameOver).toBe(true);
    expect(mateRes.state.winner).toBe('P1');
    expect(mateRes.state.winReason).toBe('CHECKMATE');
    expect(mateRes.state.history[0].analysis?.classification).toBe('BRILLIANT');

    // Further normal actions blocked after gameOver
    const afterMate = dispatchAction(mateRes.state, { type: 'RESIGN' });
    expect(afterMate.ok).toBe(false);
  });

  it('supports Resign ending the match cleanly and Undo restoring play', () => {
    const state = createInitialGameState();
    const res = dispatchAction(state, { type: 'RESIGN' });
    expect(res.ok).toBe(true);
    expect(res.state.gameOver).toBe(true);
    expect(res.state.winner).toBe('P2');
    expect(res.state.winReason).toBe('RESIGN');

    // Blocked after resign
    const pawn = res.state.pieces.find((p) => p.owner === 'P2' && p.type === 'PAWN')!;
    const blocked = dispatchAction(res.state, {
      type: 'MOVE',
      pieceId: pawn.id,
      to: algebraicToCoord('I21')!,
    });
    expect(blocked.ok).toBe(false);

    // Undo restores live match
    const undone = undoMove(res.state);
    expect(undone.gameOver).toBe(false);
    expect(undone.winner).toBeNull();
  });

  it('Move Analyzer evaluates zero-kill NUKE awakening GODZILLA by playfield context (INACCURACY vs MISTAKE vs GOOD)', () => {
    const k1 = mkPiece('k1', 'P1', 'KING', 'M1');
    const k2 = mkPiece('k2', 'P2', 'KING', 'M24');

    // Case A: Early game (turn 3), awakens Godzilla, 0 enemy kills, no key allies lost, King & Banker safe -> INACCURACY (NOT BLUNDER!)
    const earlyState = makeCustom(
      [
        k1,
        k2,
        mkPiece('nk1', 'P1', 'NUKE', 'F10'),
        mkPiece('gz1', 'P1', 'GODZILLA', 'G10', { godzillaPhase: 'EGGS' }),
        mkPiece('bk1', 'P1', 'BANKER', 'D1', { coins: 4500 }),
      ],
      'P1',
      3
    );
    const earlyRes = dispatchAction(earlyState, {
      type: 'NUKE_DETONATE',
      pieceId: 'nk1',
      bankerId: 'bk1',
    });
    expect(earlyRes.ok).toBe(true);
    expect(earlyRes.state.history[0].analysis?.classification).toBe('INACCURACY');

    // Case B: Sacrifices key allied ROOK in blast with 0 enemy kills -> MISTAKE (or BLUNDER if Banker also exposed)
    const sacrificeState = makeCustom(
      [
        k1,
        k2,
        mkPiece('nk1', 'P1', 'NUKE', 'F10'),
        mkPiece('gz1', 'P1', 'GODZILLA', 'G10', { godzillaPhase: 'EGGS' }),
        mkPiece('r1', 'P1', 'ROOK', 'F11'), // key ally inside 5x5!
        mkPiece('bk1', 'P1', 'BANKER', 'D1', { coins: 4500 }),
      ],
      'P1',
      5
    );
    const sacRes = dispatchAction(sacrificeState, {
      type: 'NUKE_DETONATE',
      pieceId: 'nk1',
      bankerId: 'bk1',
    });
    expect(sacRes.ok).toBe(true);
    expect(['MISTAKE', 'BLUNDER']).toContain(sacRes.state.history[0].analysis?.classification);

    // Case C: Mid/late game (turn 16), playfield ready (9000 coins -> 5000 left for Sweep, open lanes, King & Banker safe) -> GOOD!
    const readyState = makeCustom(
      [
        k1,
        k2,
        mkPiece('nk1', 'P1', 'NUKE', 'F10'),
        mkPiece('gz1', 'P1', 'GODZILLA', 'G10', { godzillaPhase: 'EGGS' }),
        mkPiece('bk1', 'P1', 'BANKER', 'D1', { coins: 9000 }),
      ],
      'P1',
      16
    );
    const readyRes = dispatchAction(readyState, {
      type: 'NUKE_DETONATE',
      pieceId: 'nk1',
      bankerId: 'bk1',
    });
    expect(readyRes.ok).toBe(true);
    expect(readyRes.state.history[0].analysis?.classification).toBe('GOOD');
  });

  it('regression: detects P1 CHECKMATE when P1 is IN CHECK with zero valid rescue actions (including SHOCKED Teleporter block & Debug Sandbox)', () => {
    // P1 King at A1 (corner), SHOCKED so Teleporter cannot extract; P1 Pawn at H2; P1 Banker at D1 (0 coins)
    // P2 Rook at G2 controls row 2; P2 Queen moves B5 -> B1? Better: P2 Queen moves C3 -> B2 (protected by P2 Rook at B10) delivering Checkmate!
    const k1 = mkPiece('k1', 'P1', 'KING', 'A1', {
      statusEffects: ['SHOCKED'],
      statusDurations: { SHOCKED: 2 },
    });
    const tp1 = mkPiece('tp1', 'P1', 'TELEPORTER', 'W1');
    const bk1 = mkPiece('bk1', 'P1', 'BANKER', 'D1', { coins: 0 });
    const p1Pawn = mkPiece('p1', 'P1', 'PAWN', 'H3');
    const k2 = mkPiece('k2', 'P2', 'KING', 'M24');
    const p2RookProtector = mkPiece('r2', 'P2', 'ROOK', 'B10');
    const p2Queen = mkPiece('q2', 'P2', 'QUEEN', 'C3');

    // Part 1: Normal P2 move delivering Checkmate to P1
    const state = makeCustom(
      [k1, tp1, bk1, p1Pawn, k2, p2RookProtector, p2Queen],
      'P2',
      10
    );
    const mateRes = dispatchAction(state, {
      type: 'MOVE',
      pieceId: 'q2',
      to: algebraicToCoord('B2')!,
    });
    expect(mateRes.ok).toBe(true);
    expect(mateRes.state.currentPlayer).toBe('P1');
    expect(mateRes.state.inCheck).toBe('P1');
    expect(getValidatedRescueActions(mateRes.state, 'P1')).toEqual([]);
    expect(getRescueActionSummaries(mateRes.state, 'P1')).toEqual([]);
    expect(mateRes.state.gameOver).toBe(true);
    expect(mateRes.state.winner).toBe('P2');
    expect(mateRes.state.winReason).toBe('CHECKMATE');

    // P1 cannot perform any normal move after Checkmate
    const blocked = dispatchAction(mateRes.state, {
      type: 'MOVE',
      pieceId: 'p1',
      to: algebraicToCoord('H4')!,
    });
    expect(blocked.ok).toBe(false);

    // Part 2: Debug Sandbox spawning Checkmate against P1 while P1 is active
    const dbgBase = makeCustom([k1, p1Pawn, k2, p2RookProtector], 'P1', 5);
    const dbgSpawn = dispatchDebugAction(dbgBase, {
      type: 'DEBUG_SPAWN_PIECE',
      owner: 'P2',
      pieceType: 'QUEEN',
      pos: algebraicToCoord('B2')!,
    });
    expect(dbgSpawn.ok).toBe(true);
    expect(dbgSpawn.state.inCheck).toBe('P1');
    expect(dbgSpawn.state.gameOver).toBe(true);
    expect(dbgSpawn.state.winner).toBe('P2');
    expect(dbgSpawn.state.winReason).toBe('CHECKMATE');
  });

  it('regression: distant Teleporter cannot save King from CHECKMATE, while adjacent Teleporter with safe landing prevents CHECKMATE', () => {
    // Non-SHOCKED King at A1, distant Teleporter at W1 -> P2 Queen moves C3->B2 (protected by B10 Rook) -> CHECKMATE!
    const k1 = mkPiece('k1', 'P1', 'KING', 'A1');
    const distantTp = mkPiece('tp1', 'P1', 'TELEPORTER', 'W1');
    const k2 = mkPiece('k2', 'P2', 'KING', 'M24');
    const p2RookProtector = mkPiece('r2', 'P2', 'ROOK', 'B10');
    const p2Queen = mkPiece('q2', 'P2', 'QUEEN', 'C3');

    const mateWithDistantTp = makeCustom(
      [k1, distantTp, k2, p2RookProtector, p2Queen],
      'P2',
      12
    );
    const res = dispatchAction(mateWithDistantTp, {
      type: 'MOVE',
      pieceId: 'q2',
      to: algebraicToCoord('B2')!,
    });
    expect(res.ok).toBe(true);
    expect(isCheckmate(res.state, 'P1')).toBe(true);
    expect(res.state.gameOver).toBe(true);
    expect(res.state.winner).toBe('P2');
    expect(res.state.winReason).toBe('CHECKMATE');

    // Adjacent Teleporter at E7 next to King at D7 checked by Rook at D20 (also covers C7/E7? Wait: Rook at D20 attacks D-file, Rook at C20 covers C-file, Rook at E20 covers E-file -> E6/F7 safe!)
    // Actually simpler: King at D7, adjacent Teleporter at E7, Rook at D15 checks D7 (and D6/D8), Pawns/Rooks block C7/C6/C8/E6/E8, leaving F7 (adjacent to E7!) safe -> NOT Checkmate, Teleporter rescues to F7!
    const rescueState = makeCustom(
      [
        mkPiece('k1', 'P1', 'KING', 'D7'),
        mkPiece('tp1', 'P1', 'TELEPORTER', 'E7'), // adjacent to D7!
        mkPiece('rC', 'P2', 'ROOK', 'C20'),
        mkPiece('rE', 'P2', 'ROOK', 'E20'),
        mkPiece('rD', 'P2', 'ROOK', 'D15'),
        mkPiece('k2', 'P2', 'KING', 'M24'),
      ],
      'P1',
      14
    );
    expect(isKingInCheck(rescueState, 'P1')).toBe(true);
    expect(isCheckmate(rescueState, 'P1')).toBe(false);
    const rescueRes = dispatchAction(rescueState, {
      type: 'TELEPORTER_EXTRACT',
      pieceId: 'tp1',
    });
    expect(rescueRes.ok).toBe(true);
    expect(isKingInCheck(rescueRes.state, 'P1')).toBe(false);
  });

  it('computes per-player match summary stats cleanly excluding debug actions', () => {
    let state = createInitialGameState();
    const p1Pawn = state.pieces.find(
      (p) => p.owner === 'P1' && p.type === 'PAWN' && sameCoord(p.pos, algebraicToCoord('I2')!)
    )!;
    const r1 = dispatchAction(state, {
      type: 'MOVE',
      pieceId: p1Pawn.id,
      to: algebraicToCoord('I4')!,
    });
    expect(r1.ok).toBe(true);
    state = r1.state;

    // Debug action should be excluded from player move counts
    const p1Banker = state.pieces.find((p) => p.owner === 'P1' && p.type === 'BANKER')!;
    const dbg = dispatchDebugAction(state, {
      type: 'DEBUG_SET_BANKER_COINS',
      pieceId: p1Banker.id,
      coins: 1500,
    });
    expect(dbg.ok).toBe(true);
    state = dbg.state;

    // P2 resigns
    const rResign = dispatchAction(state, { type: 'RESIGN' });
    expect(rResign.ok).toBe(true);
    state = rResign.state;

    const summary = computeMatchSummaryStats(state.history, state);
    expect(summary.P1.totalMoves).toBe(1);
    expect(summary.P2.totalMoves).toBe(1);
    expect(summary.P1.remainingPieces).toBe(48);
    expect(summary.P2.remainingPieces).toBe(48);
    expect(summary.P1.remainingCoins).toBe(1500);
    expect(summary.P2.remainingCoins).toBe(0);
    expect(summary.P1.keyMoveIndex).toBe(0);
  });
});
