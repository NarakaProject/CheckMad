import { BalanceConfig, DEFAULT_BALANCE_CONFIG, PIECE_VALUES } from '../config/balanceConfig';
import { opponentOf } from './coords';
import { getTotalPlayerCoins } from './economy';
import {
  getBehemothSweepAffectedSquares,
  getSniperLoSRays,
  getThreatenedPieces,
  isKingInCheck,
} from './rules';
import {
  DebugAction,
  GameSnapshot,
  BehemothSweepDirection,
  MoveAnalysis,
  MoveClassification,
  MoveLogEntry,
  PlayerAction,
  PlayerId,
} from './types';

export interface PlayerMatchStats {
  player: PlayerId;
  totalMoves: number;
  brilliant: number;
  bestGood: number;
  inaccuracy: number;
  mistake: number;
  blunder: number;
  remainingPieces: number;
  remainingCoins: number;
  keyMoveIndex: number | null;
}

export interface MatchSummaryStats {
  P1: PlayerMatchStats;
  P2: PlayerMatchStats;
}

function evaluatePosition(
  snapshot: GameSnapshot,
  perspective: PlayerId,
  config: BalanceConfig
): number {
  const enemy = opponentOf(perspective);

  if (snapshot.winner === perspective) return 100000;
  if (snapshot.winner === enemy) return -100000;
  if (snapshot.winner === 'DRAW') return 0;

  let score = 0;

  for (const p of snapshot.pieces) {
    let val = PIECE_VALUES[p.type];
    if (p.type === 'BEHEMOTH' && p.behemothPhase === 'AWAKENED') {
      val += config.analyzer.behemothAwakenBonus;
    }
    if (p.type === 'WIZARD' && p.kills >= config.wizardMinKills) {
      val += 200;
    }
    const centerDist = Math.abs(p.pos.col - 11.5) + Math.abs(p.pos.row - 11.5);
    const posBonus = Math.max(0, 12 - centerDist) * 2;
    score += p.owner === perspective ? val + posBonus : -(val + posBonus);
  }

  const myCoins = getTotalPlayerCoins(snapshot.pieces, perspective);
  const enemyCoins = getTotalPlayerCoins(snapshot.pieces, enemy);
  score += (myCoins - enemyCoins) * 0.1;

  const enemyThreatened = getThreatenedPieces(snapshot.pieces, enemy, config);
  for (const p of snapshot.pieces) {
    if (p.owner === perspective && enemyThreatened.has(p.id)) {
      score -= PIECE_VALUES[p.type] * 0.25;
    }
  }

  if (isKingInCheck(snapshot.pieces, perspective, config)) {
    score -= 400;
  }
  if (isKingInCheck(snapshot.pieces, enemy, config)) {
    score += 300;
  }

  return Math.round(score);
}

function sumMaterial(pieces: GameSnapshot['pieces'], owner: PlayerId): number {
  return pieces
    .filter((p) => p.owner === owner && p.type !== 'KING')
    .reduce((sum, p) => sum + PIECE_VALUES[p.type], 0);
}

export function analyzeMove(
  before: GameSnapshot,
  after: GameSnapshot,
  player: PlayerId,
  action: PlayerAction | DebugAction,
  isDebug: boolean,
  events: string[],
  config: BalanceConfig = DEFAULT_BALANCE_CONFIG
): MoveAnalysis {
  if (isDebug) {
    return {
      classification: 'DEBUG',
      symbol: 'DBG',
      evalDelta: 0,
      summary: 'Sandbox debug state modification.',
      objectiveFacts: events,
      heuristicNotes: ['Excluded from tactical move scoring.'],
    };
  }

  if (action.type === 'RESIGN') {
    return {
      classification: 'GOOD',
      symbol: '🏳',
      evalDelta: 0,
      summary: `${player} resigned; match concluded by RESIGN.`,
      objectiveFacts: [...events],
      heuristicNotes: ['Voluntary concession ends match without King elimination.'],
    };
  }

  const evalBefore = evaluatePosition(before, player, config);
  const evalAfter = evaluatePosition(after, player, config);
  const evalDelta = evalAfter - evalBefore;
  const enemy = opponentOf(player);

  const objectiveFacts: string[] = [...events];
  const heuristicNotes: string[] = [];

  const myPiecesBefore = before.pieces.filter((p) => p.owner === player);
  const myPiecesAfter = after.pieces.filter((p) => p.owner === player);
  const enemyPiecesBefore = before.pieces.filter((p) => p.owner === enemy);
  const enemyPiecesAfter = after.pieces.filter((p) => p.owner === enemy);

  const lostOwnPieces = myPiecesBefore.filter(
    (b) => !myPiecesAfter.some((a) => a.id === b.id)
  );
  const killedEnemyPieces = enemyPiecesBefore.filter(
    (b) => !enemyPiecesAfter.some((a) => a.id === b.id)
  );

  const coinsBefore = getTotalPlayerCoins(before.pieces, player);
  const coinsAfter = getTotalPlayerCoins(after.pieces, player);
  const coinDelta = coinsAfter - coinsBefore;
  const netMaterialDelta =
    sumMaterial(after.pieces, player) -
    sumMaterial(before.pieces, player) -
    (sumMaterial(after.pieces, enemy) - sumMaterial(before.pieces, enemy));

  const enemyThreatenedAfter = getThreatenedPieces(after.pieces, enemy, config);
  const movedPieceId = 'pieceId' in action ? action.pieceId : null;
  const movedPieceAfter = movedPieceId
    ? after.pieces.find((p) => p.id === movedPieceId)
    : undefined;

  if (movedPieceAfter && enemyThreatenedAfter.has(movedPieceAfter.id)) {
    heuristicNotes.push(
      `${movedPieceAfter.type} ended in enemy capture/LoS threat range.`
    );
  }

  // Sniper LoS exposure check for high-value units
  const enemySnipers = after.pieces.filter(
    (p) => p.owner === enemy && p.type === 'SNIPER'
  );
  for (const sniper of enemySnipers) {
    for (const ray of getSniperLoSRays(sniper, after.pieces, config)) {
      if (
        ray.firstBlocker &&
        ray.firstBlocker.owner === player &&
        PIECE_VALUES[ray.firstBlocker.type] >= 450
      ) {
        heuristicNotes.push(
          `High-value ${ray.firstBlocker.type} is the first blocker in enemy Sniper LoS.`
        );
      }
    }
  }

  const steppedOnOwnMine = events.some((e) => e.includes('friendly-fire mine'));
  const gamblerFailedAllIn = events.some((e) => e.includes('All-In Strike FAILED'));
  const gamblerWon = events.some(
    (e) => e.includes('Wager Dash WON') || e.includes('All-In Strike WON')
  );
  const lawyerSeized = events.some((e) => e.includes('seized'));
  const aegisBlockedSweep = events.some((e) => e.includes('blocked by Aegis'));
  const mimicUpgraded = events.some((e) => e.includes('Mimic copied'));
  const deliveredCheck = isKingInCheck(after.pieces, enemy, config);
  const kingLeftInCheck = isKingInCheck(after.pieces, player, config);
  const evolvedAlliedBehemoth = events.some((e) =>
    e.includes(`${player} BEHEMOTH survived Nuclear blast and evolved to AWAKENED`)
  );

  // Add playfield context note
  heuristicNotes.push(
    `Material Δ: ${netMaterialDelta >= 0 ? '+' : ''}${netMaterialDelta} | Coin Δ: ${coinDelta >= 0 ? '+' : ''}${coinDelta} (Banker reserve: ${coinsAfter} c)`
  );
  if (deliveredCheck) {
    heuristicNotes.push(`Delivered Check to ${enemy} King.`);
  }

  let classification: MoveClassification = 'GOOD';
  let symbol = '✓';
  let summary = `Solid tactical development (Material Δ ${netMaterialDelta >= 0 ? '+' : ''}${netMaterialDelta}, Coin Δ ${coinDelta >= 0 ? '+' : ''}${coinDelta}).`;

  if (after.winReason === 'CHECKMATE' && after.winner === player) {
    classification = 'BRILLIANT';
    symbol = '!!';
    summary = `Checkmate! ${player} left ${enemy} King in Check with zero legal escapes.`;
  } else if (after.winReason === 'STALEMATE') {
    classification = 'INACCURACY';
    symbol = '?!';
    summary = `Stalemate: ${enemy} has no legal moves while not in Check.`;
  } else if (
    action.type === 'NUKE_DETONATE' &&
    evolvedAlliedBehemoth &&
    killedEnemyPieces.length === 0
  ) {
    // Dedicated context-aware evaluation for NUKE awakening BEHEMOTH with 0 enemy kills
    const alliedBehemoth = after.pieces.find(
      (p) => p.owner === player && p.type === 'BEHEMOTH'
    );
    const lostOtherAllies = lostOwnPieces.filter((p) => p.id !== action.pieceId);
    const keyAlliesLost = lostOtherAllies.filter(
      (p) => PIECE_VALUES[p.type] >= config.analyzer.keyAllyValueThreshold
    );
    const lostKeyAlly = keyAlliesLost.length > 0;
    const bankerThreatened = myPiecesAfter.some(
      (p) => p.type === 'BANKER' && enemyThreatenedAfter.has(p.id)
    );
    const bankerCritical = coinsAfter < config.saboteurMineCost || bankerThreatened;

    let maxOpenSteps = 0;
    let enemyTargetsInSweep = 0;
    if (alliedBehemoth) {
      for (const dir of ['UP', 'DOWN', 'LEFT', 'RIGHT'] as BehemothSweepDirection[]) {
        const sweep = getBehemothSweepAffectedSquares(
          alliedBehemoth,
          dir,
          after.pieces,
          config
        );
        maxOpenSteps = Math.max(maxOpenSteps, sweep.affectedCoords.length);
        enemyTargetsInSweep = Math.max(
          enemyTargetsInSweep,
          sweep.killedPieces.filter((p) => p.owner === enemy).length
        );
      }
    }

    const sweepLaneOpen =
      maxOpenSteps >= config.analyzer.behemothOpenSweepMinSteps ||
      enemyTargetsInSweep >= 1;
    const hasSweepFunds =
      coinsAfter >= config.analyzer.behemothPlayfieldReadyMinCoins;
    const isEarlyGame = before.turnNumber <= config.analyzer.earlyGameMaxTurn;
    const playfieldReady =
      hasSweepFunds &&
      sweepLaneOpen &&
      !lostKeyAlly &&
      !kingLeftInCheck &&
      !bankerThreatened;

    heuristicNotes.push(
      `Behemoth EGGS → AWAKENED (0 enemy kills). Playfield: reserve ${coinsAfter}/${config.behemothSweepCost} c, max sweep reach ${maxOpenSteps} sq, key allies lost: ${keyAlliesLost.length}.`
    );

    if (
      kingLeftInCheck ||
      (lostKeyAlly && bankerCritical) ||
      keyAlliesLost.length >= 2
    ) {
      classification = 'BLUNDER';
      symbol = '??';
      summary = `Blunder: Nuke awakened Behemoth with 0 enemy kills while losing key allies (${keyAlliesLost.map((a) => a.type).join(', ') || 'none'}) or exposing King/Banker (reserve: ${coinsAfter} c).`;
    } else if (
      lostKeyAlly ||
      bankerThreatened ||
      (!sweepLaneOpen && !hasSweepFunds)
    ) {
      classification = 'MISTAKE';
      symbol = '?';
      summary = `Mistake: Nuke awakened Behemoth without adequate playfield support (reserve: ${coinsAfter} c, open reach: ${maxOpenSteps} sq, key allies lost: ${keyAlliesLost.length}).`;
    } else if (playfieldReady && !isEarlyGame) {
      classification = 'GOOD';
      symbol = '✓';
      summary = `Good investment: Nuke awakened Behemoth with ready playfield (${coinsAfter} c for Sweep, ${maxOpenSteps}-sq open lane, King & Bankers safe).`;
    } else {
      classification = 'INACCURACY';
      symbol = '?!';
      summary = `Inaccuracy (${isEarlyGame ? 'early-game' : 'costly'} Nuke evolution): Behemoth awakened with 0 enemy kills; no key allies lost & King safe, ${hasSweepFunds ? 'limited immediate sweep targets' : `Banker reserve ${coinsAfter}/${config.behemothSweepCost} c`}.`;
    }
  } else if (
    steppedOnOwnMine ||
    gamblerFailedAllIn ||
    kingLeftInCheck ||
    (lostOwnPieces.some((p) => p.type === 'BANKER') &&
      events.some((e) => e.includes('seized'))) ||
    evalDelta <= -450
  ) {
    classification = 'BLUNDER';
    symbol = '??';
    if (steppedOnOwnMine) {
      summary = 'Blunder: stepped onto own hidden Saboteur mine.';
    } else if (gamblerFailedAllIn) {
      summary = 'Blunder: failed All-In Strike burned 2,000 coins and Exhausted Gambler.';
    } else if (kingLeftInCheck) {
      summary = 'Blunder: King ended in Check or severe counterattack exposure.';
    } else {
      summary = `Blunder: severe material or economic loss (Material Δ ${netMaterialDelta}, Coin Δ ${coinDelta}).`;
    }
  } else if (
    (gamblerWon || lawyerSeized || mimicUpgraded || aegisBlockedSweep) &&
    evalDelta >= 350
  ) {
    classification = 'BRILLIANT';
    symbol = '!!';
    summary = `Brilliant high-stakes execution with major board/economic swing (Coin Δ ${coinDelta >= 0 ? '+' : ''}${coinDelta}).`;
  } else if (evalDelta >= 400 || killedEnemyPieces.length >= 2 || (deliveredCheck && evalDelta >= 150)) {
    classification = 'BEST';
    symbol = '!';
    summary = `Best move: strong tactical strike (Material Δ ${netMaterialDelta >= 0 ? '+' : ''}${netMaterialDelta}, Coin Δ ${coinDelta >= 0 ? '+' : ''}${coinDelta}).`;
  } else if (
    evalDelta <= -180 ||
    (movedPieceAfter &&
      enemyThreatenedAfter.has(movedPieceAfter.id) &&
      killedEnemyPieces.length === 0)
  ) {
    classification = 'MISTAKE';
    symbol = '?';
    summary = 'Mistake: placed a key piece under immediate tactical threat.';
  } else if (
    evalDelta < -40 ||
    events.some((e) => e.includes('Wager Dash MISSED'))
  ) {
    classification = 'INACCURACY';
    symbol = '?!';
    summary = 'Inaccuracy: spent tempo or coins without clear tactical compensation.';
  } else if (evalDelta >= 100) {
    classification = 'BEST';
    symbol = '!';
    summary = 'Best move: improves piece activity and material balance.';
  }

  return {
    classification,
    symbol,
    evalDelta,
    summary,
    objectiveFacts,
    heuristicNotes,
  };
}

function buildPlayerStats(
  player: PlayerId,
  history: readonly MoveLogEntry[],
  snapshot: GameSnapshot
): PlayerMatchStats {
  let totalMoves = 0;
  let brilliant = 0;
  let bestGood = 0;
  let inaccuracy = 0;
  let mistake = 0;
  let blunder = 0;
  let firstBrilliantOrBlunder: number | null = null;
  let firstMistakeOrInacc: number | null = null;
  let firstMove: number | null = null;

  for (const entry of history) {
    if (entry.isDebug || entry.player !== player) continue;
    totalMoves += 1;
    if (firstMove === null) firstMove = entry.index;

    const cls = entry.analysis?.classification ?? 'GOOD';
    if (cls === 'BRILLIANT') {
      brilliant += 1;
      if (firstBrilliantOrBlunder === null) firstBrilliantOrBlunder = entry.index;
    } else if (cls === 'BEST' || cls === 'GOOD') {
      bestGood += 1;
    } else if (cls === 'INACCURACY') {
      inaccuracy += 1;
      if (firstMistakeOrInacc === null) firstMistakeOrInacc = entry.index;
    } else if (cls === 'MISTAKE') {
      mistake += 1;
      if (firstMistakeOrInacc === null) firstMistakeOrInacc = entry.index;
    } else if (cls === 'BLUNDER') {
      blunder += 1;
      if (firstBrilliantOrBlunder === null) firstBrilliantOrBlunder = entry.index;
    }
  }

  return {
    player,
    totalMoves,
    brilliant,
    bestGood,
    inaccuracy,
    mistake,
    blunder,
    remainingPieces: snapshot.pieces.filter((p) => p.owner === player).length,
    remainingCoins: getTotalPlayerCoins(snapshot.pieces, player),
    keyMoveIndex: firstBrilliantOrBlunder ?? firstMistakeOrInacc ?? firstMove,
  };
}

export function computeMatchSummaryStats(
  history: readonly MoveLogEntry[],
  snapshot: GameSnapshot
): MatchSummaryStats {
  return {
    P1: buildPlayerStats('P1', history, snapshot),
    P2: buildPlayerStats('P2', history, snapshot),
  };
}
