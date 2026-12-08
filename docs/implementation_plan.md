# CheckMad — Implementation Plan

## Completed Phases

1. **Specification Alignment (`Blueprint.md`, `docs/`)**
   - Aligned roster to 48 pieces per player (96 total) across `A–X` with 18 `PieceType` variants.
   - Standardized Sniper hollow `3×3` movement+capture zones, 9-step 8-dir LoS shooting, Gambler All-In `2,000 + 2,000 = 4,000` payout formula, and Lawyer 0/1/2 Banker seizure routing.
2. **Engine & Configuration (`src/config/`, `src/engine/`)**
   - Pure TypeScript data model, coordinate utilities, movement & LoS rules, decentralized Banker ledger, atomic state transitions, deterministic Move Analyzer, Undo/Redo, JSON Export/Import, and Replay snapshot access.
3. **Interactive Browser UI (`src/ui/`, `src/App.tsx`)**
   - 24×24 zoomable/pannable grid with `A–X` and `1–24` labels, piece inspector, Banker wallet selector, Lawyer target-Banker picker when 2 Bankers are alive, Pawn promotion picker, Debug Panel (6 overlays + full sandbox injectors), Move Analyzer cards, and Time-Travel Replay banner/controls.
4. **Verification & Server Restart**
   - Comprehensive Vitest suites covering board invariants, all 18 piece movements, special abilities, economy math, Lawyer 0/1/2 Banker routing, Undo/Redo, Replay, and JSON I/O.
   - Clean TypeScript check (`tsc -b`), Vite production build (`vite build`), and restarted live Vite dev server.
