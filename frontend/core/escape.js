const entities = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'};
export const escapeMarkup = value => String(value).replace(/[&<>"']/g, c => entities[c]);
