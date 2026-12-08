import { describe, expect, it } from 'vitest';
import { algebraicToCoord, sameCoord } from '../src/engine/coords';
import { createInitialGameState, dispatchAction } from '../src/engine/engine';
import { findTeleporterLandingSquare, getSniperShootTargets } from '../src/engine/rules';
import { GameState, Piece, PieceType, PlayerId } from '../src/engine/types';

function makeState(pieces: Piece[], currentPlayer: PlayerId = 'P1', extra: Partial<GameState> = {}): GameState {
  const base = createInitialGameState();
  return {
    ...base,
    pieces,
    currentPlayer,
    ...extra,
  };
}

function p(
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
    behemothPhase: type === 'BEHEMOTH' ? 'EGGS' : undefined,
    mimicMoveset: type === 'MIMIC' ? 'MIMIC' : undefined,
    ...extra,
  };
}

describe('Special Mechanics & Interactions', () => {
  it('Banker kill reward, wallet isolation, and Lawyer 0/1/2 Banker asset seizure routing', () => {
    const bk1 = p('bk1', 'P1', 'BANKER', 'D4', { coins: 100 });
    const bk2 = p('bk2', 'P1', 'BANKER', 'U4', { coins: 0 });
    const enemyPawn = p('ep', 'P2', 'PAWN', 'E5');
    const enemyBanker1 = p('ebk1', 'P2', 'BANKER', 'Q10', { coins: 3200 });
    const enemyBanker2 = p('ebk2', 'P2', 'BANKER', 'R11', { coins: 1000 });
    const p1Lawyer = p('lw1', 'P1', 'LAWYER', 'Q9');
    const k1 = p('k1', 'P1', 'KING', 'M1');
    const k2 = p('k2', 'P2', 'KING', 'M24');

    const state = makeState([bk1, bk2, enemyPawn, enemyBanker1, enemyBanker2, p1Lawyer, k1, k2]);

    // P1 Banker kills pawn -> +500 only to bk1 (total 600)
    let res = dispatchAction(state, { type: 'MOVE', pieceId: 'bk1', to: algebraicToCoord('E5')! });
    expect(res.ok).toBe(true);
    expect(res.state.pieces.find((x) => x.id === 'bk1')!.coins).toBe(600);
    expect(res.state.pieces.find((x) => x.id === 'bk2')!.coins).toBe(0);

    // P2 dummy move
    res = dispatchAction(res.state, { type: 'MOVE', pieceId: 'k2', to: algebraicToCoord('M23')! });
    expect(res.ok).toBe(true);

    // 2 living Bankers: omitting seizeTargetBankerId MUST fail deterministically
    const ambiguous = dispatchAction(res.state, {
      type: 'MOVE',
      pieceId: 'lw1',
      to: algebraicToCoord('Q10')!,
    });
    expect(ambiguous.ok).toBe(false);

    // Explicit choice directs 3200 to bk1 (Banker 1) even though bk2 is physically closer!
    res = dispatchAction(res.state, {
      type: 'MOVE',
      pieceId: 'lw1',
      to: algebraicToCoord('Q10')!,
      seizeTargetBankerId: 'bk1',
    });
    expect(res.ok).toBe(true);
    expect(res.state.pieces.find((x) => x.id === 'ebk1')).toBeUndefined();
    expect(res.state.pieces.find((x) => x.id === 'bk1')!.coins).toBe(3800);
    expect(res.state.pieces.find((x) => x.id === 'bk2')!.coins).toBe(0);

    // Test 1 living Banker: auto-redirects without seizeTargetBankerId
    const stateOneBanker = makeState([
      p('bk2', 'P1', 'BANKER', 'U4', { coins: 50 }),
      p('ebk2', 'P2', 'BANKER', 'R11', { coins: 1000 }),
      p('lw1', 'P1', 'LAWYER', 'Q10'),
      k1,
      k2,
    ]);
    const autoRes = dispatchAction(stateOneBanker, {
      type: 'MOVE',
      pieceId: 'lw1',
      to: algebraicToCoord('R11')!,
    });
    expect(autoRes.ok).toBe(true);
    expect(autoRes.state.pieces.find((x) => x.id === 'bk2')!.coins).toBe(1050);

    // Test 0 living Bankers: seized coins are burned
    const stateZeroBanker = makeState([
      p('ebk2', 'P2', 'BANKER', 'R11', { coins: 1000 }),
      p('lw1', 'P1', 'LAWYER', 'Q10'),
      k1,
      k2,
    ]);
    const burnRes = dispatchAction(stateZeroBanker, {
      type: 'MOVE',
      pieceId: 'lw1',
      to: algebraicToCoord('R11')!,
    });
    expect(burnRes.ok).toBe(true);
    expect(burnRes.state.transactions.some((t) => t.type === 'BANKER_DEATH_BURN' && t.amount === -1000)).toBe(true);
  });

  it('Sniper 8-direction LoS hits first blocker (even friendly) and cannot move+shoot same turn', () => {
    const sniper = p('sn1', 'P1', 'SNIPER', 'L12');
    const friendFront = p('f1', 'P1', 'PAWN', 'L14');
    const enemyBehind = p('e1', 'P2', 'QUEEN', 'L16');
    const enemyDiag = p('e2', 'P2', 'ROOK', 'U21'); // 9 diag steps: L(11)+9=U(20), 12+9=21
    const tooFar = p('e3', 'P2', 'PAWN', 'L22'); // 10 steps north (also behind friendFront)
    const k1 = p('k1', 'P1', 'KING', 'A1');
    const k2 = p('k2', 'P2', 'KING', 'X24');

    const state = makeState([sniper, friendFront, enemyBehind, enemyDiag, tooFar, k1, k2]);
    const targets = getSniperShootTargets(sniper, state.pieces);
    expect(targets.some((t) => t.id === 'f1')).toBe(true);
    expect(targets.some((t) => t.id === 'e1')).toBe(false); // shielded by f1
    expect(targets.some((t) => t.id === 'e2')).toBe(true); // 9 steps diagonal

    // Shooting enemyDiag consumes turn
    const res = dispatchAction(state, {
      type: 'SNIPER_SHOOT',
      pieceId: 'sn1',
      target: algebraicToCoord('U21')!,
    });
    expect(res.ok).toBe(true);
    expect(res.state.currentPlayer).toBe('P2');
    expect(res.state.pieces.some((x) => x.id === 'e2')).toBe(false);
    expect(sameCoord(res.state.pieces.find((x) => x.id === 'sn1')!.pos, algebraicToCoord('L12')!)).toBe(true);
  });

  it('Wizard requires 5 kills, 2500 coins, adjacent empty square, and excludes Holy Pieces', () => {
    const wizLow = p('w1', 'P1', 'WIZARD', 'H5', { kills: 4 });
    const bk = p('bk1', 'P1', 'BANKER', 'D1', { coins: 3000 });
    const deadQueen = p('dq', 'P1', 'QUEEN', 'L1');
    const deadNinja = p('dn', 'P1', 'NINJA', 'A1');
    const k1 = p('k1', 'P1', 'KING', 'M1');
    const k2 = p('k2', 'P2', 'KING', 'M24');

    const stateLow = makeState([wizLow, bk, k1, k2], 'P1', { graveyard: [deadQueen, deadNinja] });
    const failKills = dispatchAction(stateLow, {
      type: 'WIZARD_REVIVE',
      pieceId: 'w1',
      deadPieceId: 'dn',
      target: algebraicToCoord('H6')!,
      bankerId: 'bk1',
    });
    expect(failKills.ok).toBe(false);

    const wizReady = p('w1', 'P1', 'WIZARD', 'H5', { kills: 5 });
    const stateReady = makeState([wizReady, bk, k1, k2], 'P1', { graveyard: [deadQueen, deadNinja] });

    // Cannot revive Holy Queen
    const failQueen = dispatchAction(stateReady, {
      type: 'WIZARD_REVIVE',
      pieceId: 'w1',
      deadPieceId: 'dq',
      target: algebraicToCoord('H6')!,
      bankerId: 'bk1',
    });
    expect(failQueen.ok).toBe(false);

    // Revives Ninja within 1 square and deducts 2500 coins
    const okRevive = dispatchAction(stateReady, {
      type: 'WIZARD_REVIVE',
      pieceId: 'w1',
      deadPieceId: 'dn',
      target: algebraicToCoord('H6')!,
      bankerId: 'bk1',
    });
    expect(okRevive.ok).toBe(true);
    expect(okRevive.state.pieces.some((x) => x.id === 'dn')).toBe(true);
    expect(okRevive.state.pieces.find((x) => x.id === 'bk1')!.coins).toBe(500);
  });

  it('Nuclear 5x5 detonation evolves Behemoth and spares Aegis-protected units', () => {
    const nuke = p('nk1', 'P1', 'NUKE', 'L12');
    const bk = p('bk1', 'P1', 'BANKER', 'D1', { coins: 4000 });
    const gz = p('gz1', 'P1', 'BEHEMOTH', 'M13', { behemothPhase: 'EGGS' });
    const aegis = p('ae1', 'P2', 'AEGIS', 'N12'); // enemy Aegis protects itself and M12/N13
    const protectedAlly = p('pa', 'P1', 'PAWN', 'N13'); // adjacent to enemy Aegis -> protected!
    const unprotectedEnemy = p('ue', 'P2', 'ROOK', 'J10'); // inside 5x5 (dist 2), not protected
    const k1 = p('k1', 'P1', 'KING', 'M1');
    const k2 = p('k2', 'P2', 'KING', 'M24');

    const state = makeState([nuke, bk, gz, aegis, protectedAlly, unprotectedEnemy, k1, k2]);
    const res = dispatchAction(state, {
      type: 'NUKE_DETONATE',
      pieceId: 'nk1',
      bankerId: 'bk1',
    });
    expect(res.ok).toBe(true);
    expect(res.state.pieces.find((x) => x.id === 'bk1')!.coins).toBe(0);
    expect(res.state.pieces.find((x) => x.id === 'nk1')).toBeUndefined(); // self-destroyed
    expect(res.state.pieces.find((x) => x.id === 'ue')).toBeUndefined(); // destroyed
    expect(res.state.pieces.find((x) => x.id === 'ae1')).toBeDefined(); // Aegis survived
    expect(res.state.pieces.find((x) => x.id === 'pa')).toBeDefined(); // Protected by Aegis
    const gzAfter = res.state.pieces.find((x) => x.id === 'gz1')!;
    expect(gzAfter.behemothPhase).toBe('AWAKENED'); // Evolved!
  });

  it('Behemoth Atomic Line Sweep costs 5000, sweeps 1 chosen direction only, and stops two-way at Aegis', () => {
    const gz = p('gz1', 'P1', 'BEHEMOTH', 'L12', { behemothPhase: 'AWAKENED' });
    const bk = p('bk1', 'P1', 'BANKER', 'D1', { coins: 10000 });
    const untouchedLeft = p('v1', 'P1', 'PAWN', 'H12'); // opposite direction -> untouched!
    const untouchedUp = p('v2', 'P2', 'PAWN', 'L16'); // perpendicular -> untouched!
    const aegisRight = p('ae1', 'P1', 'AEGIS', 'O12'); // allied Aegis blocks RIGHT sweep
    const shieldedBehind = p('e1', 'P2', 'QUEEN', 'R12'); // behind Aegis -> survives!
    const victimRightBeforeAegis = p('e2', 'P2', 'ROOK', 'M12'); // RIGHT before Aegis -> dies!
    const enemyAegisUp = p('ae2', 'P2', 'AEGIS', 'L18'); // enemy Aegis blocks UP sweep
    const behindEnemyAegisUp = p('e3', 'P2', 'ROOK', 'L20'); // behind enemy Aegis -> survives!
    const k1 = p('k1', 'P1', 'KING', 'M1');
    const k2 = p('k2', 'P2', 'KING', 'M24');

    const state = makeState([
      gz,
      bk,
      untouchedLeft,
      untouchedUp,
      aegisRight,
      shieldedBehind,
      victimRightBeforeAegis,
      enemyAegisUp,
      behindEnemyAegisUp,
      k1,
      k2,
    ]);

    // 1. Sweep RIGHT: kills M12, stops at allied Aegis O12, spares R12, leaves H12 (LEFT) & L16 (UP) untouched
    let res = dispatchAction(state, {
      type: 'BEHEMOTH_SWEEP',
      pieceId: 'gz1',
      direction: 'RIGHT',
      bankerId: 'bk1',
    });
    expect(res.ok).toBe(true);
    expect(res.state.pieces.find((x) => x.id === 'bk1')!.coins).toBe(5000);
    expect(res.state.pieces.find((x) => x.id === 'e2')).toBeUndefined();
    expect(res.state.pieces.find((x) => x.id === 'v1')).toBeDefined();
    expect(res.state.pieces.find((x) => x.id === 'v2')).toBeDefined();
    expect(res.state.pieces.find((x) => x.id === 'ae1')).toBeDefined();
    expect(res.state.pieces.find((x) => x.id === 'e1')).toBeDefined();

    // 2. Sweep UP: kills L16, stops at enemy Aegis L18, spares L20
    res = dispatchAction(
      { ...res.state, currentPlayer: 'P1' },
      {
        type: 'BEHEMOTH_SWEEP',
        pieceId: 'gz1',
        direction: 'UP',
        bankerId: 'bk1',
      }
    );
    expect(res.ok).toBe(true);
    expect(res.state.pieces.find((x) => x.id === 'bk1')!.coins).toBe(0);
    expect(res.state.pieces.find((x) => x.id === 'v2')).toBeUndefined();
    expect(res.state.pieces.find((x) => x.id === 'ae2')).toBeDefined();
    expect(res.state.pieces.find((x) => x.id === 'e3')).toBeDefined();
  });

  it('Gambler Wager Dash & All-In Strike success/failure + Exhausted expiry', () => {
    const gambler = p('gm1', 'P1', 'GAMBLER', 'L10');
    const bk = p('bk1', 'P1', 'BANKER', 'D1', { coins: 5000 });
    const enemyFar = p('e1', 'P2', 'PAWN', 'L15'); // 5 steps away
    const k1 = p('k1', 'P1', 'KING', 'M1');
    const k2 = p('k2', 'P2', 'KING', 'M24');

    // Wager Dash win: -1000 + (1000 + 1500) = +1500 net => 6500
    let res = dispatchAction(makeState([gambler, bk, enemyFar, k1, k2]), {
      type: 'GAMBLER_WAGER_DASH',
      pieceId: 'gm1',
      to: algebraicToCoord('L15')!,
      bankerId: 'bk1',
    });
    expect(res.ok).toBe(true);
    expect(res.state.pieces.find((x) => x.id === 'bk1')!.coins).toBe(6500);

    // Wager Dash miss: -1000 burned => 5500
    res = dispatchAction(
      { ...res.state, currentPlayer: 'P1' },
      {
        type: 'GAMBLER_WAGER_DASH',
        pieceId: 'gm1',
        to: algebraicToCoord('L18')!,
        bankerId: 'bk1',
      }
    );
    expect(res.ok).toBe(true);
    expect(res.state.pieces.find((x) => x.id === 'bk1')!.coins).toBe(5500);

    // All-In Strike fail (empty square L19): -2000 burned => 3500 + EXHAUSTED on next P1 turn
    res = dispatchAction(
      { ...res.state, currentPlayer: 'P1' },
      {
        type: 'GAMBLER_ALL_IN',
        pieceId: 'gm1',
        target: algebraicToCoord('L19')!,
        bankerId: 'bk1',
      }
    );
    expect(res.ok).toBe(true);
    expect(res.state.pieces.find((x) => x.id === 'bk1')!.coins).toBe(3500);
    expect(res.state.pieces.find((x) => x.id === 'gm1')!.statusEffects).toContain('EXHAUSTED');

    // P2 moves
    res = dispatchAction(res.state, { type: 'MOVE', pieceId: 'k2', to: algebraicToCoord('M23')! });
    expect(res.ok).toBe(true);

    // On P1's next turn, Gambler cannot act
    const blocked = dispatchAction(res.state, {
      type: 'MOVE',
      pieceId: 'gm1',
      to: algebraicToCoord('L19')!,
    });
    expect(blocked.ok).toBe(false);

    // Another P1 piece moves, ending P1's turn -> EXHAUSTED clears!
    res = dispatchAction(res.state, { type: 'MOVE', pieceId: 'k1', to: algebraicToCoord('M2')! });
    expect(res.ok).toBe(true);
    expect(res.state.pieces.find((x) => x.id === 'gm1')!.statusEffects).not.toContain('EXHAUSTED');

    // All-In Strike win on adjacent enemy: -2000 + 4000 = +2000 net => 5500
    const enemyAdj = p('e2', 'P2', 'ROOK', 'L19');
    const stateWinAllIn = makeState([
      p('gm1', 'P1', 'GAMBLER', 'L18'),
      p('bk1', 'P1', 'BANKER', 'D1', { coins: 3500 }),
      enemyAdj,
      k1,
      k2,
    ]);
    const resWin = dispatchAction(stateWinAllIn, {
      type: 'GAMBLER_ALL_IN',
      pieceId: 'gm1',
      target: algebraicToCoord('L19')!,
      bankerId: 'bk1',
    });
    expect(resWin.ok).toBe(true);
    expect(resWin.state.pieces.find((x) => x.id === 'bk1')!.coins).toBe(5500);
    expect(resWin.state.pieces.some((x) => x.id === 'e2')).toBe(false);
  });

  it('Saboteur 3-mine limit, friendly fire, King pushback + SHOCKED blocking Teleporter, and Aegis shield', () => {
    const sab = p('sb1', 'P1', 'SABOTEUR', 'S10');
    const bk = p('bk1', 'P1', 'BANKER', 'D1', { coins: 4000 });
    const allyPawn = p('ap', 'P1', 'PAWN', 'Q11');
    const tp = p('tp1', 'P2', 'TELEPORTER', 'T14');
    const k1 = p('k1', 'P1', 'KING', 'M1');
    const k2 = p('k2', 'P2', 'KING', 'S13');

    let state = makeState([sab, bk, allyPawn, tp, k1, k2]);

    // Plant 4 mines: 1st at R12, 2nd at S12, 3rd at T12, 4th at T11 -> 1st removed without detonation
    for (const sq of ['R12', 'S12', 'T12', 'T11']) {
      state.currentPlayer = 'P1';
      const r = dispatchAction(state, {
        type: 'SABOTEUR_PLANT_MINE',
        pieceId: 'sb1',
        target: algebraicToCoord(sq)!,
        bankerId: 'bk1',
      });
      expect(r.ok).toBe(true);
      state = r.state;
    }
    expect(state.mines.length).toBe(3);
    expect(state.mines.some((m) => sameCoord(m.pos, algebraicToCoord('R12')!))).toBe(false);
    expect(state.pieces.find((x) => x.id === 'bk1')!.coins).toBe(800);

    // P2 King steps onto S12 mine -> pushed back to S13 and becomes SHOCKED
    let res = dispatchAction(state, {
      type: 'MOVE',
      pieceId: 'k2',
      to: algebraicToCoord('S12')!,
    });
    expect(res.ok).toBe(true);
    const k2After = res.state.pieces.find((x) => x.id === 'k2')!;
    expect(sameCoord(k2After.pos, algebraicToCoord('S13')!)).toBe(true);
    expect(k2After.statusEffects).toContain('SHOCKED');

    // P1 moves
    res = dispatchAction(res.state, { type: 'MOVE', pieceId: 'k1', to: algebraicToCoord('M2')! });
    expect(res.ok).toBe(true);

    // P2 Teleporter cannot extract SHOCKED King
    const blockedTp = dispatchAction(res.state, { type: 'TELEPORTER_EXTRACT', pieceId: 'tp1' });
    expect(blockedTp.ok).toBe(false);

    // P1 Pawn steps on own mine at T12 -> wait: allyPawn is at R11, let's plant mine at R12 and walk onto it
    const stateFF = makeState([
      p('ap', 'P1', 'PAWN', 'R11'),
      p('k1', 'P1', 'KING', 'M1'),
      p('k2', 'P2', 'KING', 'M24'),
    ], 'P1', {
      mines: [{ id: 'm1', owner: 'P1', pos: algebraicToCoord('R12')!, plantedTurn: 1 }],
    });
    const ffRes = dispatchAction(stateFF, {
      type: 'MOVE',
      pieceId: 'ap',
      to: algebraicToCoord('R12')!,
    });
    expect(ffRes.ok).toBe(true);
    expect(ffRes.state.pieces.some((x) => x.id === 'ap')).toBe(false); // friendly fire death!

    // Aegis protection prevents mine detonation harm
    const stateAegisMine = makeState([
      p('ap', 'P1', 'PAWN', 'R11'),
      p('ae', 'P1', 'AEGIS', 'S12'), // protects R12
      p('k1', 'P1', 'KING', 'M1'),
      p('k2', 'P2', 'KING', 'M24'),
    ], 'P1', {
      mines: [{ id: 'm1', owner: 'P2', pos: algebraicToCoord('R12')!, plantedTurn: 1 }],
    });
    const aegisRes = dispatchAction(stateAegisMine, {
      type: 'MOVE',
      pieceId: 'ap',
      to: algebraicToCoord('R12')!,
    });
    expect(aegisRes.ok).toBe(true);
    expect(aegisRes.state.pieces.some((x) => x.id === 'ap')).toBe(true);
  });

  it('Teleporter Emergency Extraction requires 1-square adjacency to King and locks nearest empty square', () => {
    const tp = p('tp1', 'P1', 'TELEPORTER', 'B2');
    const blocker = p('b1', 'P1', 'PAWN', 'B1'); // occupies closest south square
    const k2 = p('k2', 'P2', 'KING', 'M24');

    // Distant King at M12 cannot be extracted by Teleporter at B2
    const distantState = makeState([tp, blocker, p('k1', 'P1', 'KING', 'M12'), k2]);
    const distantFail = dispatchAction(distantState, {
      type: 'TELEPORTER_EXTRACT',
      pieceId: 'tp1',
    });
    expect(distantFail.ok).toBe(false);

    // Adjacent King at C3 (Chebyshev distance 1 from B2) succeeds and lands on A2
    const adjacentState = makeState([tp, blocker, p('k1', 'P1', 'KING', 'C3'), k2]);
    const expected = findTeleporterLandingSquare(adjacentState.pieces, tp.pos, 'P1')!;
    expect(expected).toBeDefined();
    // Euclidean distance 1 candidates: A2 (0,1), C2 (2,1), B3 (1,2). Tie-breaker favors lower row (row=1 => A2 or C2, then col=0 => A2!)
    expect(sameCoord(expected, algebraicToCoord('A2')!)).toBe(true);

    const res = dispatchAction(adjacentState, { type: 'TELEPORTER_EXTRACT', pieceId: 'tp1' });
    expect(res.ok).toBe(true);
    expect(sameCoord(res.state.pieces.find((x) => x.id === 'k1')!.pos, algebraicToCoord('A2')!)).toBe(true);
  });

  it('Mimic copies base moveset, excludes Holy Pieces, and resets vs enemy Mimic', () => {
    const mimic1 = p('m1', 'P1', 'MIMIC', 'T10');
    const enemyKnight = p('en', 'P2', 'KNIGHT', 'U11');
    const enemyQueen = p('eq', 'P2', 'QUEEN', 'T11');
    const enemyMimic = p('m2', 'P2', 'MIMIC', 'W12');
    const k1 = p('k1', 'P1', 'KING', 'M1');
    const k2 = p('k2', 'P2', 'KING', 'M24');

    const state = makeState([mimic1, enemyKnight, enemyQueen, enemyMimic, k1, k2]);

    // Cannot capture Queen
    const failHoly = dispatchAction(state, {
      type: 'MOVE',
      pieceId: 'm1',
      to: algebraicToCoord('T11')!,
    });
    expect(failHoly.ok).toBe(false);

    // Captures Knight -> adopts KNIGHT moveset
    let res = dispatchAction(state, {
      type: 'MOVE',
      pieceId: 'm1',
      to: algebraicToCoord('U11')!,
    });
    expect(res.ok).toBe(true);
    expect(res.state.pieces.find((x) => x.id === 'm1')!.mimicMoveset).toBe('KNIGHT');

    // P2 dummy move
    res = dispatchAction(res.state, { type: 'MOVE', pieceId: 'k2', to: algebraicToCoord('M23')! });
    expect(res.ok).toBe(true);

    // Mimic jumps like Knight from U11 (+2, +1) -> W12 to capture enemy Mimic -> resets to MIMIC!
    res = dispatchAction(res.state, {
      type: 'MOVE',
      pieceId: 'm1',
      to: algebraicToCoord('W12')!,
    });
    expect(res.ok).toBe(true);
    expect(res.state.pieces.find((x) => x.id === 'm1')!.mimicMoveset).toBe('MIMIC');
  });

  it('Mimic copies Sniper hollow 3x3 moveset without copying 9-range LoS shooting', () => {
    const mimic = p('m1', 'P1', 'MIMIC', 'L11');
    const sniper = p('sn2', 'P2', 'SNIPER', 'L12');
    const k1 = p('k1', 'P1', 'KING', 'A1');
    const k2 = p('k2', 'P2', 'KING', 'X24');

    const state = makeState([mimic, sniper, k1, k2]);
    const res = dispatchAction(state, {
      type: 'MOVE',
      pieceId: 'm1',
      to: algebraicToCoord('L12')!,
    });
    expect(res.ok).toBe(true);
    const mimicAfter = res.state.pieces.find((x) => x.id === 'm1')!;
    expect(mimicAfter.mimicMoveset).toBe('SNIPER');

    // Cannot shoot with SNIPER_SHOOT
    const failShoot = dispatchAction(
      { ...res.state, currentPlayer: 'P1' },
      { type: 'SNIPER_SHOOT', pieceId: 'm1', target: algebraicToCoord('X24')! }
    );
    expect(failShoot.ok).toBe(false);
  });
});
