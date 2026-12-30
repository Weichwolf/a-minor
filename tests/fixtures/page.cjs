// Expose the same module instances to Playwright for instrumentation and simulated input.
module.exports = async function newPage(owner) {
  const page = await owner.newPage();
  await page.route(/\/(app|features\/trainer\/trainer)\.js$/, async route => {
    const response = await route.fetch();
    const practice = route.request().url().endsWith('/app.js');
    const instruments = `
import test_audio from '/core/audio/playback.js';
import test_soundfont from '/core/audio/soundfont.js';
import test_midi from '/core/music/midi.js';
import * as test_performance from '/core/performance/sequence.js';
import test_practiceComposer from '/core/generator/composer.js';
import test_practiceMotifs from '/core/generator/motifs.js';
import test_practicePlayer from '/features/practice/player.js';
window.AM = {
  audio: test_audio,
  soundfont: test_soundfont,
  midi: test_midi,
  performance: test_performance,
  practiceComposer: test_practiceComposer,
  practiceMotifs: test_practiceMotifs,
  practicePlayer: test_practicePlayer,
  ${practice ? 'practice, bookmarks' : ''}
};`;
    await route.fulfill({response,body:await response.text()+instruments});
  });
  return page;
};
