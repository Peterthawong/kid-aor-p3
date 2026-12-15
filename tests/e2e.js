#!/usr/bin/env node
/**
 * End-to-end test for public/index.html (headless Edge/Chrome).
 *
 *   node tests/e2e.js
 *
 * Plays all 18 stages (3 subjects x 2 lessons x 3 stages) through real DOM clicks,
 * taking a wrong path first on every stage, and checks stars, mastery, misconception
 * tags, localStorage migration from the old single-lesson state, the AI settings
 * modal, Escape-to-close and that no JS / console errors occur.
 * Exit code 0 = all passed.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const HTML = path.join(ROOT, 'public', 'index.html');

function findBrowser() {
  const c = [
    process.env.BROWSER_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/microsoft-edge', '/usr/bin/google-chrome', '/usr/bin/chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ].filter(Boolean);
  const hit = c.find(p => fs.existsSync(p));
  if (!hit) throw new Error('No Edge/Chrome found. Set BROWSER_PATH.');
  return hit;
}

/* ---------------------------------------------------------------------------
   Runs INSIDE the page (stringified). No Node APIs here.
--------------------------------------------------------------------------- */
function pageTest() {
  const R = [];
  const ok = (name, cond) => R.push((cond ? 'PASS ' : 'FAIL ') + name);
  const $ = id => document.getElementById(id);

  // click any [onclick] element (buttons and SVG paths) in the whole document
  function click(sub, scope) {
    const root = scope || document;
    const el = [...root.querySelectorAll('[onclick]')].find(x => (x.getAttribute('onclick') || '').includes(sub) && !x.disabled);
    if (!el) throw new Error('no enabled element with onclick containing: ' + sub);
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  }
  const banner = () => !$('insight-banner').classList.contains('hidden');
  const lastTag = () => (appState.learningAnalytics.misconceptionLog.slice(-1)[0] || {}).misconceptionTag;
  const logN = () => appState.learningAnalytics.misconceptionLog.length;
  const stars = () => appState.studentProfile.starsEarned;
  const next = () => click('goNextStep()', $('insight-banner'));
  const guard = (name, fn) => { try { fn(); } catch (e) { R.push('FAIL ' + name + ' EXC ' + e.message); } };
  const wrong = (label, tag) => ok(label + ' -> ' + tag, lastTag() === tag && !banner());
  const done = (label, n) => { ok(label + ' banner', banner()); ok(label + ' stars=' + n, stars() === n); };
  const where = (sub, lesson, step) => appState.sessionState.activeSubject === sub && curLesson(sub) === lesson && curStep(sub) === step;
  const fresh = () => { localStorage.clear(); appState = createInitialState(); saveState(); renderAll(); };

  /* ================= A. MIGRATION FROM OLD (single-lesson) STATE ================= */
  guard('migration', () => {
    const old = createInitialState();
    old.sessionState.steps = { math: 2, science: 3, english: 1 };      // v1: plain numbers
    delete old.sessionState.activeLessons;
    delete old.stageState.math2; delete old.stageState.science2; delete old.stageState.english2;
    delete old.learningAnalytics.conceptMastery.math_fractions_equivalence;
    delete old.learningAnalytics.conceptMastery.science_energy_transformation;
    delete old.learningAnalytics.conceptMastery.english_contextual_ordering;
    old.studentProfile.completedSteps = ['math_1', 'science_1', 'science_2'];
    old.studentProfile.starsEarned = 3;
    old.learningAnalytics.conceptMastery.science_magnetic_materials = 'mastered';
    old.learningAnalytics.misconceptionLog.push({ subject: 'math', step: 1, misconceptionTag: 'division_unequal_groups', resolved: true });
    old.stageState.english[3] = { chosenBlocks: ['The puppy'], solved: false };   // pre-index word bank
    localStorage.setItem(STORAGE_KEY, JSON.stringify(old));
    appState = loadState(); renderAll();
    const ss = appState.sessionState;
    ok('migrate: steps numbers -> per-lesson objects', ss.steps.math[1] === 2 && ss.steps.math[2] === 1 && ss.steps.science[1] === 3);
    ok('migrate: activeLessons defaults to 1', ss.activeLessons.math === 1 && ss.activeLessons.science === 1 && ss.activeLessons.english === 1);
    ok('migrate: old progress kept (stars + keys)', stars() === 3 && appState.studentProfile.completedSteps.join() === 'math_1,science_1,science_2');
    ok('migrate: old mastery kept, new keys added', appState.learningAnalytics.conceptMastery.science_magnetic_materials === 'mastered' &&
      appState.learningAnalytics.conceptMastery.math_fractions_equivalence === 'not_started' &&
      appState.learningAnalytics.conceptMastery.science_energy_transformation === 'not_started' &&
      appState.learningAnalytics.conceptMastery.english_contextual_ordering === 'not_started');
    ok('migrate: lesson-2 stage state created', !!appState.stageState.math2 && !!appState.stageState.science2 && !!appState.stageState.english2);
    ok('migrate: english word bank chosenBlocks -> chosenIdx', Array.isArray(appState.stageState.english[3].chosenIdx) && appState.stageState.english[3].chosenBlocks === undefined);
    ok('migrate: renders on migrated step', curStep('math') === 2 && /ด่าน 2/.test($('stage-title').textContent));
    ok('migrate: lesson 1 step dots show done mark', $('step-dots').textContent.includes('✓'));
    ok('migrate: old misconception log entry preserved', appState.learningAnalytics.misconceptionLog.length === 1);
    fresh();
  });

  /* ================= B. LESSON 1 (9 stages) ================= */
  guard('M1-1', () => {
    ok('start on math L1 step1', where('math', 1, 1));
    let n = logN(); click('checkMathStep'); ok('M1-1 empty board is wrong', logN() === n + 1 && !banner());
    click('adjustMathBox(0, 1)'); click('checkMathStep'); wrong('M1-1 unequal', 'division_unequal_groups');
    click('resetMathStep');
    for (let i = 0; i < 4; i++) for (let b = 0; b < 3; b++) click(`adjustMathBox(${b}, 1)`);
    click('checkMathStep'); done('M1-1', 1); next();
  });
  guard('M1-2', () => {
    ok('now math L1 step2', where('math', 1, 2));
    for (let b = 0; b < 4; b++) { click(`adjustMathBox(${b}, 1)`); click(`adjustMathBox(${b}, 1)`); }
    click('checkMathStep'); wrong('M1-2 remainder too big', 'remainder_larger_than_divisor');
    for (let b = 0; b < 4; b++) click(`adjustMathBox(${b}, 1)`);
    click('checkMathStep'); ok('M1-2 reflection shown', /คำถามชวนคิด/.test($('interactive-stage').textContent) && !banner());
    click('answerMathReflection(false)'); wrong('M1-2 reflection wrong', 'division_why_remainder');
    click('answerMathReflection(true)'); done('M1-2', 2); next();
  });
  guard('M1-3', () => {
    ok('now math L1 step3', where('math', 1, 3));
    click('checkMathStep'); wrong('M1-3 prefilled mistake', 'remainder_larger_than_divisor');
    for (let b = 0; b < 4; b++) click(`adjustMathBox(${b}, 1)`);
    click('checkMathStep'); done('M1-3', 3);
    ok('M1-3 last-step button offers lesson 2', $('next-step-btn').textContent.includes('บทที่ 2'));
    next(); ok('M1 end -> math lesson 2 step 1', where('math', 2, 1));
  });

  /* ================= C. MATH LESSON 2 (3 stages) ================= */
  guard('M2-1', () => {
    ok('lesson switcher shows lesson 2 active', document.querySelector('#lesson-switcher [data-lesson="2"]').getAttribute('aria-pressed') === 'true');
    click('checkMath2'); wrong('M2-1 not cut yet', 'fraction_denominator_confusion');
    click('setPizzaSlices(6)');
    ok('M2-1 pizza has 6 wedges', document.querySelectorAll('#interactive-stage svg path').length === 6);
    for (let i = 0; i < 3; i++) click(`togglePizzaSlice(${i})`);
    click('checkMath2'); wrong('M2-1 cut 6 (3/6)', 'fraction_denominator_confusion');
    click('setPizzaSlices(4)'); ok('M2-1 re-cut clears picks', appState.stageState.math2[1].picked.length === 0);
    click('togglePizzaSlice(0)'); click('togglePizzaSlice(1)'); click('checkMath2'); wrong('M2-1 only 2/4', 'fraction_denominator_confusion');
    click('togglePizzaSlice(1)'); ok('M2-1 click again un-picks', appState.stageState.math2[1].picked.length === 1);
    click('togglePizzaSlice(1)'); click('togglePizzaSlice(2)'); click('checkMath2'); done('M2-1', 4); next();
  });
  guard('M2-2', () => {
    ok('now math L2 step2', where('math', 2, 2));
    ok('M2-2 two static pizzas (3 + 6 wedges)', document.querySelectorAll('#interactive-stage svg path').length === 9);
    click("answerPizzaCompare('B')"); wrong('M2-2 picks 1/6', 'larger_denominator_larger_piece');
    click("answerPizzaCompare('same')"); wrong('M2-2 picks same', 'larger_denominator_larger_piece');
    click("answerPizzaCompare('A')"); done('M2-2', 5); next();
  });
  guard('M2-3', () => {
    ok('now math L2 step3', where('math', 2, 3));
    click('checkMath2'); wrong('M2-3 nothing coloured', 'equivalent_fraction_mismatch');
    click('togglePizzaSlice(0)'); click('checkMath2'); wrong('M2-3 only 1/4', 'equivalent_fraction_mismatch');
    click('togglePizzaSlice(1)'); click('togglePizzaSlice(2)'); click('checkMath2'); wrong('M2-3 3/4', 'equivalent_fraction_mismatch');
    click('togglePizzaSlice(2)'); click('checkMath2'); done('M2-3', 6);
    ok('M2-3 math_fractions_equivalence mastered', appState.learningAnalytics.conceptMastery.math_fractions_equivalence === 'mastered');
    ok('M2-3 last-step button = change subject', $('next-step-btn').textContent.includes('เปลี่ยนวิชา'));
    next(); ok('M2 end -> science lesson 1 step 1', where('science', 1, 1));
  });

  /* ================= D. SCIENCE LESSON 1 ================= */
  guard('S1-1', () => {
    const ids = ['iron_nail', 'aluminum_can', 'paperclip', 'copper_coin', 'eraser', 'wooden_spoon'];
    ok('S1-1 run button disabled until all predicted', [...document.querySelectorAll('#interactive-stage button')].find(b => (b.getAttribute('onclick') || '').includes('runMagnetExperiment')).disabled);
    ids.forEach(id => click(`predictMagnet('${id}', '${['iron_nail', 'aluminum_can', 'paperclip', 'copper_coin'].includes(id) ? 'attract' : 'no'}')`));
    click('runMagnetExperiment'); wrong('S1-1 thought all metals magnetic', 'all_metals_magnetic');
    click('answerScience1Reflection(false)'); ok('S1-1 wrong reflection', !banner());
    click('answerScience1Reflection(true)'); done('S1-1', 7); next();
  });
  guard('S1-2', () => {
    ok('now science L1 step2', where('science', 1, 2));
    click("selectTestPole('N')"); click('testMysteryPole');
    click("guessMysteryPole('S')"); wrong('S1-2 wrong pole', 'like_poles_attract_confusion');
    click("guessMysteryPole('N')"); done('S1-2', 8); next();
  });
  guard('S1-3', () => {
    ok('now science L1 step3', where('science', 1, 3));
    click('activateRoverMagnet'); ok('S1-3 wrong spot', !banner());
    click('moveRover(1)'); click('activateRoverMagnet'); done('S1-3', 9);
    next(); ok('S1 end -> science lesson 2 step 1', where('science', 2, 1));
  });

  /* ================= E. SCIENCE LESSON 2 ================= */
  guard('S2-1', () => {
    ok('S2-1 test button disabled until 3 predictions', [...document.querySelectorAll('#interactive-stage button')].find(b => (b.getAttribute('onclick') || '').includes('runEnergyTest1')).disabled);
    click("predictEnergy('fan', 'heat')"); click("predictEnergy('iron', 'mech')"); click("predictEnergy('lamp', 'light')");
    click('runEnergyTest1'); wrong('S2-1 swapped mech/heat', 'heat_vs_wind_confusion');
    ok('S2-1 animation running after plug in', document.querySelectorAll('#interactive-stage .anim-spin').length === 1 && document.querySelectorAll('#interactive-stage .anim-steam').length === 1 && document.querySelectorAll('#interactive-stage .anim-glow').length >= 1);
    click('retryEnergy1'); ok('S2-1 retry re-opens predictions', appState.stageState.science2[1].tested === false);
    click("predictEnergy('fan', 'mech')"); click("predictEnergy('iron', 'heat')");
    click('runEnergyTest1'); done('S2-1', 10); next();
  });
  guard('S2-2', () => {
    ok('now science L2 step2', where('science', 2, 2));
    ok('S2-2 test disabled with no selection', [...document.querySelectorAll('#interactive-stage button')].find(b => (b.getAttribute('onclick') || '').includes('runTvTest')).disabled);
    click("toggleEnergy2('light')"); click('runTvTest'); wrong('S2-2 only light', 'energy_single_form_only');
    click("toggleEnergy2('sound')"); click("toggleEnergy2('heat')"); click('runTvTest'); wrong('S2-2 extra heat', 'heat_vs_wind_confusion');
    click("toggleEnergy2('heat')"); click('runTvTest'); done('S2-2', 11); next();
  });
  guard('S2-3', () => {
    ok('now science L2 step3', where('science', 2, 3));
    click("chooseAppliance3('lamp')"); click('testAppliance3'); wrong('S2-3 lamp only light', 'energy_single_form_only');
    click("chooseAppliance3('speaker')"); click('testAppliance3'); wrong('S2-3 speaker only sound', 'energy_single_form_only');
    click("chooseAppliance3('dryer')"); click('testAppliance3');
    ok('S2-3 dryer ok, reflection question appears', appState.stageState.science2[3].partA && /คำถามสรุป/.test($('interactive-stage').textContent) && !banner());
    click("answerBulb('light_only')"); wrong('S2-3 bulb only light', 'bulb_only_light_misconception');
    click("answerBulb('light_and_heat')"); done('S2-3', 12);
    ok('S2-3 science_energy_transformation mastered', appState.learningAnalytics.conceptMastery.science_energy_transformation === 'mastered');
    next(); ok('S2 end -> english lesson 1 step 1', where('english', 1, 1));
  });

  /* ================= F. ENGLISH LESSON 1 ================= */
  guard('E1-1', () => {
    click("selectMapPlace('hospital')"); wrong('E1-1 same side as bakery', 'confuse_opposite_next_to');
    click("selectMapPlace('park')"); wrong('E1-1 right row wrong column', 'vocab_context_gap');
    click("selectMapPlace('school')"); done('E1-1', 13); next();
  });
  guard('E1-2', () => {
    ok('now english L1 step2', where('english', 1, 2));
    click("selectMapPlace('library')"); wrong('E1-2 library', 'misunderstand_between');
    click("selectMapPlace('park')"); done('E1-2', 14); next();
  });
  guard('E1-3', () => {
    ok('now english L1 step3', where('english', 1, 3));
    [0, 1, 3, 5].forEach(i => click(`addSentenceBlock(${i})`)); click('checkEnglishStep3'); wrong('E1-3 opposite', 'confuse_opposite_next_to');
    click('clearSentenceBlocks'); [5, 2, 1, 0].forEach(i => click(`addSentenceBlock(${i})`)); click('checkEnglishStep3'); wrong('E1-3 bad order', 'english_sentence_order');
    click('clearSentenceBlocks'); [0, 1, 2, 5].forEach(i => click(`addSentenceBlock(${i})`)); click('checkEnglishStep3'); done('E1-3', 15);
    next(); ok('E1 end -> english lesson 2 step 1', where('english', 2, 1));
  });

  /* ================= G. ENGLISH LESSON 2 ================= */
  guard('E2-1', () => {
    click('checkArticles'); ok('E2-1 incomplete answers are not graded', !banner() && stars() === 15);
    click("chooseArticle('apple', 'a')"); click("chooseArticle('sandwich', 'a')"); click("chooseArticle('egg', 'an')");
    click('checkArticles'); wrong('E2-1 a apple', 'confuse_a_an_sound');
    click("chooseArticle('apple', 'an')"); click('checkArticles'); done('E2-1', 16); next();
  });
  guard('E2-2', () => {
    ok('now english L2 step2', where('english', 2, 2));
    click("chooseArticle('banana', 'a')"); click("chooseArticle('milk', 'a')"); click("chooseArticle('cookies', 'a')");
    click('checkArticles'); wrong('E2-2 a milk / a cookies', 'use_a_with_uncountable_or_plural');
    click("chooseArticle('milk', 'some')"); click("chooseArticle('cookies', 'some')"); click("chooseArticle('banana', 'an')");
    click('checkArticles'); wrong('E2-2 an banana', 'confuse_a_an_sound');
    click("chooseArticle('banana', 'a')"); click('checkArticles'); done('E2-2', 17); next();
  });
  guard('E2-3', () => {
    ok('now english L2 step3', where('english', 2, 3));
    const bank = EN2_BANK;
    const idx = (w, skip = []) => bank.findIndex((x, i) => x === w && !skip.includes(i));
    const add = i => click(`addCafeBlock(${i})`);
    ok('E2-3 word bank has decoys + a duplicate', bank.filter(w => w === 'a').length === 2 && bank.includes('an'));
    // wrong: uses "an sandwich"
    ["I'd like", 'an', 'sandwich', 'and', 'some', 'orange juice,', 'please.'].forEach(w => add(idx(w)));
    click('checkCafeStep3'); wrong('E2-3 an sandwich', 'café_order_structure');
    click('clearCafeBlocks'); ok('E2-3 clear works', appState.stageState.english2[3].chosenIdx.length === 0);
    // wrong: bad order
    ['please.', "I'd like", 'a', 'sandwich'].forEach(w => add(idx(w)));
    click('checkCafeStep3'); wrong('E2-3 bad order', 'café_order_structure');
    click('clearCafeBlocks');
    // duplicate "a": both tracked independently by index
    add(idx('a')); add(idx('a', [idx('a')]));
    ok('E2-3 both "a" tiles usable (index tracking)', appState.stageState.english2[3].chosenIdx.length === 2 &&
      document.querySelectorAll('#interactive-stage button[disabled]').length === 2);
    click('removeCafeBlock(0)'); click('removeCafeBlock(0)');
    // right answer using the SECOND "a" tile
    const a2 = bank.lastIndexOf('a');
    [idx("I'd like")].forEach(add); add(a2); ['sandwich', 'and', 'some', 'orange juice,', 'please.'].forEach(w => add(idx(w)));
    ok('E2-3 listen button present', !![...document.querySelectorAll('#interactive-stage button')].find(b => (b.getAttribute('onclick') || '').includes('speakEnglish(getCafeSentence())')));
    ok('E2-3 built sentence matches', getCafeSentence() === EN2_TARGET);
    click('checkCafeStep3'); done('E2-3', 18);
    ok('E2-3 english_contextual_ordering mastered', appState.learningAnalytics.conceptMastery.english_contextual_ordering === 'mastered');
    next(); ok('E2 end -> rotated back to math', appState.sessionState.activeSubject === 'math');
  });

  /* ================= H. FINAL STATE ================= */
  guard('final', () => {
    const cs = appState.studentProfile.completedSteps;
    ok('18 completed steps, no duplicates', cs.length === 18 && new Set(cs).size === 18);
    ok('key format: lesson1 math_1, lesson2 math2_1', cs.includes('math_1') && cs.includes('math2_1') && cs.includes('science2_3') && cs.includes('english2_2'));
    ok('stars = 18 and badge shows 18', stars() === 18 && $('stars-count').textContent === '18');
    ok('all 6 mastery flags mastered', Object.keys(appState.learningAnalytics.conceptMastery).length === 6 && Object.values(appState.learningAnalytics.conceptMastery).every(v => v === 'mastered'));
    const log = appState.learningAnalytics.misconceptionLog;
    ok('every misconception resolved', log.length > 0 && log.every(l => l.resolved));
    const NEW_TAGS = ['fraction_denominator_confusion', 'larger_denominator_larger_piece', 'equivalent_fraction_mismatch', 'heat_vs_wind_confusion', 'energy_single_form_only', 'bulb_only_light_misconception', 'confuse_a_an_sound', 'use_a_with_uncountable_or_plural', 'café_order_structure'];
    ok('all 9 new misconception tags were triggered', NEW_TAGS.every(t => log.some(l => l.misconceptionTag === t && l.lesson === 2)));
    ok('every new tag has 3 Socratic levels', NEW_TAGS.every(t => Array.isArray(SOCRATIC_RULES[t]) && SOCRATIC_RULES[t].length === 3));
    ok('persisted to localStorage', JSON.parse(localStorage.getItem(STORAGE_KEY)).studentProfile.starsEarned === 18);
    // reload round-trip keeps the state
    appState = loadState(); renderAll();
    ok('reload keeps 18 stars and lesson positions', stars() === 18 && appState.sessionState.steps.science[2] === 3);
  });

  /* ================= I. LESSON SWITCHER ================= */
  guard('switcher', () => {
    switchSubject('math');
    click("switchLesson('math', 1)");
    ok('switch to lesson 1 shows lesson-1 stage', where('math', 1, 3) && /ด่าน 3: จับผิด/.test($('stage-title').textContent));
    ok('lesson-1 step dots all done', [...$('step-dots').querySelectorAll('button')].every(b => b.textContent.includes('✓') || b.className.includes('bg-indigo')));
    ok('lesson buttons show 3/3', [...document.querySelectorAll('#lesson-switcher button')].every(b => b.textContent.includes('(3/3)')));
    click("switchLesson('math', 2)");
    ok('switch back to lesson 2 keeps its step', where('math', 2, 3) && /พิซซ่า|เศษส่วน/.test($('stage-title').textContent + $('stage-badge').textContent));
    click('goToStep(1)', $('step-dots').parentElement);
    ok('goToStep only moves the active lesson', curStep('math') === 1 && appState.sessionState.steps.math[1] === 3);
    ok('lesson 2 stage uses pizza svg', document.querySelectorAll('#interactive-stage svg').length >= 1);
  });

  /* ================= J. AI SETTINGS, ESCAPE, ARIA ================= */
  guard('ui', () => {
    const open = () => document.querySelector('[onclick*="openModal(\'api-modal\')"]').click();
    ok('api defaults empty', appState.apiConfig.endpoint === '' && appState.apiConfig.apiKey === '');
    open(); click("applyApiPreset('gemini')");
    ok('gemini preset uses gemini-3.5-flash-lite', $('api-model').value === 'gemini-3.5-flash-lite' && $('api-endpoint').value.includes('generativelanguage'));
    click("applyApiPreset('openai')"); ok('openai preset', $('api-endpoint').value.includes('api.openai.com'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    ok('Escape closes api modal', $('api-modal').classList.contains('hidden'));
    document.querySelector('[onclick*="openModal(\'json-modal\')"]').click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    ok('Escape closes json modal', $('json-modal').classList.contains('hidden'));
    addTutorMessage('student', '<img src=x onerror=alert(1)>');
    ok('chat escapes HTML', !$('tutor-chat-feed').querySelector('img'));
    ok('aria labels present', document.querySelectorAll('[aria-label]').length >= 10);
    click("switchLesson('math', 2)"); click('goToStep(1)', $('step-dots').parentElement); click('setPizzaSlices(4)');
    const wedges = [...document.querySelectorAll('#interactive-stage svg path[onclick]')];
    ok('pizza wedges are keyboard/aria accessible', wedges.length === 4 && wedges.every(w => w.getAttribute('aria-label') && w.getAttribute('tabindex') === '0' && w.getAttribute('role') === 'button'));
    clearApiSettings(); ok('clear api -> offline', !isLlmMode());
  });

  return R;
}

/* ---------------------------------------------------------------------------
   Node side: inject the test into a temp copy of the page and run Edge.
--------------------------------------------------------------------------- */
function main() {
  const html = fs.readFileSync(HTML, 'utf8');
  const errCatcher = `<script>window.__errs=[];addEventListener('error',function(e){__errs.push('error: '+e.message)});addEventListener('unhandledrejection',function(e){__errs.push('rejection: '+e.reason)});var __ce=console.error;console.error=function(){__errs.push('console.error: '+Array.prototype.join.call(arguments,' '));};</script>`;
  const runner = `<script>
    (function(){ var R; try { R = (${pageTest.toString()})(); } catch (e) { R = ['FAIL harness ' + e.message]; }
    setTimeout(function(){
      R.push((window.__errs.length === 0 ? 'PASS' : 'FAIL') + ' no JS/console errors (' + window.__errs.length + ')');
      window.__errs.forEach(function(e){ R.push('  ' + e); });
      document.body.insertAdjacentHTML('beforeend', '<pre id="o' + 'ut">' + R.join('\\n').replace(/&/g,'&amp;').replace(/</g,'&lt;') + '</pre>');
    }, 400); })();
  </script>`;
  const page = html.replace('<head>', '<head>' + errCatcher).replace('</body>', runner + '</body>');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kidaor-e2e-'));
  const file = path.join(dir, 'page.html');
  fs.writeFileSync(file, page, 'utf8');

  let dom;
  try {
    dom = execFileSync(findBrowser(), [
      '--headless', '--disable-gpu', '--no-first-run', `--user-data-dir=${path.join(dir, 'profile')}`,
      '--virtual-time-budget=20000', '--dump-dom', 'file:///' + file.replace(/\\/g, '/')
    ], { encoding: 'utf8', timeout: 90000, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }

  const m = dom.match(/<pre id="out">([\s\S]*?)<\/pre>/);
  if (!m) { console.error('No test output found in page.'); process.exit(2); }
  const lines = m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').split('\n');
  const failed = lines.filter(l => l.startsWith('FAIL'));
  const passed = lines.filter(l => l.startsWith('PASS')).length;
  lines.forEach(l => { if (!l.startsWith('PASS') || process.env.VERBOSE) console.log(l); });
  console.log(`\n${passed} passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
}

main();
