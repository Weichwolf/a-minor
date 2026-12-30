import i18n from './i18n.js';

const labels = {guitar:'guitarInstrument', keys:'keyboardInstrument', bass:'bassInstrument', drums:'drums'};
export const instrumentTitle = role => i18n.t(labels[role]);
