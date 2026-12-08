# CheckMad — Architecture Overview

## Module Separation

CheckMad cleanly separates pure TypeScript rules/state from the React UI layer:

```
src/
├── config/
│   ├── balanceConfig.ts      # Economic costs/rewards, piece values, sniper/ninja/aegis parameters
│   └── boardPreset.ts        # 24×24 initial roster (48 pieces per player / 96 total across A–X)
├── engine/
│   ├── types.ts              # 18 PieceTypes, Piece, HiddenMine, PlayerAction (incl. seizeTargetBankerId), DebugAction, GameState
│   ├── coords.ts             # 24×24 coordinate conversion (A1..X24 <-> {col, row}), distances, ray helpers
│   ├── rules.ts              # Legal moves/actions filtering (Check resolution), isKingInCheck, Sniper zones & LoS, Aegis, adjacent Teleporter
│   ├── economy.ts            # Decentralized Banker wallets, Gambler 2000+2000=4000 payout helper, transaction ledger
│   ├── validation.ts         # Centralized snapshot invariant checks (bounds, no overlaps, max mines, non-negative coins)
│   ├── engine.ts             # Atomic transitions, isCheckmate/Stalemate/Resign, validated rescue actions, Lawyer 0/1/2 Banker seizure, Undo/Redo, Replay
│   └── analyzer.ts           # Deterministic tactical move evaluator (Checkmate, Resign, Nuke->Godzilla playfield readiness, all 6 tiers + DEBUG)
└── ui/
    ├── Board24x24.tsx        # Interactive 24×24 board, zoom/pan, targeting overlays, 6 debug overlays, Nuke & Godzilla Combat VFX
    ├── PieceIcon.tsx         # Distinct piece emblems, Godzilla EGGS/AWAKENED badge, Mimic copied moveset badge, status badges
    ├── PlayerPanel.tsx       # Turn info, Banker wallet selector, Lawyer seizure target picker, Pawn promotion picker, abilities
    ├── DebugPanel.tsx        # Overlays, spawn/teleport/remove/flip owner, coin/kill/phase/moveset/status injectors, Undo/Redo/JSON
    └── MoveLogPanel.tsx      # Move analyzer cards + non-mutating Time-Travel Replay navigation
```

## Core Invariants & State Flow

1. **Zero DOM Dependencies in Engine**: `src/engine/` and `src/config/` run purely in Node (`Vitest`) and browser bundles identically.
2. **Board Invariants (`validateGameSnapshot`)**:
   - All active pieces reside inside `0..23 × 0..23` with unique IDs and zero overlapping coordinates.
   - Banker coins and kill counts are finite and non-negative.
   - Mimic never holds a `KING` or `QUEEN` copied moveset.
   - Each player has at most `saboteurMaxMines` (`3`) active mines, with unique mine coordinates per owner.
3. **Atomic Transitions (`dispatchAction`, `dispatchDebugAction`)**:
   - Every move/ability clones the current `GameSnapshot`, validates preconditions (including `seizeTargetBankerId` when a Lawyer with 2+ living Bankers captures an enemy Banker), resolves effects, validates invariants, runs `analyzeMove`, and appends a `MoveLogEntry` with `snapshotAfter`.
   - Invalid actions return `{ ok: false, state, error }` with zero mutation.
4. **Undo/Redo & Time-Travel Replay**:
   - `undoMove` / `redoMove` step across full `GameSnapshot` entries in `history` / `future`.
   - `getSnapshotAtHistoryIndex` returns historical snapshots read-only for Time-Travel Replay without mutating the live match.
