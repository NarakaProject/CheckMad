import React from 'react';
import { PIECE_LABELS } from '../config/balanceConfig';
import { Piece } from '../engine/types';

interface PieceIconProps {
  piece: Piece;
  size?: number;
}

export const PieceIcon: React.FC<PieceIconProps> = ({ piece, size = 28 }) => {
  const isP1 = piece.owner === 'P1';
  const fill = isP1 ? '#0ea5e9' : '#f43f5e';
  const bg = isP1 ? '#082f49' : '#4c0519';
  const stroke = isP1 ? '#bae6fd' : '#fecdd3';
  const label = PIECE_LABELS[piece.type].short;

  const isEgg = piece.type === 'BEHEMOTH' && piece.behemothPhase === 'EGGS';
  const isAwakened = piece.type === 'BEHEMOTH' && piece.behemothPhase === 'AWAKENED';
  const isMimicCopied =
    piece.type === 'MIMIC' && piece.mimicMoveset && piece.mimicMoveset !== 'MIMIC';

  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: piece.type === 'KING' || piece.type === 'QUEEN' ? '8px' : '50%',
        background: bg,
        border: `2px solid ${isAwakened ? '#facc15' : fill}`,
        boxShadow: isAwakened ? '0 0 6px rgba(250, 204, 21, 0.7)' : '0 1px 3px rgba(0,0,0,0.6)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        color: stroke,
        fontWeight: 800,
        fontSize: Math.max(8, Math.round(size * 0.34)),
        lineHeight: 1,
        pointerEvents: 'none',
        zIndex: 2,
      }}
      title={`${piece.owner} ${PIECE_LABELS[piece.type].name}`}
    >
      <span>{isEgg ? 'EG' : label}</span>

      {piece.type === 'BANKER' && (piece.coins ?? 0) > 0 && (
        <span
          style={{
            position: 'absolute',
            bottom: -4,
            right: -4,
            background: '#b45309',
            color: '#fef3c7',
            border: '1px solid #f59e0b',
            borderRadius: 4,
            fontSize: 7,
            padding: '0 2px',
            fontWeight: 800,
          }}
        >
          $
        </span>
      )}

      {isMimicCopied && (
        <span
          style={{
            position: 'absolute',
            top: -4,
            right: -4,
            background: '#6b21a8',
            color: '#f3e8ff',
            border: '1px solid #c084fc',
            borderRadius: 4,
            fontSize: 7,
            padding: '0 2px',
          }}
        >
          {PIECE_LABELS[piece.mimicMoveset!].short}
        </span>
      )}

      {piece.statusEffects.length > 0 && (
        <span
          style={{
            position: 'absolute',
            top: -4,
            left: -4,
            background: '#7f1d1d',
            color: '#fecaca',
            border: '1px solid #ef4444',
            borderRadius: 4,
            fontSize: 7,
            padding: '0 2px',
          }}
        >
          {piece.statusEffects[0] === 'EXHAUSTED' ? 'EX' : 'SK'}
        </span>
      )}
    </div>
  );
};
