import { PieceType } from '../engine/types';

export interface AnalyzerConfig {
  earlyGameMaxTurn: number;
  keyAllyValueThreshold: number;
  godzillaAwakenBonus: number;
  godzillaPlayfieldReadyMinCoins: number;
  godzillaOpenSweepMinSteps: number;
}

export interface BalanceConfig {
  bankerKillReward: number;
  wizardNecromancyCost: number;
  wizardMinKills: number;
  nuclearBombCost: number;
  nuclearBlastRadius: number; // Chebyshev radius 2 => 5x5
  godzillaSweepCost: number;
  gamblerDashCost: number;
  gamblerDashBonus: number;
  gamblerDashMaxRange: number;
  gamblerAllInCost: number;
  gamblerAllInProfit: number;
  gamblerAllInPayout: number; // gamblerAllInCost + gamblerAllInProfit = 4000
  gamblerAllInRadius: number;
  saboteurMineCost: number;
  saboteurMaxMines: number;
  saboteurMinePlantRadius: number;
  ninjaMaxRange: number;
  sniperMaxRange: number;
  sniperMoveCanCapture: boolean;
  bankerLocalRadius: number;
  aegisProtectionRadius: number;
  analyzer: AnalyzerConfig;
}

export const DEFAULT_BALANCE_CONFIG: BalanceConfig = {
  bankerKillReward: 500,
  wizardNecromancyCost: 2500,
  wizardMinKills: 5,
  nuclearBombCost: 4000,
  nuclearBlastRadius: 2,
  godzillaSweepCost: 5000,
  gamblerDashCost: 1000,
  gamblerDashBonus: 1500,
  gamblerDashMaxRange: 6,
  gamblerAllInCost: 2000,
  gamblerAllInProfit: 2000,
  gamblerAllInPayout: 4000, // 2,000 stake + 2,000 profit = 4,000
  gamblerAllInRadius: 2,
  saboteurMineCost: 800,
  saboteurMaxMines: 3,
  saboteurMinePlantRadius: 2,
  ninjaMaxRange: 8,
  sniperMaxRange: 9,
  sniperMoveCanCapture: true,
  bankerLocalRadius: 1,
  aegisProtectionRadius: 1,
  analyzer: {
    earlyGameMaxTurn: 12,
    keyAllyValueThreshold: 300,
    godzillaAwakenBonus: 450,
    godzillaPlayfieldReadyMinCoins: 5000,
    godzillaOpenSweepMinSteps: 5,
  },
};

export const PIECE_VALUES: Record<PieceType, number> = {
  KING: 10000,
  QUEEN: 900,
  ROOK: 500,
  BISHOP: 330,
  KNIGHT: 320,
  PAWN: 100,
  BANKER: 650,
  AEGIS: 550,
  TELEPORTER: 480,
  NINJA: 520,
  SNIPER: 680,
  NUKE: 700,
  GODZILLA: 850,
  WIZARD: 620,
  LAWYER: 460,
  GAMBLER: 440,
  SABOTEUR: 500,
  MIMIC: 450,
};

export const PIECE_LABELS: Record<PieceType, { name: string; short: string; role: string }> = {
  KING: { name: 'King', short: 'K', role: 'Holy Piece — Royal Leader' },
  QUEEN: { name: 'Queen', short: 'Q', role: 'Holy Piece — Sovereign' },
  ROOK: { name: 'Rook', short: 'R', role: 'Classical Siege' },
  BISHOP: { name: 'Bishop', short: 'B', role: 'Classical Diagonal' },
  KNIGHT: { name: 'Knight', short: 'N', role: 'Classical Jumper' },
  PAWN: { name: 'Pawn', short: 'P', role: 'Frontline Infantry' },
  BANKER: { name: 'Banker', short: 'BK', role: 'Economy Wallet & Local Striker' },
  AEGIS: { name: 'Aegis', short: 'AE', role: 'Absolute Barrier (2-Way Shield)' },
  TELEPORTER: { name: 'Teleporter', short: 'TP', role: 'Emergency King Extraction' },
  NINJA: { name: 'Ninja', short: 'NJ', role: '8-Range Diagonal Jumper' },
  SNIPER: { name: 'Sniper', short: 'SN', role: '4×(3×3) Zones & 9-Range LoS' },
  NUKE: { name: 'Nuclear Bomb', short: 'NK', role: '5×5 Area Detonation' },
  GODZILLA: { name: 'Godzilla', short: 'GZ', role: 'Evolving Kaiju & Line Sweep' },
  WIZARD: { name: 'Wizard', short: 'WZ', role: '5-Kill Necromancy Reviver' },
  LAWYER: { name: 'Lawyer', short: 'LW', role: 'Banker Asset Seizure' },
  GAMBLER: { name: 'Gambler', short: 'GM', role: 'Wager Dash & All-In Strike' },
  SABOTEUR: { name: 'Saboteur', short: 'SB', role: 'Hidden 1×1 Mine Layer' },
  MIMIC: { name: 'Mimic', short: 'MM', role: 'Direct Moveset Copier' },
};
