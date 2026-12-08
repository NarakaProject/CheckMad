import { BOARD_SIZE } from '../config/boardPreset';
import { Coord, PlayerId } from './types';

export const COLUMN_LABELS = 'ABCDEFGHIJKLMNOPQRSTUVWX';

export function isValidCoord(c: Coord): boolean {
  return (
    Number.isInteger(c.col) &&
    Number.isInteger(c.row) &&
    c.col >= 0 &&
    c.col < BOARD_SIZE &&
    c.row >= 0 &&
    c.row < BOARD_SIZE
  );
}

export function sameCoord(a: Coord, b: Coord): boolean {
  return a.col === b.col && a.row === b.row;
}

export function coordKey(c: Coord): string {
  return `${c.col},${c.row}`;
}

export function coordToAlgebraic(c: Coord): string {
  if (!isValidCoord(c)) return `(${c.col},${c.row})`;
  return `${COLUMN_LABELS[c.col]}${c.row + 1}`;
}

export function algebraicToCoord(label: string): Coord | null {
  const trimmed = label.trim().toUpperCase();
  if (trimmed.length < 2 || trimmed.length > 3) return null;
  const col = COLUMN_LABELS.indexOf(trimmed[0]);
  const rowNum = Number(trimmed.slice(1));
  if (col === -1 || !Number.isInteger(rowNum) || rowNum < 1 || rowNum > BOARD_SIZE) {
    return null;
  }
  return { col, row: rowNum - 1 };
}

export function chebyshevDist(a: Coord, b: Coord): number {
  return Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row));
}

export function euclideanDistSq(a: Coord, b: Coord): number {
  const dc = a.col - b.col;
  const dr = a.row - b.row;
  return dc * dc + dr * dr;
}

export function manhattanDist(a: Coord, b: Coord): number {
  return Math.abs(a.col - b.col) + Math.abs(a.row - b.row);
}

export function opponentOf(player: PlayerId): PlayerId {
  return player === 'P1' ? 'P2' : 'P1';
}

export const ORTHOGONAL_DIRS: readonly Coord[] = [
  { col: 0, row: 1 },
  { col: 0, row: -1 },
  { col: 1, row: 0 },
  { col: -1, row: 0 },
];

export const DIAGONAL_DIRS: readonly Coord[] = [
  { col: 1, row: 1 },
  { col: 1, row: -1 },
  { col: -1, row: 1 },
  { col: -1, row: -1 },
];

export const EIGHT_DIRS: readonly Coord[] = [...ORTHOGONAL_DIRS, ...DIAGONAL_DIRS];

export const KNIGHT_OFFSETS: readonly Coord[] = [
  { col: 1, row: 2 },
  { col: 2, row: 1 },
  { col: 2, row: -1 },
  { col: 1, row: -2 },
  { col: -1, row: -2 },
  { col: -2, row: -1 },
  { col: -2, row: 1 },
  { col: -1, row: 2 },
];
