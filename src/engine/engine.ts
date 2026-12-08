import { BalanceConfig, DEFAULT_BALANCE_CONFIG } from '../config/balanceConfig';
import { createInitialPieces } from '../config/boardPreset';
import { analyzeMove } from './analyzer';
import {
  chebyshevDist,
  coordKey,
  coordToAlgebraic,
  isValidCoord,
  opponentOf,
  sameCoord,
} from './coords';
import {
  applyBankerDelta,
  computeGamblerAllInPayout,
  getLivingBankers,
  recordBurnTransaction,
} from './economy';
import {
  canBehemothSweepResolveCheck,
  canNukeResolveCheck,
  canUseTeleporterExtraction,
  canWizardRevive,
  getGamblerAllInTargets,
  getGamblerWagerDashTargets,
  getBehemothSweepAffectedSquares,
  getLegalActions,
  getLegalMoves,
  getNuclearBlastAffectedSquares,
  getSaboteurPlantTargets,
  getSniperShootTargets,
  getWizardReviveSquares,
  hasAnyLegalAction,
  isKingInCheck,
  isPieceExhausted,
  isSquareProtectedByAegis,
} from './rules';
import {
  ActionResult,
  Coord,
  DebugAction,
  EconomyTransaction,
  GameSnapshot,
  GameState,
  HiddenMine,
  HOLY_PIECES,
  MoveLogEntry,
  Piece,
  PieceType,
  PlayerAction,
  PlayerId,
  PromotionPieceType,
  StatusEffect,
} from './types';
import { validateGameSnapshot } from './validation';

const PROMOTION_TYPES: ReadonlySet<PromotionPieceType> = new Set([
  'QUEEN',
  'ROOK',
  'BISHOP',
  'KNIGHT',
]);

export function clonePiece(p: Piece): Piece {
  return {
    ...p,
    pos: { ...p.pos },
    statusEffects: [...p.statusEffects],
    statusDurations: p.statusDurations ? { ...p.statusDurations } : undefined,
  };
}

export function cloneSnapshot(s: GameSnapshot): GameSnapshot {
  return {
    pieces: s.pieces.map(clonePiece),
    graveyard: s.graveyard.map(clonePiece),
    mines: s.mines.map((m) => ({ ...m, pos: { ...m.pos } })),
    currentPlayer: s.currentPlayer,
    turnNumber: s.turnNumber,
    inCheck: s.inCheck ?? null,
    gameOver: Boolean(s.gameOver),
    winner: s.winner,
    winReason: s.winReason,
    transactions: s.transactions.map((t) => ({ ...t })),
    nextIdCounter: s.nextIdCounter,
  };
}

export function createInitialGameState(): GameState {
  const snapshot: GameSnapshot = {
    pieces: createInitialPieces(),
    graveyard: [],
    mines: [],
    currentPlayer: 'P1',
    turnNumber: 1,
    inCheck: null,
    gameOver: false,
    winner: null,
    winReason: null,
    transactions: [],
    nextIdCounter: 1,
  };

  return {
    ...snapshot,
    history: [],
    future: [],
  };
}

function allocId(snapshot: GameSnapshot, prefix: string): string {
  const id = `${prefix}_${snapshot.nextIdCounter}`;
  snapshot.nextIdCounter += 1;
  return id;
}

function addStatusEffect(
  piece: Piece,
  status: StatusEffect,
  actingPlayer: PlayerId
): void {
  if (!piece.statusEffects.includes(status)) {
    piece.statusEffects.push(status);
  }
  if (!piece.statusDurations) piece.statusDurations = {};
  // If applied during own turn, expires at the end of owner's NEXT turn (2 ticks).
  // If applied during opponent's turn, expires at the end of owner's upcoming turn (1 tick).
  piece.statusDurations[status] = piece.owner === actingPlayer ? 2 : 1;
}

function tickOwnerStatusesAtEndOfTurn(pieces: Piece[], owner: PlayerId): void {
  for (const piece of pieces) {
    if (piece.owner !== owner || piece.statusEffects.length === 0) continue;
    const nextEffects: StatusEffect[] = [];
    const nextDurations: Partial<Record<StatusEffect, number>> = {};

    for (const st of piece.statusEffects) {
      const rem = (piece.statusDurations?.[st] ?? 1) - 1;
      if (rem > 0) {
        nextEffects.push(st);
        nextDurations[st] = rem;
      }
    }

    piece.statusEffects = nextEffects;
    piece.statusDurations = nextDurations;
  }
}

interface ExecuteOptions {
  skipEndCheck?: boolean;
  skipHiddenMines?: boolean;
}

function buildActionSummary(
  action: PlayerAction,
  pieces: readonly Piece[]
): string {
  if (action.type === 'RESIGN') return 'Resign';
  const piece = pieces.find((p) => p.id === action.pieceId);
  const name = piece ? `${piece.type}@${coordToAlgebraic(piece.pos)}` : action.pieceId;
  switch (action.type) {
    case 'MOVE':
      return `${name} → ${coordToAlgebraic(action.to)}`;
    case 'SNIPER_SHOOT':
      return `${name} ⌖ ${coordToAlgebraic(action.target)}`;
    case 'TELEPORTER_EXTRACT':
      return `${name} ⇄ Extract King`;
    case 'WIZARD_REVIVE':
      return `${name} ✦ Revive@${coordToAlgebraic(action.target)}`;
    case 'NUKE_DETONATE':
      return `${name} ☢ Detonate`;
    case 'BEHEMOTH_SWEEP':
      return `${name} ⚡ Sweep ${action.direction}`;
    case 'GAMBLER_WAGER_DASH':
      return `${name} 🎲 Dash → ${coordToAlgebraic(action.to)}`;
    case 'GAMBLER_ALL_IN':
      return `${name} 💥 All-In@${coordToAlgebraic(action.target)}`;
    case 'SABOTEUR_PLANT_MINE':
      return `${name} 💣 Plant@${coordToAlgebraic(action.target)}`;
  }
}

export function getValidatedRescueActions(
  snapshot: Pick<
    GameSnapshot,
    | 'pieces'
    | 'graveyard'
    | 'mines'
    | 'currentPlayer'
    | 'turnNumber'
    | 'inCheck'
    | 'gameOver'
    | 'winner'
    | 'winReason'
    | 'transactions'
    | 'nextIdCounter'
  >,
  player: PlayerId,
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): PlayerAction[] {
  const simState: GameState = {
    ...cloneSnapshot(snapshot),
    currentPlayer: player,
    gameOver: false,
    winner: null,
    winReason: null,
    history: [],
    future: [],
  };

  const candidates = getLegalActions(simState, player, config);
  const livingBankers = getLivingBankers(simState.pieces, player);
  const validRescues: PlayerAction[] = [];

  for (const cand of candidates) {
    let runnableAction: PlayerAction = cand;
    if (cand.type === 'MOVE' && livingBankers.length >= 2) {
      const mover = simState.pieces.find((p) => p.id === cand.pieceId);
      const target = simState.pieces.find((p) => sameCoord(p.pos, cand.to));
      if (
        mover?.type === 'LAWYER' &&
        target?.type === 'BANKER' &&
        target.owner !== player &&
        (target.coins ?? 0) > 0
      ) {
        runnableAction = { ...cand, seizeTargetBankerId: livingBankers[0].id };
      }
    }

    const res = executeActionCore(simState, runnableAction, config, {
      skipEndCheck: true,
      skipHiddenMines: true,
    });
    if (res.ok && !isKingInCheck(res.state, player, config)) {
      validRescues.push(runnableAction);
    }
  }

  return validRescues;
}

export function getRescueActionSummaries(
  snapshot: GameSnapshot,
  player: PlayerId,
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): string[] {
  return getValidatedRescueActions(snapshot, player, config).map((act) =>
    buildActionSummary(act, snapshot.pieces)
  );
}

export function isCheckmate(
  snapshot: GameSnapshot,
  player: PlayerId,
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): boolean {
  if (!isKingInCheck(snapshot, player, config)) return false;
  return getValidatedRescueActions(snapshot, player, config).length === 0;
}

function evaluateEndOrCheckState(
  snapshot: GameSnapshot,
  actingPlayer: PlayerId,
  isDebug: boolean,
  events: string[],
  config: BalanceConfig
): void {
  if (snapshot.winReason === 'RESIGN' && snapshot.gameOver) {
    return;
  }

  const playerToCheck = snapshot.currentPlayer;
  const enemy = opponentOf(playerToCheck);
  const inCheckCurrent = isKingInCheck(snapshot, playerToCheck, config);

  if (inCheckCurrent) {
    const rescueActions = getValidatedRescueActions(snapshot, playerToCheck, config);
    if (rescueActions.length === 0) {
      snapshot.inCheck = playerToCheck;
      snapshot.gameOver = true;
      snapshot.winner = isDebug ? enemy : actingPlayer;
      snapshot.winReason = 'CHECKMATE';
      events.push(`CHECKMATE! ${snapshot.winner} wins by CHECKMATE.`);
      return;
    }

    snapshot.inCheck = playerToCheck;
    snapshot.gameOver = false;
    snapshot.winner = null;
    snapshot.winReason = null;
    if (!isDebug) {
      events.push(
        `${playerToCheck} KING is in CHECK (${rescueActions.length} legal rescue action(s)).`
      );
    }
    return;
  }

  // Also check if in Debug mode the opponent was placed into Checkmate
  if (isDebug && isKingInCheck(snapshot, enemy, config)) {
    const enemyRescues = getValidatedRescueActions(snapshot, enemy, config);
    if (enemyRescues.length === 0) {
      snapshot.inCheck = enemy;
      snapshot.gameOver = true;
      snapshot.winner = playerToCheck;
      snapshot.winReason = 'CHECKMATE';
      events.push(`CHECKMATE! ${snapshot.winner} wins by CHECKMATE.`);
      return;
    }
    snapshot.inCheck = enemy;
    snapshot.gameOver = false;
    snapshot.winner = null;
    snapshot.winReason = null;
    return;
  }

  const hasMoveCurrent = hasAnyLegalAction(snapshot, playerToCheck, config);
  if (!hasMoveCurrent) {
    snapshot.inCheck = null;
    snapshot.gameOver = true;
    snapshot.winner = 'DRAW';
    snapshot.winReason = 'STALEMATE';
    events.push(`STALEMATE! ${playerToCheck} has no legal actions.`);
    return;
  }

  snapshot.gameOver = false;
  snapshot.winner = null;
  snapshot.winReason = null;
  snapshot.inCheck = isKingInCheck(snapshot, enemy, config) ? enemy : null;
}

function eliminatePiece(
  snapshot: GameSnapshot,
  victimId: string,
  killer: Piece | null,
  events: string[],
  reasonLabel: string,
  config: BalanceConfig,
  seizeTargetBankerId?: string
): void {
  const idx = snapshot.pieces.findIndex((p) => p.id === victimId);
  if (idx === -1) return;
  if (snapshot.pieces[idx].type === 'KING') {
    // Kings cannot be eliminated or removed from the board
    return;
  }
  const [victim] = snapshot.pieces.splice(idx, 1);

  if (killer) {
    const killerInBoard = snapshot.pieces.find((p) => p.id === killer.id);
    if (killerInBoard) {
      killerInBoard.kills += 1;
    }
  }

  // Handle Banker wallet on death
  if (victim.type === 'BANKER') {
    const victimCoins = victim.coins ?? 0;
    if (victimCoins > 0) {
      if (killer && killer.type === 'LAWYER' && killer.owner !== victim.owner) {
        const alliedBankers = getLivingBankers(snapshot.pieces, killer.owner);
        const targetBanker =
          alliedBankers.length === 1
            ? alliedBankers[0]
            : alliedBankers.find((b) => b.id === seizeTargetBankerId) ?? null;

        if (targetBanker) {
          const modeNote =
            alliedBankers.length === 1 ? 'auto-directed to sole Banker' : 'directed by player';
          applyBankerDelta(
            snapshot.pieces,
            snapshot.transactions,
            () => allocId(snapshot, 'tx'),
            {
              turn: snapshot.turnNumber,
              player: killer.owner,
              bankerId: targetBanker.id,
              type: 'LAWYER_SEIZURE',
              delta: victimCoins,
              reason: `Lawyer ${killer.id} seized ${victimCoins} coins from enemy Banker ${victim.id} (${modeNote}: ${targetBanker.id})`,
            }
          );
          events.push(
            `Lawyer seized ${victimCoins} coins from ${victim.owner} Banker into ${targetBanker.id} (${modeNote}).`
          );
        } else {
          recordBurnTransaction(
            snapshot.transactions,
            () => allocId(snapshot, 'tx'),
            {
              turn: snapshot.turnNumber,
              player: victim.owner,
              bankerId: victim.id,
              type: 'BANKER_DEATH_BURN',
              amountBurned: victimCoins,
              reason: `Lawyer eliminated Banker ${victim.id} with no living allied Banker; ${victimCoins} coins burned`,
              resultingBalance: 0,
            }
          );
          events.push(
            `Lawyer eliminated ${victim.owner} Banker; ${victimCoins} coins burned (no allied Banker).`
          );
        }
      } else {
        recordBurnTransaction(
          snapshot.transactions,
          () => allocId(snapshot, 'tx'),
          {
            turn: snapshot.turnNumber,
            player: victim.owner,
            bankerId: victim.id,
            type: 'BANKER_DEATH_BURN',
            amountBurned: victimCoins,
            reason: `Banker ${victim.id} eliminated (${reasonLabel}); ${victimCoins} coins burned`,
            resultingBalance: 0,
          }
        );
        events.push(`${victim.owner} Banker lost ${victimCoins} coins upon elimination.`);
      }
    }
    victim.coins = 0;
  }

  // Banker kill reward if killer is a living Banker (even if Banker killed enemy)
  if (killer && killer.type === 'BANKER' && killer.owner !== victim.owner) {
    const livingKiller = snapshot.pieces.find((p) => p.id === killer.id);
    if (livingKiller) {
      applyBankerDelta(
        snapshot.pieces,
        snapshot.transactions,
        () => allocId(snapshot, 'tx'),
        {
          turn: snapshot.turnNumber,
          player: killer.owner,
          bankerId: killer.id,
          type: 'BANKER_KILL_REWARD',
          delta: config.bankerKillReward,
          reason: `Banker ${killer.id} eliminated ${victim.type}`,
        }
      );
      events.push(
        `Banker ${killer.id} earned +${config.bankerKillReward} coins.`
      );
    }
  }

  snapshot.graveyard.push(victim);
  events.push(
    `${victim.owner} ${victim.type} at ${coordToAlgebraic(victim.pos)} eliminated (${reasonLabel}).`
  );
}

function resolveMineAtLanding(
  snapshot: GameSnapshot,
  moverId: string,
  fromPos: Coord | null,
  actingPlayer: PlayerId,
  events: string[],
  config: BalanceConfig,
  depth = 0
): void {
  if (depth > 4) return;
  const mover = snapshot.pieces.find((p) => p.id === moverId);
  if (!mover) return;

  const mineIdx = snapshot.mines.findIndex((m) => sameCoord(m.pos, mover.pos));
  if (mineIdx === -1) return;

  const mine = snapshot.mines[mineIdx];

  // Check Aegis protection
  if (isSquareProtectedByAegis(snapshot.pieces, mover.pos, config)) {
    snapshot.mines.splice(mineIdx, 1);
    events.push(
      `Saboteur mine at ${coordToAlgebraic(mover.pos)} neutralized by active Aegis barrier.`
    );
    return;
  }

  // Trigger mine (consume)
  snapshot.mines.splice(mineIdx, 1);
  const isFriendlyFire = mine.owner === mover.owner;

  if (mover.type === 'KING') {
    addStatusEffect(mover, 'SHOCKED', actingPlayer);
    let pushDest: Coord | null = null;
    if (fromPos) {
      const stepCol = Math.sign(mover.pos.col - fromPos.col);
      const stepRow = Math.sign(mover.pos.row - fromPos.row);
      if (stepCol !== 0 || stepRow !== 0) {
        const candidate = {
          col: mover.pos.col - stepCol,
          row: mover.pos.row - stepRow,
        };
        const occupied = snapshot.pieces.some((p) => sameCoord(p.pos, candidate));
        if (isValidCoord(candidate) && !occupied) {
          pushDest = candidate;
        }
      }
    }

    const oldPos = { ...mover.pos };
    if (pushDest) {
      mover.pos = pushDest;
      events.push(
        `${mover.owner} KING triggered ${isFriendlyFire ? 'friendly-fire ' : ''}mine at ${coordToAlgebraic(oldPos)}, pushed back to ${coordToAlgebraic(pushDest)}, and became SHOCKED!`
      );
      resolveMineAtLanding(
        snapshot,
        mover.id,
        oldPos,
        actingPlayer,
        events,
        config,
        depth + 1
      );
    } else {
      events.push(
        `${mover.owner} KING triggered ${isFriendlyFire ? 'friendly-fire ' : ''}mine at ${coordToAlgebraic(oldPos)} and became SHOCKED!`
      );
    }
    return;
  }

  // Non-King piece dies immediately
  const mineSaboteur = !isFriendlyFire
    ? snapshot.pieces.find((p) => p.owner === mine.owner && p.type === 'SABOTEUR') ?? null
    : null;

  eliminatePiece(
    snapshot,
    mover.id,
    mineSaboteur,
    events,
    isFriendlyFire ? 'friendly-fire mine' : 'hidden Saboteur mine',
    config
  );
}

function finalizeTurn(
  prevState: GameState,
  nextSnapshot: GameSnapshot,
  action: PlayerAction | DebugAction,
  isDebug: boolean,
  notation: string,
  events: string[],
  config: BalanceConfig,
  options: ExecuteOptions = {}
): ActionResult {
  if (!isDebug) {
    tickOwnerStatusesAtEndOfTurn(nextSnapshot.pieces, prevState.currentPlayer);
    if (!nextSnapshot.gameOver) {
      nextSnapshot.currentPlayer = opponentOf(prevState.currentPlayer);
      nextSnapshot.turnNumber = prevState.turnNumber + 1;
    }
    if (!options.skipEndCheck) {
      evaluateEndOrCheckState(nextSnapshot, prevState.currentPlayer, false, events, config);
    }
  } else if (!options.skipEndCheck) {
    evaluateEndOrCheckState(nextSnapshot, prevState.currentPlayer, true, events, config);
  }

  if (options.skipEndCheck) {
    return {
      ok: true,
      state: {
        ...nextSnapshot,
        history: prevState.history,
        future: prevState.future,
      },
      events,
    };
  }

  const validation = validateGameSnapshot(nextSnapshot, config);
  if (!validation.valid) {
    return {
      ok: false,
      state: prevState,
      error: `State validation failed: ${validation.errors.join('; ')}`,
      events: [],
    };
  }

  const analysis = analyzeMove(
    prevState,
    nextSnapshot,
    prevState.currentPlayer,
    action,
    isDebug,
    events,
    config
  );

  const entry: MoveLogEntry = {
    index: prevState.history.length,
    turnNumber: prevState.turnNumber,
    player: prevState.currentPlayer,
    action,
    isDebug,
    notation,
    events: [...events],
    snapshotAfter: cloneSnapshot(nextSnapshot),
    analysis,
  };

  const nextState: GameState = {
    ...nextSnapshot,
    history: [...prevState.history, entry],
    future: [],
  };

  return {
    ok: true,
    state: nextState,
    events,
  };
}

export function dispatchAction(
  state: GameState,
  action: PlayerAction,
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): ActionResult {
  return executeActionCore(state, action, config, {});
}

function executeActionCore(
  state: GameState,
  action: PlayerAction,
  config: BalanceConfig,
  options: ExecuteOptions
): ActionResult {
  if (state.gameOver || state.winner) {
    return {
      ok: false,
      state,
      error: `Match already ended (${state.winReason ?? state.winner}). Reset or undo to continue.`,
      events: [],
    };
  }

  const snap = cloneSnapshot(state);
  const events: string[] = [];

  if (action.type === 'RESIGN') {
    snap.gameOver = true;
    snap.winner = opponentOf(state.currentPlayer);
    snap.winReason = 'RESIGN';
    events.push(`${state.currentPlayer} resigned. ${snap.winner} wins by RESIGN.`);
    return finalizeTurn(
      state,
      snap,
      action,
      false,
      `${state.currentPlayer} 🏳 RESIGNS`,
      events,
      config
    );
  }

  const piece = snap.pieces.find((p) => p.id === action.pieceId);

  if (!piece) {
    return { ok: false, state, error: `Piece ${action.pieceId} not found.`, events: [] };
  }
  if (piece.owner !== state.currentPlayer) {
    return {
      ok: false,
      state,
      error: `It is ${state.currentPlayer}'s turn; cannot control ${piece.owner} piece.`,
      events: [],
    };
  }
  if (isPieceExhausted(piece)) {
    return {
      ok: false,
      state,
      error: `${piece.type} is EXHAUSTED and cannot act this turn.`,
      events: [],
    };
  }

  switch (action.type) {
    case 'MOVE': {
      const legal = getLegalMoves(piece, snap.pieces, config);
      const chosen = legal.find((m) => sameCoord(m.coord, action.to));
      if (!chosen) {
        return {
          ok: false,
          state,
          error: `Illegal move for ${piece.type} from ${coordToAlgebraic(piece.pos)} to ${coordToAlgebraic(action.to)}.`,
          events: [],
        };
      }

      const fromPos = { ...piece.pos };
      const targetPiece = snap.pieces.find((p) => sameCoord(p.pos, action.to));
      let notation = `${piece.type} ${coordToAlgebraic(fromPos)}→${coordToAlgebraic(action.to)}`;

      if (targetPiece) {
        if (piece.type === 'MIMIC' && HOLY_PIECES.has(targetPiece.type)) {
          return {
            ok: false,
            state,
            error: `Mimic cannot capture Holy Piece (${targetPiece.type}).`,
            events: [],
          };
        }
        if (piece.type === 'SABOTEUR' && HOLY_PIECES.has(targetPiece.type)) {
          return {
            ok: false,
            state,
            error: `Saboteur cannot normally capture Holy Piece (${targetPiece.type}).`,
            events: [],
          };
        }

        if (
          piece.type === 'LAWYER' &&
          targetPiece.type === 'BANKER' &&
          targetPiece.owner !== piece.owner &&
          (targetPiece.coins ?? 0) > 0
        ) {
          const alliedBankers = getLivingBankers(snap.pieces, piece.owner);
          if (alliedBankers.length >= 2) {
            const validChoice = alliedBankers.some(
              (b) => b.id === action.seizeTargetBankerId
            );
            if (!validChoice) {
              return {
                ok: false,
                state,
                error: `Lawyer captured enemy Banker with ${targetPiece.coins} coins; choose Banker 1 or Banker 2 (seizeTargetBankerId) to receive the seized coins.`,
                events: [],
              };
            }
          }
        }

        const capturedType = targetPiece.type;
        eliminatePiece(
          snap,
          targetPiece.id,
          piece,
          events,
          `captured by ${piece.type}`,
          config,
          action.seizeTargetBankerId
        );

        // Mimic copies moveset on capture
        if (piece.type === 'MIMIC') {
          if (capturedType === 'MIMIC') {
            piece.mimicMoveset = 'MIMIC';
            events.push(`Mimic captured enemy Mimic and reset moveset to 1-sq 8-dir.`);
          } else {
            piece.mimicMoveset = capturedType;
            events.push(`Mimic copied ${capturedType} base moveset.`);
          }
        }

        notation = `${piece.type} ${coordToAlgebraic(fromPos)}×${coordToAlgebraic(action.to)}`;
      }

      piece.pos = { ...action.to };
      piece.hasMoved = true;

      // Pawn promotion
      const promoRow = piece.owner === 'P1' ? 23 : 0;
      if (piece.type === 'PAWN' && piece.pos.row === promoRow) {
        const promoType: PromotionPieceType =
          action.promotion && PROMOTION_TYPES.has(action.promotion)
            ? action.promotion
            : 'QUEEN';
        piece.type = promoType;
        events.push(`Pawn promoted to ${promoType} at ${coordToAlgebraic(piece.pos)}!`);
        notation += `=${promoType}`;
      }

      // Check mine at destination
      if (!options.skipHiddenMines) {
        resolveMineAtLanding(snap, piece.id, fromPos, state.currentPlayer, events, config);
      }

      return finalizeTurn(state, snap, action, false, notation, events, config, options);
    }

    case 'SNIPER_SHOOT': {
      if (piece.type !== 'SNIPER') {
        return { ok: false, state, error: 'Only SNIPER can use SNIPER_SHOOT.', events: [] };
      }
      const targets = getSniperShootTargets(piece, snap.pieces, config);
      const hitTarget = targets.find((t) => sameCoord(t.pos, action.target));
      if (!hitTarget) {
        return {
          ok: false,
          state,
          error: `No valid first-blocker LoS target at ${coordToAlgebraic(action.target)}.`,
          events: [],
        };
      }

      eliminatePiece(
        snap,
        hitTarget.id,
        piece,
        events,
        hitTarget.owner === piece.owner ? 'friendly-fire Sniper LoS' : 'Sniper LoS shot',
        config
      );

      const notation = `SNIPER ⌖ ${coordToAlgebraic(action.target)}`;
      return finalizeTurn(state, snap, action, false, notation, events, config, options);
    }

    case 'TELEPORTER_EXTRACT': {
      const check = canUseTeleporterExtraction(piece, snap.pieces, config);
      if (!check.eligible || !check.landing) {
        return {
          ok: false,
          state,
          error: check.reason ?? 'Cannot use Teleporter Extraction.',
          events: [],
        };
      }

      const king = snap.pieces.find((p) => p.owner === piece.owner && p.type === 'KING');
      if (!king) {
        return { ok: false, state, error: 'Allied King not found.', events: [] };
      }

      const oldKingPos = { ...king.pos };
      king.pos = { ...check.landing };
      king.hasMoved = true;

      events.push(
        `Teleporter extracted ${king.owner} KING from ${coordToAlgebraic(oldKingPos)} to ${coordToAlgebraic(check.landing)}.`
      );

      // Check if landing square had a mine
      if (!options.skipHiddenMines) {
        resolveMineAtLanding(snap, king.id, oldKingPos, state.currentPlayer, events, config);
      }

      const notation = `TELEPORTER ⇄ KING→${coordToAlgebraic(check.landing)}`;
      return finalizeTurn(state, snap, action, false, notation, events, config, options);
    }

    case 'WIZARD_REVIVE': {
      const check = canWizardRevive(piece, snap.pieces, snap.graveyard, config);
      if (!check.eligible) {
        return { ok: false, state, error: check.reason ?? 'Cannot use Necromancy.', events: [] };
      }

      const deadIdx = snap.graveyard.findIndex(
        (d) => d.id === action.deadPieceId && d.owner === piece.owner
      );
      if (deadIdx === -1) {
        return {
          ok: false,
          state,
          error: `Dead allied piece ${action.deadPieceId} not found in graveyard.`,
          events: [],
        };
      }

      const deadPiece = snap.graveyard[deadIdx];
      if (HOLY_PIECES.has(deadPiece.type)) {
        return {
          ok: false,
          state,
          error: `Wizard Necromancy cannot revive Holy Pieces (${deadPiece.type}).`,
          events: [],
        };
      }

      const validSquares = getWizardReviveSquares(piece, snap.pieces);
      if (!validSquares.some((sq) => sameCoord(sq, action.target))) {
        return {
          ok: false,
          state,
          error: `Revival square ${coordToAlgebraic(action.target)} must be empty and within 1 square of Wizard.`,
          events: [],
        };
      }

      const pay = applyBankerDelta(
        snap.pieces,
        snap.transactions,
        () => allocId(snap, 'tx'),
        {
          turn: snap.turnNumber,
          player: state.currentPlayer,
          bankerId: action.bankerId,
          type: 'SKILL_PAYMENT',
          delta: -config.wizardNecromancyCost,
          reason: `Wizard Necromancy revived ${deadPiece.type}`,
        }
      );
      if (!pay.ok) {
        return { ok: false, state, error: pay.error, events: [] };
      }

      snap.graveyard.splice(deadIdx, 1);
      const revived: Piece = {
        ...clonePiece(deadPiece),
        pos: { ...action.target },
        kills: 0,
        statusEffects: [],
        statusDurations: {},
      };
      if (revived.type === 'BANKER') revived.coins = 0;
      if (revived.type === 'BEHEMOTH') revived.behemothPhase = 'EGGS';
      if (revived.type === 'MIMIC') revived.mimicMoveset = 'MIMIC';

      snap.pieces.push(revived);
      events.push(
        `Wizard revived ${revived.type} at ${coordToAlgebraic(action.target)} (-${config.wizardNecromancyCost} coins).`
      );

      if (!options.skipHiddenMines) {
        resolveMineAtLanding(snap, revived.id, null, state.currentPlayer, events, config);
      }

      const notation = `WIZARD ✦ REVIVE ${revived.type}@${coordToAlgebraic(action.target)}`;
      return finalizeTurn(state, snap, action, false, notation, events, config, options);
    }

    case 'NUKE_DETONATE': {
      if (piece.type !== 'NUKE') {
        return { ok: false, state, error: 'Only NUKE can detonate.', events: [] };
      }
      if (!canNukeResolveCheck(piece, snap.pieces, config)) {
        return {
          ok: false,
          state,
          error: 'King is in Check; Nuclear detonation does not resolve the threat to your King.',
          events: [],
        };
      }

      const pay = applyBankerDelta(
        snap.pieces,
        snap.transactions,
        () => allocId(snap, 'tx'),
        {
          turn: snap.turnNumber,
          player: state.currentPlayer,
          bankerId: action.bankerId,
          type: 'SKILL_PAYMENT',
          delta: -config.nuclearBombCost,
          reason: `Nuclear Bomb 5×5 detonation at ${coordToAlgebraic(piece.pos)}`,
        }
      );
      if (!pay.ok) {
        return { ok: false, state, error: pay.error, events: [] };
      }

      const blastCoords = new Set(
        getNuclearBlastAffectedSquares(piece.pos, config).map(coordKey)
      );
      const snapshotBeforeBlastPieces = [...snap.pieces];
      const center = { ...piece.pos };

      events.push(
        `NUCLEAR DETONATION at ${coordToAlgebraic(center)} (-${config.nuclearBombCost} coins)!`
      );

      for (const target of snapshotBeforeBlastPieces) {
        if (!blastCoords.has(coordKey(target.pos))) continue;

        if (target.id === piece.id) {
          eliminatePiece(snap, target.id, null, events, 'Nuclear self-detonation', config);
          continue;
        }

        if (target.type === 'KING') {
          events.push(
            `${target.owner} KING at ${coordToAlgebraic(target.pos)} survived Nuclear blast (Kings cannot be eliminated).`
          );
          continue;
        }

        if (target.type === 'BEHEMOTH') {
          const gz = snap.pieces.find((p) => p.id === target.id);
          if (gz) {
            if (gz.behemothPhase !== 'AWAKENED') {
              gz.behemothPhase = 'AWAKENED';
              events.push(
                `${gz.owner} BEHEMOTH survived Nuclear blast and evolved to AWAKENED!`
              );
            } else {
              events.push(`${gz.owner} BEHEMOTH (AWAKENED) is immune to Nuclear blast.`);
            }
          }
          continue;
        }

        // Check Aegis protection against original pre-blast Aegis positions
        if (isSquareProtectedByAegis(snapshotBeforeBlastPieces, target.pos, config)) {
          events.push(
            `${target.owner} ${target.type} at ${coordToAlgebraic(target.pos)} protected by Aegis.`
          );
          continue;
        }

        eliminatePiece(snap, target.id, piece, events, 'Nuclear 5×5 blast', config);
      }

      const notation = `NUKE ☢ DETONATE@${coordToAlgebraic(center)}`;
      return finalizeTurn(state, snap, action, false, notation, events, config, options);
    }

    case 'BEHEMOTH_SWEEP': {
      if (piece.type !== 'BEHEMOTH') {
        return { ok: false, state, error: 'Only BEHEMOTH can use Atomic Line Sweep.', events: [] };
      }
      if (piece.behemothPhase !== 'AWAKENED') {
        return {
          ok: false,
          state,
          error: 'BEHEMOTH must be in AWAKENED phase to use Atomic Line Sweep.',
          events: [],
        };
      }
      if (!canBehemothSweepResolveCheck(piece, action.direction, snap.pieces, config)) {
        return {
          ok: false,
          state,
          error: 'King is in Check; Behemoth sweep in this direction does not resolve the threat to your King.',
          events: [],
        };
      }

      const pay = applyBankerDelta(
        snap.pieces,
        snap.transactions,
        () => allocId(snap, 'tx'),
        {
          turn: snap.turnNumber,
          player: state.currentPlayer,
          bankerId: action.bankerId,
          type: 'SKILL_PAYMENT',
          delta: -config.behemothSweepCost,
          reason: `Behemoth Atomic Line Sweep (${action.direction})`,
        }
      );
      if (!pay.ok) {
        return { ok: false, state, error: pay.error, events: [] };
      }

      const sweep = getBehemothSweepAffectedSquares(piece, action.direction, snap.pieces, config);
      events.push(
        `BEHEMOTH Atomic Line Sweep ${action.direction} from ${coordToAlgebraic(piece.pos)} (-${config.behemothSweepCost} coins)!`
      );

      for (const aegis of sweep.blockedByAegis) {
        events.push(
          `Sweep blocked by ${aegis.owner} Aegis at ${coordToAlgebraic(aegis.pos)}.`
        );
      }

      for (const prot of sweep.protectedPieces) {
        events.push(
          `${prot.owner} ${prot.type} at ${coordToAlgebraic(prot.pos)} shielded by Aegis.`
        );
      }

      for (const victim of sweep.killedPieces) {
        eliminatePiece(snap, victim.id, piece, events, 'Behemoth Atomic Line Sweep', config);
      }

      const notation = `BEHEMOTH ⚡ SWEEP(${action.direction})`;
      return finalizeTurn(state, snap, action, false, notation, events, config, options);
    }

    case 'GAMBLER_WAGER_DASH': {
      if (piece.type !== 'GAMBLER') {
        return { ok: false, state, error: 'Only GAMBLER can use Wager Dash.', events: [] };
      }

      const targets = getGamblerWagerDashTargets(piece, snap.pieces, config);
      const chosen = targets.find((t) => sameCoord(t.coord, action.to));
      if (!chosen) {
        return {
          ok: false,
          state,
          error: `Illegal Wager Dash destination ${coordToAlgebraic(action.to)}.`,
          events: [],
        };
      }

      const stake = config.gamblerDashCost;
      const pay = applyBankerDelta(
        snap.pieces,
        snap.transactions,
        () => allocId(snap, 'tx'),
        {
          turn: snap.turnNumber,
          player: state.currentPlayer,
          bankerId: action.bankerId,
          type: 'SKILL_PAYMENT',
          delta: -stake,
          reason: `Gambler Wager Dash stake`,
        }
      );
      if (!pay.ok) {
        return { ok: false, state, error: pay.error, events: [] };
      }

      const fromPos = { ...piece.pos };
      const targetPiece = snap.pieces.find((p) => sameCoord(p.pos, action.to));

      if (targetPiece && targetPiece.owner !== piece.owner) {
        eliminatePiece(snap, targetPiece.id, piece, events, 'Gambler Wager Dash', config);
        const payout = stake + config.gamblerDashBonus;
        applyBankerDelta(
          snap.pieces,
          snap.transactions,
          () => allocId(snap, 'tx'),
          {
            turn: snap.turnNumber,
            player: state.currentPlayer,
            bankerId: action.bankerId,
            type: 'GAMBLER_WIN_PAYOUT',
            delta: payout,
            reason: `Gambler Wager Dash WON (+${config.gamblerDashBonus} bonus + stake returned)`,
          }
        );
        events.push(
          `Wager Dash WON! Stake returned + ${config.gamblerDashBonus} bonus (+${payout} to ${action.bankerId}).`
        );
      } else {
        events.push(`Wager Dash MISSED on empty square! ${stake} coins burned.`);
      }

      piece.pos = { ...action.to };
      piece.hasMoved = true;
      if (!options.skipHiddenMines) {
        resolveMineAtLanding(snap, piece.id, fromPos, state.currentPlayer, events, config);
      }

      const notation = `GAMBLER 🎲 DASH→${coordToAlgebraic(action.to)}`;
      return finalizeTurn(state, snap, action, false, notation, events, config, options);
    }

    case 'GAMBLER_ALL_IN': {
      if (piece.type !== 'GAMBLER') {
        return { ok: false, state, error: 'Only GAMBLER can use All-In Strike.', events: [] };
      }
      if (
        !isValidCoord(action.target) ||
        sameCoord(action.target, piece.pos) ||
        chebyshevDist(action.target, piece.pos) > config.gamblerAllInRadius
      ) {
        return {
          ok: false,
          state,
          error: `All-In target ${coordToAlgebraic(action.target)} is outside radius ${config.gamblerAllInRadius}.`,
          events: [],
        };
      }

      const stake = config.gamblerAllInCost;
      const pay = applyBankerDelta(
        snap.pieces,
        snap.transactions,
        () => allocId(snap, 'tx'),
        {
          turn: snap.turnNumber,
          player: state.currentPlayer,
          bankerId: action.bankerId,
          type: 'SKILL_PAYMENT',
          delta: -stake,
          reason: `Gambler All-In Strike stake`,
        }
      );
      if (!pay.ok) {
        return { ok: false, state, error: pay.error, events: [] };
      }

      const candidates = getGamblerAllInTargets(piece, snap.pieces, config);
      const match = candidates.find((c) => sameCoord(c.coord, action.target));

      if (match && match.willSucceed && match.occupant) {
        const fromPos = { ...piece.pos };
        eliminatePiece(snap, match.occupant.id, piece, events, 'Gambler All-In Strike', config);
        piece.pos = { ...action.target };
        piece.hasMoved = true;

        const allInPayout = computeGamblerAllInPayout(
          config.gamblerAllInCost,
          config.gamblerAllInProfit
        );
        applyBankerDelta(
          snap.pieces,
          snap.transactions,
          () => allocId(snap, 'tx'),
          {
            turn: snap.turnNumber,
            player: state.currentPlayer,
            bankerId: action.bankerId,
            type: 'GAMBLER_WIN_PAYOUT',
            delta: allInPayout,
            reason: `Gambler All-In Strike WON (${config.gamblerAllInCost} stake + ${config.gamblerAllInProfit} profit = ${allInPayout})`,
          }
        );
        events.push(
          `All-In Strike WON! Eliminated ${match.occupant.type} and paid ${allInPayout} coins (${config.gamblerAllInCost} stake + ${config.gamblerAllInProfit} profit) to ${action.bankerId}.`
        );
        if (!options.skipHiddenMines) {
          resolveMineAtLanding(snap, piece.id, fromPos, state.currentPlayer, events, config);
        }
      } else {
        addStatusEffect(piece, 'EXHAUSTED', state.currentPlayer);
        events.push(
          `All-In Strike FAILED at ${coordToAlgebraic(action.target)}! ${stake} coins burned and Gambler is EXHAUSTED next turn.`
        );
      }

      const notation = `GAMBLER 💥 ALL-IN@${coordToAlgebraic(action.target)}`;
      return finalizeTurn(state, snap, action, false, notation, events, config, options);
    }

    case 'SABOTEUR_PLANT_MINE': {
      if (piece.type !== 'SABOTEUR') {
        return { ok: false, state, error: 'Only SABOTEUR can plant mines.', events: [] };
      }

      const ownMines = snap.mines.filter((m) => m.owner === piece.owner);
      const validTargets = getSaboteurPlantTargets(
        piece,
        snap.pieces,
        ownMines.map((m) => m.pos),
        config
      );
      if (!validTargets.some((c) => sameCoord(c, action.target))) {
        return {
          ok: false,
          state,
          error: `Cannot plant mine at ${coordToAlgebraic(action.target)} (must be empty within radius ${config.saboteurMinePlantRadius} without own mine).`,
          events: [],
        };
      }

      const pay = applyBankerDelta(
        snap.pieces,
        snap.transactions,
        () => allocId(snap, 'tx'),
        {
          turn: snap.turnNumber,
          player: state.currentPlayer,
          bankerId: action.bankerId,
          type: 'SKILL_PAYMENT',
          delta: -config.saboteurMineCost,
          reason: `Saboteur planted hidden mine at ${coordToAlgebraic(action.target)}`,
        }
      );
      if (!pay.ok) {
        return { ok: false, state, error: pay.error, events: [] };
      }

      // Max 3 mines per player: planting 4th removes oldest without detonation
      if (ownMines.length >= config.saboteurMaxMines) {
        const oldest = ownMines[0];
        const removeIdx = snap.mines.findIndex((m) => m.id === oldest.id);
        if (removeIdx !== -1) {
          snap.mines.splice(removeIdx, 1);
          events.push(
            `Oldest ${piece.owner} mine at ${coordToAlgebraic(oldest.pos)} expired without detonation (max ${config.saboteurMaxMines}).`
          );
        }
      }

      const newMine: HiddenMine = {
        id: allocId(snap, 'mine'),
        owner: piece.owner,
        pos: { ...action.target },
        plantedTurn: snap.turnNumber,
      };
      snap.mines.push(newMine);
      events.push(
        `${piece.owner} Saboteur planted hidden mine (-${config.saboteurMineCost} coins).`
      );

      const notation = `SABOTEUR 💣 PLANT`;
      return finalizeTurn(state, snap, action, false, notation, events, config, options);
    }
  }
}

export function dispatchDebugAction(
  state: GameState,
  action: DebugAction,
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): ActionResult {
  const snap = cloneSnapshot(state);
  const events: string[] = [];
  let notation = 'DEBUG';

  switch (action.type) {
    case 'DEBUG_SPAWN_PIECE': {
      if (!isValidCoord(action.pos)) {
        return { ok: false, state, error: 'Spawn coordinates out of bounds.', events: [] };
      }
      if (snap.pieces.some((p) => sameCoord(p.pos, action.pos))) {
        return { ok: false, state, error: 'Target square is already occupied.', events: [] };
      }
      const id = allocId(snap, `${action.owner}_${action.pieceType}_DBG`);
      const spawned: Piece = {
        id,
        owner: action.owner,
        type: action.pieceType,
        pos: { ...action.pos },
        kills: 0,
        statusEffects: [],
        hasMoved: false,
      };
      if (action.pieceType === 'BANKER') spawned.coins = Math.max(0, action.coins ?? 0);
      if (action.pieceType === 'BEHEMOTH') spawned.behemothPhase = 'EGGS';
      if (action.pieceType === 'MIMIC') spawned.mimicMoveset = 'MIMIC';

      snap.pieces.push(spawned);
      events.push(
        `[DEBUG] Spawned ${action.owner} ${action.pieceType} at ${coordToAlgebraic(action.pos)}.`
      );
      notation = `DBG SPAWN ${action.pieceType}@${coordToAlgebraic(action.pos)}`;
      break;
    }

    case 'DEBUG_REMOVE_PIECE': {
      const idx = snap.pieces.findIndex((p) => p.id === action.pieceId);
      if (idx === -1) {
        return { ok: false, state, error: `Piece ${action.pieceId} not found.`, events: [] };
      }
      const [removed] = snap.pieces.splice(idx, 1);
      snap.graveyard.push(removed);
      events.push(
        `[DEBUG] Removed ${removed.owner} ${removed.type} (${removed.id}).`
      );
      notation = `DBG REMOVE ${removed.type}`;
      break;
    }

    case 'DEBUG_TELEPORT_PIECE': {
      if (!isValidCoord(action.to)) {
        return { ok: false, state, error: 'Teleport coordinates out of bounds.', events: [] };
      }
      const piece = snap.pieces.find((p) => p.id === action.pieceId);
      if (!piece) {
        return { ok: false, state, error: `Piece ${action.pieceId} not found.`, events: [] };
      }
      if (snap.pieces.some((p) => p.id !== piece.id && sameCoord(p.pos, action.to))) {
        return { ok: false, state, error: 'Destination square is occupied.', events: [] };
      }
      const old = { ...piece.pos };
      piece.pos = { ...action.to };
      events.push(
        `[DEBUG] Teleported ${piece.id} from ${coordToAlgebraic(old)} to ${coordToAlgebraic(action.to)}.`
      );
      notation = `DBG TP ${piece.type}→${coordToAlgebraic(action.to)}`;
      break;
    }

    case 'DEBUG_CHANGE_OWNER': {
      const piece = snap.pieces.find((p) => p.id === action.pieceId);
      if (!piece) {
        return { ok: false, state, error: `Piece ${action.pieceId} not found.`, events: [] };
      }
      piece.owner = action.newOwner;
      events.push(`[DEBUG] Changed owner of ${piece.id} to ${action.newOwner}.`);
      notation = `DBG OWNER ${piece.id}→${action.newOwner}`;
      break;
    }

    case 'DEBUG_SET_BANKER_COINS': {
      const piece = snap.pieces.find((p) => p.id === action.pieceId);
      if (!piece || piece.type !== 'BANKER') {
        return { ok: false, state, error: `Banker ${action.pieceId} not found.`, events: [] };
      }
      if (action.coins < 0 || !Number.isFinite(action.coins)) {
        return { ok: false, state, error: 'Coins must be a non-negative number.', events: [] };
      }
      const oldCoins = piece.coins ?? 0;
      const newCoins = Math.floor(action.coins);
      piece.coins = newCoins;
      const tx: EconomyTransaction = {
        id: allocId(snap, 'tx'),
        turn: snap.turnNumber,
        player: piece.owner,
        bankerId: piece.id,
        type: 'DEBUG_ADJUST',
        amount: newCoins - oldCoins,
        reason: `[DEBUG] Set Banker ${piece.id} coins to ${newCoins}`,
        resultingBalance: newCoins,
      };
      snap.transactions.push(tx);
      events.push(`[DEBUG] Set ${piece.id} coins to ${newCoins}.`);
      notation = `DBG COINS ${piece.id}=${newCoins}`;
      break;
    }

    case 'DEBUG_SET_PLAYER_BANKERS_COINS': {
      if (!Number.isFinite(action.coins)) {
        return { ok: false, state, error: 'Coins must be a valid number.', events: [] };
      }
      const bankers = snap.pieces.filter(
        (p) =>
          p.type === 'BANKER' &&
          (action.target === 'ALL' || p.owner === action.target)
      );
      if (bankers.length === 0) {
        return {
          ok: false,
          state,
          error: `No living Bankers found for ${action.target}.`,
          events: [],
        };
      }
      for (const b of bankers) {
        const oldCoins = b.coins ?? 0;
        const targetCoins =
          action.mode === 'SET'
            ? Math.max(0, Math.floor(action.coins))
            : Math.max(0, oldCoins + Math.floor(action.coins));
        b.coins = targetCoins;
        snap.transactions.push({
          id: allocId(snap, 'tx'),
          turn: snap.turnNumber,
          player: b.owner,
          bankerId: b.id,
          type: 'DEBUG_ADJUST',
          amount: targetCoins - oldCoins,
          reason: `[DEBUG] Bulk ${action.mode} (${action.target}) Banker ${b.id} -> ${targetCoins}`,
          resultingBalance: targetCoins,
        });
      }
      events.push(
        `[DEBUG] ${action.mode === 'SET' ? 'Set' : 'Added'} ${Math.floor(action.coins)} coins across ${bankers.length} Banker(s) for ${action.target}.`
      );
      notation = `DBG ECO ${action.target} ${action.mode} ${Math.floor(action.coins)}`;
      break;
    }

    case 'DEBUG_SET_WIZARD_KILLS': {
      const piece = snap.pieces.find((p) => p.id === action.pieceId);
      if (!piece) {
        return { ok: false, state, error: `Piece ${action.pieceId} not found.`, events: [] };
      }
      if (action.kills < 0 || !Number.isFinite(action.kills)) {
        return { ok: false, state, error: 'Kills must be non-negative.', events: [] };
      }
      piece.kills = Math.floor(action.kills);
      events.push(`[DEBUG] Set ${piece.id} kill count to ${piece.kills}.`);
      notation = `DBG KILLS ${piece.id}=${piece.kills}`;
      break;
    }

    case 'DEBUG_TOGGLE_BEHEMOTH_PHASE': {
      const piece = snap.pieces.find((p) => p.id === action.pieceId);
      if (!piece || piece.type !== 'BEHEMOTH') {
        return { ok: false, state, error: `Behemoth ${action.pieceId} not found.`, events: [] };
      }
      piece.behemothPhase =
        action.phase ?? (piece.behemothPhase === 'AWAKENED' ? 'EGGS' : 'AWAKENED');
      events.push(`[DEBUG] Set ${piece.id} phase to ${piece.behemothPhase}.`);
      notation = `DBG BEHEMOTH=${piece.behemothPhase}`;
      break;
    }

    case 'DEBUG_SET_MIMIC_MOVESET': {
      const piece = snap.pieces.find((p) => p.id === action.pieceId);
      if (!piece || piece.type !== 'MIMIC') {
        return { ok: false, state, error: `Mimic ${action.pieceId} not found.`, events: [] };
      }
      if (HOLY_PIECES.has(action.moveset)) {
        return {
          ok: false,
          state,
          error: `Mimic cannot copy Holy Piece moveset (${action.moveset}).`,
          events: [],
        };
      }
      piece.mimicMoveset = action.moveset;
      events.push(`[DEBUG] Set ${piece.id} moveset to ${action.moveset}.`);
      notation = `DBG MIMIC=${action.moveset}`;
      break;
    }

    case 'DEBUG_ADD_STATUS': {
      const piece = snap.pieces.find((p) => p.id === action.pieceId);
      if (!piece) {
        return { ok: false, state, error: `Piece ${action.pieceId} not found.`, events: [] };
      }
      addStatusEffect(piece, action.status, snap.currentPlayer);
      events.push(`[DEBUG] Added ${action.status} to ${piece.id}.`);
      notation = `DBG +${action.status} ${piece.id}`;
      break;
    }

    case 'DEBUG_REMOVE_STATUS': {
      const piece = snap.pieces.find((p) => p.id === action.pieceId);
      if (!piece) {
        return { ok: false, state, error: `Piece ${action.pieceId} not found.`, events: [] };
      }
      piece.statusEffects = piece.statusEffects.filter((s) => s !== action.status);
      if (piece.statusDurations) {
        delete piece.statusDurations[action.status];
      }
      events.push(`[DEBUG] Removed ${action.status} from ${piece.id}.`);
      notation = `DBG -${action.status} ${piece.id}`;
      break;
    }
  }

  return finalizeTurn(state, snap, action, true, notation, events, config);
}

export function undoMove(state: GameState): GameState {
  if (state.history.length === 0) return state;

  const prevHistory = state.history.slice(0, -1);
  const poppedEntry = state.history[state.history.length - 1];
  const baseSnapshot =
    prevHistory.length > 0
      ? cloneSnapshot(prevHistory[prevHistory.length - 1].snapshotAfter)
      : createInitialGameState();

  return {
    pieces: baseSnapshot.pieces,
    graveyard: baseSnapshot.graveyard,
    mines: baseSnapshot.mines,
    currentPlayer: baseSnapshot.currentPlayer,
    turnNumber: baseSnapshot.turnNumber,
    inCheck: baseSnapshot.inCheck ?? null,
    gameOver: Boolean(baseSnapshot.gameOver),
    winner: baseSnapshot.winner,
    winReason: baseSnapshot.winReason,
    transactions: baseSnapshot.transactions,
    nextIdCounter: baseSnapshot.nextIdCounter,
    history: prevHistory,
    future: [poppedEntry, ...state.future],
  };
}

export function redoMove(state: GameState): GameState {
  if (state.future.length === 0) return state;

  const [nextEntry, ...restFuture] = state.future;
  const restored = cloneSnapshot(nextEntry.snapshotAfter);

  return {
    ...restored,
    history: [...state.history, nextEntry],
    future: restFuture,
  };
}

export function exportMatchJson(state: GameState): string {
  return JSON.stringify(
    {
      version: 1,
      game: 'CheckMad',
      state,
    },
    null,
    2
  );
}

export function importMatchJson(
  jsonText: string,
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): { ok: true; state: GameState } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(jsonText) as { game?: string; state?: GameState } | GameState;
    const candidate =
      parsed && typeof parsed === 'object' && 'state' in parsed && parsed.state
        ? parsed.state
        : (parsed as GameState);

    if (
      !candidate ||
      !Array.isArray(candidate.pieces) ||
      !Array.isArray(candidate.graveyard) ||
      !Array.isArray(candidate.mines) ||
      !Array.isArray(candidate.transactions)
    ) {
      return { ok: false, error: 'Invalid CheckMad JSON structure.' };
    }

    const validation = validateGameSnapshot(candidate, config);
    if (!validation.valid) {
      return {
        ok: false,
        error: `Imported state failed validation: ${validation.errors.join('; ')}`,
      };
    }

    const normalizedSnap = cloneSnapshot(candidate);
    evaluateEndOrCheckState(
      normalizedSnap,
      opponentOf(normalizedSnap.currentPlayer),
      true,
      [],
      config
    );

    const normalized: GameState = {
      ...normalizedSnap,
      history: Array.isArray(candidate.history) ? candidate.history : [],
      future: Array.isArray(candidate.future) ? candidate.future : [],
    };
    return { ok: true, state: normalized };
  } catch (err) {
    return {
      ok: false,
      error: `Failed to parse JSON: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export function getSnapshotAtHistoryIndex(
  state: GameState,
  historyIndex: number | null
): GameSnapshot {
  if (historyIndex === null) return state;
  if (historyIndex < 0) {
    return createInitialGameState();
  }
  const entry = state.history[historyIndex];
  return entry ? entry.snapshotAfter : state;
}

export type { PieceType };
