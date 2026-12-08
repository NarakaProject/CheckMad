import { chebyshevDist, euclideanDistSq } from './coords';
import {
  Coord,
  EconomyTransaction,
  Piece,
  PlayerId,
  TransactionType,
} from './types';

export function computeGamblerAllInPayout(
  stakeCost: number,
  profit: number
): number {
  return stakeCost + profit;
}

export function getLivingBankers(pieces: readonly Piece[], owner: PlayerId): Piece[] {
  return pieces.filter((p) => p.owner === owner && p.type === 'BANKER');
}

export function getTotalPlayerCoins(pieces: readonly Piece[], owner: PlayerId): number {
  return getLivingBankers(pieces, owner).reduce((sum, b) => sum + (b.coins ?? 0), 0);
}

export function getEligibleBankers(
  pieces: readonly Piece[],
  owner: PlayerId,
  minCoins: number
): Piece[] {
  return getLivingBankers(pieces, owner).filter((b) => (b.coins ?? 0) >= minCoins);
}

export function findNearestBanker(
  pieces: readonly Piece[],
  owner: PlayerId,
  from: Coord
): Piece | null {
  const bankers = getLivingBankers(pieces, owner);
  if (bankers.length === 0) return null;

  const sorted = [...bankers].sort((a, b) => {
    const distDiff = euclideanDistSq(a.pos, from) - euclideanDistSq(b.pos, from);
    if (distDiff !== 0) return distDiff;
    const chebDiff = chebyshevDist(a.pos, from) - chebyshevDist(b.pos, from);
    if (chebDiff !== 0) return chebDiff;
    return a.id.localeCompare(b.id);
  });

  return sorted[0];
}

export function applyBankerDelta(
  pieces: Piece[],
  transactions: EconomyTransaction[],
  nextId: () => string,
  params: {
    turn: number;
    player: PlayerId;
    bankerId: string;
    type: TransactionType;
    delta: number;
    reason: string;
  }
): { ok: boolean; error?: string; resultingBalance: number } {
  const banker = pieces.find(
    (p) => p.id === params.bankerId && p.type === 'BANKER' && p.owner === params.player
  );
  if (!banker) {
    return {
      ok: false,
      error: `Eligible living Banker ${params.bankerId} not found for ${params.player}.`,
      resultingBalance: 0,
    };
  }

  const current = banker.coins ?? 0;
  const nextBalance = current + params.delta;
  if (nextBalance < 0) {
    return {
      ok: false,
      error: `Insufficient coins in Banker ${banker.id}: has ${current}, needs ${Math.abs(params.delta)}.`,
      resultingBalance: current,
    };
  }

  banker.coins = nextBalance;
  transactions.push({
    id: nextId(),
    turn: params.turn,
    player: params.player,
    bankerId: banker.id,
    type: params.type,
    amount: params.delta,
    reason: params.reason,
    resultingBalance: nextBalance,
  });

  return { ok: true, resultingBalance: nextBalance };
}

export function recordBurnTransaction(
  transactions: EconomyTransaction[],
  nextId: () => string,
  params: {
    turn: number;
    player: PlayerId;
    bankerId: string | null;
    type: TransactionType;
    amountBurned: number;
    reason: string;
    resultingBalance: number;
  }
): void {
  transactions.push({
    id: nextId(),
    turn: params.turn,
    player: params.player,
    bankerId: params.bankerId,
    type: params.type,
    amount: -Math.abs(params.amountBurned),
    reason: params.reason,
    resultingBalance: params.resultingBalance,
  });
}
