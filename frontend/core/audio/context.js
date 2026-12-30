let ctx;
export const get = () => {
  ctx ||= new (window.AudioContext || window.webkitAudioContext)();
  return ctx;
};
