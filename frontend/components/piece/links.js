import i18n from '../../i18n/i18n.js';

export const identifier = n => '0x'+n.toString(16).padStart(8,'0').toUpperCase();
export const link = (instrument,grade,seed,style='rock') => `#/practice/${instrument}/${grade}/${style}/${identifier(seed)}`;
export const pieceTitle = piece => [i18n.t('practicePiece'), i18n.t('style_'+piece.style),
  i18n.t('difficulty')+' '+piece.grade, identifier(piece.seed)].join(' · ');
