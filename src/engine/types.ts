export type PlayerId = 'P1' | 'P2';

export type PieceType =
  | 'KING'
  | 'QUEEN'
  | 'ROOK'
  | 'BISHOP'
  | 'KNIGHT'
  | 'PAWN'
  | 'BANKER'
  | 'AEGIS'
  | 'TELEPORTER'
  | 'NINJA'
  | 'SNIPER'
  | 'NUKE'
  | 'BEHEMOTH'
  | 'WIZARD'
  | 'LAWYER'
  | 'GAMBLER'
  | 'SABOTEUR'
  | 'MIMIC';

export type StatusEffect = 'EXHAUSTED' | 'SHOCKED';

export type BehemothPhase = 'EGGS' | 'AWAKENED';

export type BehemothSweepDirection = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';

export type PromotionPieceType = 'QUEEN' | 'ROOK' | 'BISHOP' | 'KNIGHT';

export interface Coord {
  col: number; // 0..23 (A..X)
  row: number; // 0..23 (1..24)
}

export interface Piece {
  id: string;
  owner: PlayerId;
  type: PieceType;
  pos: Coord;
  kills: number;
  coins?: number; // BANKER only
  behemothPhase?: BehemothPhase; // BEHEMOTH only
  mimicMoveset?: PieceType; // MIMIC only (default: 'MIMIC')
  statusEffects: StatusEffect[];
  statusDurations?: Partial<Record<StatusEffect, number>>; // remaining owner turns
  hasMoved?: boolean;
}

export interface HiddenMine {
  id: string;
  owner: PlayerId;
  pos: Coord;
  plantedTurn: number;
}

export type TransactionType =
  | 'BANKER_KILL_REWARD'
  | 'SKILL_PAYMENT'
  | 'GAMBLER_WIN_PAYOUT'
  | 'GAMBLER_LOSS_BURN'
  | 'LAWYER_SEIZURE'
  | 'BANKER_DEATH_BURN'
  | 'DEBUG_ADJUST';

export interface EconomyTransaction {
  id: string;
  turn: number;
  player: PlayerId;
  bankerId: string | null;
  type: TransactionType;
  amount: number; // positive = inflow, negative = outflow/burn
  reason: string;
  resultingBalance: number;
}

export type MoveClassification =
  | 'BRILLIANT'
  | 'BEST'
  | 'GOOD'
  | 'INACCURACY'
  | 'MISTAKE'
  | 'BLUNDER'
  | 'DEBUG';

export interface MoveAnalysis {
  classification: MoveClassification;
  symbol: string;
  evalDelta: number;
  summary: string;
  objectiveFacts: string[];
  heuristicNotes: string[];
}

export type WinReason = 'CHECKMATE' | 'RESIGN' | 'STALEMATE';

export type PlayerAction =
  | {
      type: 'MOVE';
      pieceId: string;
      to: Coord;
      promotion?: PromotionPieceType;
      seizeTargetBankerId?: string;
    }
  | {
      type: 'SNIPER_SHOOT';
      pieceId: string;
      target: Coord;
    }
  | {
      type: 'TELEPORTER_EXTRACT';
      pieceId: string;
    }
  | {
      type: 'WIZARD_REVIVE';
      pieceId: string;
      deadPieceId: string;
      target: Coord;
      bankerId: string;
    }
  | {
      type: 'NUKE_DETONATE';
      pieceId: string;
      bankerId: string;
    }
  | {
      type: 'BEHEMOTH_SWEEP';
      pieceId: string;
      direction: BehemothSweepDirection;
      bankerId: string;
    }
  | {
      type: 'GAMBLER_WAGER_DASH';
      pieceId: string;
      to: Coord;
      bankerId: string;
    }
  | {
      type: 'GAMBLER_ALL_IN';
      pieceId: string;
      target: Coord;
      bankerId: string;
    }
  | {
      type: 'SABOTEUR_PLANT_MINE';
      pieceId: string;
      target: Coord;
      bankerId: string;
    }
  | {
      type: 'RESIGN';
    };

export type DebugAction =
  | { type: 'DEBUG_SPAWN_PIECE'; owner: PlayerId; pieceType: PieceType; pos: Coord; coins?: number }
  | { type: 'DEBUG_REMOVE_PIECE'; pieceId: string }
  | { type: 'DEBUG_TELEPORT_PIECE'; pieceId: string; to: Coord }
  | { type: 'DEBUG_CHANGE_OWNER'; pieceId: string; newOwner: PlayerId }
  | { type: 'DEBUG_SET_BANKER_COINS'; pieceId: string; coins: number }
  | {
      type: 'DEBUG_SET_PLAYER_BANKERS_COINS';
      target: PlayerId | 'ALL';
      mode: 'SET' | 'ADD';
      coins: number;
    }
  | { type: 'DEBUG_SET_WIZARD_KILLS'; pieceId: string; kills: number }
  | { type: 'DEBUG_TOGGLE_BEHEMOTH_PHASE'; pieceId: string; phase?: BehemothPhase }
  | { type: 'DEBUG_SET_MIMIC_MOVESET'; pieceId: string; moveset: PieceType }
  | { type: 'DEBUG_ADD_STATUS'; pieceId: string; status: StatusEffect }
  | { type: 'DEBUG_REMOVE_STATUS'; pieceId: string; status: StatusEffect };

export interface GameSnapshot {
  pieces: Piece[];
  graveyard: Piece[];
  mines: HiddenMine[];
  currentPlayer: PlayerId;
  turnNumber: number;
  inCheck: PlayerId | null;
  gameOver: boolean;
  winner: PlayerId | 'DRAW' | null;
  winReason: WinReason | null;
  transactions: EconomyTransaction[];
  nextIdCounter: number;
}

export interface MoveLogEntry {
  index: number;
  turnNumber: number;
  player: PlayerId;
  action: PlayerAction | DebugAction;
  isDebug: boolean;
  notation: string;
  events: string[];
  snapshotAfter: GameSnapshot;
  analysis?: MoveAnalysis;
}

export interface GameState extends GameSnapshot {
  history: MoveLogEntry[];
  future: MoveLogEntry[];
}

export interface ActionResult {
  ok: boolean;
  state: GameState;
  error?: string;
  events: string[];
}

export const ALL_PIECE_TYPES: readonly PieceType[] = [
  'KING',
  'QUEEN',
  'ROOK',
  'BISHOP',
  'KNIGHT',
  'PAWN',
  'BANKER',
  'AEGIS',
  'TELEPORTER',
  'NINJA',
  'SNIPER',
  'NUKE',
  'BEHEMOTH',
  'WIZARD',
  'LAWYER',
  'GAMBLER',
  'SABOTEUR',
  'MIMIC',
] as const;

export const HOLY_PIECES: ReadonlySet<PieceType> = new Set<PieceType>(['KING', 'QUEEN']);
