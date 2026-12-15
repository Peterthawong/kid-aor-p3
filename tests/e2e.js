#!/usr/bin/env node
/**
 * End-to-end test for public/index.html (headless Edge/Chrome).
 *
 *   node tests/e2e.js
 *
 * Plays all 27 stages (3 subjects x 3 lessons x 3 stages) through real DOM clicks,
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
  const ok = (name, cond, extra) => R.push((cond ? 'PASS ' : 'FAIL ') + name + (!cond && extra !== undefined ? ' [got: ' + extra + ']' : ''));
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
  let exp = 0;
  const done = label => { exp++; ok(label + ' banner', banner()); ok(label + ' stars=' + exp, stars() === exp); };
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


  guard('migration v2 (18 stars)', () => {
    const v2 = createInitialState();
    ['math', 'science', 'english'].forEach(sub => { delete v2.sessionState.steps[sub][3]; v2.sessionState.activeLessons[sub] = 2; });
    delete v2.stageState.math3; delete v2.stageState.science3; delete v2.stageState.english3;
    ['math_time_elapsed', 'science_earth_sun_daynight', 'english_daily_routine_time'].forEach(k => delete v2.learningAnalytics.conceptMastery[k]);
    const keys = [];
    ['math', 'science', 'english'].forEach(sub => [1, 2].forEach(l => [1, 2, 3].forEach(k => keys.push(l === 1 ? `${sub}_${k}` : `${sub}${l}_${k}`))));
    v2.studentProfile.completedSteps = keys; v2.studentProfile.starsEarned = 18;
    Object.keys(v2.learningAnalytics.conceptMastery).forEach(k => { v2.learningAnalytics.conceptMastery[k] = 'mastered'; });
    localStorage.setItem(STORAGE_KEY, JSON.stringify(v2));
    appState = loadState(); renderAll();
    ok('migrate v2: 18 stars and 18 keys kept', stars() === 18 && appState.studentProfile.completedSteps.length === 18);
    ok('migrate v2: lesson-3 steps added (=1)', ['math', 'science', 'english'].every(sub => appState.sessionState.steps[sub][3] === 1));
    ok('migrate v2: lesson-3 stage state created', !!appState.stageState.math3 && !!appState.stageState.science3 && !!appState.stageState.english3);
    ok('migrate v2: new mastery keys added as not_started, old kept mastered', appState.learningAnalytics.conceptMastery.math_time_elapsed === 'not_started' &&
      appState.learningAnalytics.conceptMastery.science_earth_sun_daynight === 'not_started' &&
      appState.learningAnalytics.conceptMastery.english_daily_routine_time === 'not_started' &&
      appState.learningAnalytics.conceptMastery.math_fractions_equivalence === 'mastered');
    ok('migrate v2: active lesson 2 kept and renders', where('math', 2, 1));
    ['math', 'science', 'english'].forEach(sub => { switchSubject(sub); click("switchLesson('" + sub + "', 3)"); });
    ok('migrate v2: lesson 3 of every subject opens without error', where('english', 3, 1));
    fresh();
  });

  /* ================= B. LESSON 1 (9 stages) ================= */
  guard('M1-1', () => {
    ok('start on math L1 step1', where('math', 1, 1));
    let n = logN(); click('checkMathStep'); ok('M1-1 empty board is wrong', logN() === n + 1 && !banner());
    click('adjustMathBox(0, 1)'); click('checkMathStep'); wrong('M1-1 unequal', 'division_unequal_groups');
    click('resetMathStep');
    for (let i = 0; i < 4; i++) for (let b = 0; b < 3; b++) click(`adjustMathBox(${b}, 1)`);
    click('checkMathStep'); done('M1-1'); next();
  });
  guard('M1-2', () => {
    ok('now math L1 step2', where('math', 1, 2));
    for (let b = 0; b < 4; b++) { click(`adjustMathBox(${b}, 1)`); click(`adjustMathBox(${b}, 1)`); }
    click('checkMathStep'); wrong('M1-2 remainder too big', 'remainder_larger_than_divisor');
    for (let b = 0; b < 4; b++) click(`adjustMathBox(${b}, 1)`);
    click('checkMathStep'); ok('M1-2 reflection shown', /คำถามชวนคิด/.test($('interactive-stage').textContent) && !banner());
    click('answerMathReflection(false)'); wrong('M1-2 reflection wrong', 'division_why_remainder');
    click('answerMathReflection(true)'); done('M1-2'); next();
  });
  guard('M1-3', () => {
    ok('now math L1 step3', where('math', 1, 3));
    click('checkMathStep'); wrong('M1-3 prefilled mistake', 'remainder_larger_than_divisor');
    for (let b = 0; b < 4; b++) click(`adjustMathBox(${b}, 1)`);
    click('checkMathStep'); done('M1-3');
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
    click('togglePizzaSlice(1)'); click('togglePizzaSlice(2)'); click('checkMath2'); done('M2-1'); next();
  });
  guard('M2-2', () => {
    ok('now math L2 step2', where('math', 2, 2));
    ok('M2-2 two static pizzas (3 + 6 wedges)', document.querySelectorAll('#interactive-stage svg path').length === 9);
    click("answerPizzaCompare('B')"); wrong('M2-2 picks 1/6', 'larger_denominator_larger_piece');
    click("answerPizzaCompare('same')"); wrong('M2-2 picks same', 'larger_denominator_larger_piece');
    click("answerPizzaCompare('A')"); done('M2-2'); next();
  });
  guard('M2-3', () => {
    ok('now math L2 step3', where('math', 2, 3));
    click('checkMath2'); wrong('M2-3 nothing coloured', 'equivalent_fraction_mismatch');
    click('togglePizzaSlice(0)'); click('checkMath2'); wrong('M2-3 only 1/4', 'equivalent_fraction_mismatch');
    click('togglePizzaSlice(1)'); click('togglePizzaSlice(2)'); click('checkMath2'); wrong('M2-3 3/4', 'equivalent_fraction_mismatch');
    click('togglePizzaSlice(2)'); click('checkMath2'); done('M2-3');
    ok('M2-3 math_fractions_equivalence mastered', appState.learningAnalytics.conceptMastery.math_fractions_equivalence === 'mastered');
    ok('M2-3 last-step button offers lesson 3', $('next-step-btn').textContent.includes('บทที่ 3'));
    next(); ok('M2 end -> math lesson 3 step 1', where('math', 3, 1));
  });


  /* ================= C2. MATH LESSON 3 (clock) ================= */
  guard('M3-1', () => {
    ok('M3-1 clock starts at 07:00 with digital shown', $('clock-digital') && $('clock-digital').textContent.includes('07:00'));
    ok('M3-1 clock face has 60 ticks + 12 numerals', document.querySelectorAll('#interactive-stage svg line').length >= 62 && document.querySelectorAll('#interactive-stage svg text').length === 12);
    const hand = c => parseFloat(document.querySelector('#interactive-stage .' + c).dataset.final);
    ok('M3-1 at 07:00 hour hand=210deg, minute hand=2520deg(unwrapped)', hand('hand-h') === 210 && hand('hand-m') === 2520);
    click('checkClock'); wrong('M3-1 not moved yet', 'clock_hour_hand_confusion');
    click('adjustClock(30)'); click('adjustClock(5)'); click('checkClock'); wrong('M3-1 stops at 07:35', 'clock_hour_hand_confusion');
    click('adjustClock(15)'); click('checkClock'); wrong('M3-1 overshoots to 07:50', 'clock_hour_hand_confusion');
    click('adjustClock(-5)');
    ok('M3-1 07:45 -> hour hand sits between 7 and 8 (232.5deg), minute hand at 9', hand('hand-h') === 232.5 && hand('hand-m') % 360 === 270 && $('clock-digital').textContent.includes('07:45'));
    click('toggleDigital'); ok('M3-1 digital can be hidden', !$('clock-digital')); click('toggleDigital'); ok('M3-1 digital can be shown again', !!$('clock-digital'));
    click('checkClock'); ok('M3-1 07:45 reached -> hour-hand question, no banner yet', /ตอน 07:45 น. เข็มสั้นชี้ตรงไหน/.test($('interactive-stage').textContent) && !banner());
    click("answerClockHand('exact7')"); wrong('M3-1 hour hand exactly on 7', 'clock_hour_hand_confusion');
    click("answerClockHand('between')"); done('M3-1'); next();
  });
  guard('M3-2', () => {
    ok('now math L3 step2', where('math', 3, 2));
    ok('M3-2 starts at locked 09:40', $('clock-digital').textContent.includes('09:40') && $('clock-elapsed').textContent === '0');
    click('adjustClock(-5)'); ok('M3-2 cannot go before the start time', $('clock-digital').textContent.includes('09:40'));
    click('checkClock'); wrong('M3-2 nothing moved', 'time_base100_confusion');
    click('adjustClock(15)'); click('adjustClock(5)');
    ok('M3-2 hand crossed 12: 10:00 and 20 minutes elapsed', $('clock-digital').textContent.includes('10:00') && $('clock-elapsed').textContent === '20');
    click('checkClock'); wrong('M3-2 stops at 10:00 (20 min)', 'time_base100_confusion');
    click('adjustClock(30)'); click('checkClock'); wrong('M3-2 overshoots to 10:30', 'time_base100_confusion');
    [1, 2, 3].forEach(() => click('adjustClock(-5)')); ok('M3-2 shows 35 minutes at 10:15', $('clock-digital').textContent.includes('10:15') && $('clock-elapsed').textContent === '35');
    click('checkClock'); done('M3-2'); next();
  });
  guard('M3-3', () => {
    ok('now math L3 step3', where('math', 3, 3));
    ok('M3-3 starts 13:20, digital hidden by default (read the hands)', !$('clock-digital') && $('clock-elapsed').textContent === '0');
    ok('M3-3 answers hidden until the clock reaches 14:05', !document.querySelector('[onclick*="answerElapsed"]'));
    click('adjustClock(30)'); click('adjustClock(15)');
    ok('M3-3 elapsed counter = 45 and answers appear', $('clock-elapsed').textContent === '45' && document.querySelectorAll('[onclick*="answerElapsed"]').length === 3);
    click('answerElapsed(85)'); wrong('M3-3 answers 85 (base-100 subtraction)', 'time_subtraction_base100');
    click('answerElapsed(35)'); wrong('M3-3 answers 35', 'time_subtraction_base100');
    click('answerElapsed(45)'); done('M3-3');
    ok('M3-3 time_elapsed mastered', appState.learningAnalytics.conceptMastery.math_time_elapsed === 'mastered');
    ok('M3-3 last-step button = change subject', $('next-step-btn').textContent.includes('เปลี่ยนวิชา'));
    next(); ok('M3 end -> science lesson 1 step 1', where('science', 1, 1));
  });

  /* ================= D. SCIENCE LESSON 1 ================= */
  guard('S1-1', () => {
    const ids = ['iron_nail', 'aluminum_can', 'paperclip', 'copper_coin', 'eraser', 'wooden_spoon'];
    ok('S1-1 run button disabled until all predicted', [...document.querySelectorAll('#interactive-stage button')].find(b => (b.getAttribute('onclick') || '').includes('runMagnetExperiment')).disabled);
    ids.forEach(id => click(`predictMagnet('${id}', '${['iron_nail', 'aluminum_can', 'paperclip', 'copper_coin'].includes(id) ? 'attract' : 'no'}')`));
    click('runMagnetExperiment'); wrong('S1-1 thought all metals magnetic', 'all_metals_magnetic');
    click('answerScience1Reflection(false)'); ok('S1-1 wrong reflection', !banner());
    click('answerScience1Reflection(true)'); done('S1-1'); next();
  });
  guard('S1-2', () => {
    ok('now science L1 step2', where('science', 1, 2));
    click("selectTestPole('N')"); click('testMysteryPole');
    click("guessMysteryPole('S')"); wrong('S1-2 wrong pole', 'like_poles_attract_confusion');
    click("guessMysteryPole('N')"); done('S1-2'); next();
  });
  guard('S1-3', () => {
    ok('now science L1 step3', where('science', 1, 3));
    click('activateRoverMagnet'); ok('S1-3 wrong spot', !banner());
    click('moveRover(1)'); click('activateRoverMagnet'); done('S1-3');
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
    click('runEnergyTest1'); done('S2-1'); next();
  });
  guard('S2-2', () => {
    ok('now science L2 step2', where('science', 2, 2));
    ok('S2-2 test disabled with no selection', [...document.querySelectorAll('#interactive-stage button')].find(b => (b.getAttribute('onclick') || '').includes('runTvTest')).disabled);
    click("toggleEnergy2('light')"); click('runTvTest'); wrong('S2-2 only light', 'energy_single_form_only');
    click("toggleEnergy2('sound')"); click("toggleEnergy2('heat')"); click('runTvTest'); wrong('S2-2 extra heat', 'heat_vs_wind_confusion');
    click("toggleEnergy2('heat')"); click('runTvTest'); done('S2-2'); next();
  });
  guard('S2-3', () => {
    ok('now science L2 step3', where('science', 2, 3));
    click("chooseAppliance3('lamp')"); click('testAppliance3'); wrong('S2-3 lamp only light', 'energy_single_form_only');
    click("chooseAppliance3('speaker')"); click('testAppliance3'); wrong('S2-3 speaker only sound', 'energy_single_form_only');
    click("chooseAppliance3('dryer')"); click('testAppliance3');
    ok('S2-3 dryer ok, reflection question appears', appState.stageState.science2[3].partA && /คำถามสรุป/.test($('interactive-stage').textContent) && !banner());
    click("answerBulb('light_only')"); wrong('S2-3 bulb only light', 'bulb_only_light_misconception');
    click("answerBulb('light_and_heat')"); done('S2-3');
    ok('S2-3 science_energy_transformation mastered', appState.learningAnalytics.conceptMastery.science_energy_transformation === 'mastered');
    next(); ok('S2 end -> science lesson 3 step 1', where('science', 3, 1));
  });


  /* ================= E2. SCIENCE LESSON 3 (sun, earth, directions) ================= */
  guard('S3-1', () => {
    ok('S3-1 earth model svg, pin starts in daytime', document.querySelectorAll('#interactive-stage svg').length >= 1 && $('earth-state').textContent.includes('กลางวัน'));
    ok('S3-1 question hidden until the pin is in the night', !document.querySelector('[onclick*="answerDayNight"]'));
    click('rotateEarth()'); click('rotateEarth()');
    ok('S3-1 after 2 turns the pin is at night and the question shows', $('earth-state').textContent.includes('กลางคืน') && document.querySelectorAll('[onclick*="answerDayNight"]').length === 2);
    click("answerDayNight('sun_moves')"); wrong('S3-1 sun moves around earth', 'sun_moves_around_earth');
    click("answerDayNight('earth_spins')"); done('S3-1'); next();
  });
  guard('S3-2', () => {
    ok('now science L3 step2', where('science', 3, 2));
    const n = logN(); click('checkCompass'); ok('S3-2 empty compass is not graded', logN() === n && !banner());
    click("pickDirection('front', 'W')"); click("pickDirection('back', 'E')"); click('checkCompass'); wrong('S3-2 swapped E/W', 'direction_east_west_swap');
    click("pickDirection('front', 'E')"); click("pickDirection('back', 'S')"); click('checkCompass'); wrong('S3-2 back = south', 'direction_east_west_swap');
    click("pickDirection('back', 'W')"); click('checkCompass'); done('S3-2'); next();
  });
  guard('S3-3', () => {
    ok('now science L3 step3', where('science', 3, 3));
    ok('S3-3 check disabled until the switch was tried', [...document.querySelectorAll('#interactive-stage button')].find(b => (b.getAttribute('onclick') || '').includes('checkSources')).disabled);
    click('toggleSun'); ok('S3-3 sun off -> plant wilts, cold, no solar power', /เหี่ยวเฉา/.test($('interactive-stage').textContent) && /หนาวเย็น/.test($('interactive-stage').textContent) && /ไม่มีไฟฟ้า/.test($('interactive-stage').textContent));
    click('toggleSun'); ok('S3-3 sun back on -> normal', /เติบโตดี/.test($('interactive-stage').textContent));
    click("toggleSource('wind')"); click("toggleSource('water')"); click('checkSources'); wrong('S3-3 only wind+water', 'sun_importance_gap');
    click("toggleSource('sun')"); click("toggleSource('rock')"); click('checkSources'); wrong('S3-3 includes a rock', 'sun_importance_gap');
    click("toggleSource('rock')"); click('checkSources'); done('S3-3');
    ok('S3-3 science_earth_sun_daynight mastered', appState.learningAnalytics.conceptMastery.science_earth_sun_daynight === 'mastered');
    next(); ok('S3 end -> english lesson 1 step 1', where('english', 1, 1));
  });

  /* ================= F. ENGLISH LESSON 1 ================= */
  guard('E1-1', () => {
    click("selectMapPlace('hospital')"); wrong('E1-1 same side as bakery', 'confuse_opposite_next_to');
    click("selectMapPlace('park')"); wrong('E1-1 right row wrong column', 'vocab_context_gap');
    click("selectMapPlace('school')"); done('E1-1'); next();
  });
  guard('E1-2', () => {
    ok('now english L1 step2', where('english', 1, 2));
    click("selectMapPlace('library')"); wrong('E1-2 library', 'misunderstand_between');
    click("selectMapPlace('park')"); done('E1-2'); next();
  });
  guard('E1-3', () => {
    ok('now english L1 step3', where('english', 1, 3));
    [0, 1, 3, 5].forEach(i => click(`addSentenceBlock(${i})`)); click('checkEnglishStep3'); wrong('E1-3 opposite', 'confuse_opposite_next_to');
    click('clearSentenceBlocks'); [5, 2, 1, 0].forEach(i => click(`addSentenceBlock(${i})`)); click('checkEnglishStep3'); wrong('E1-3 bad order', 'english_sentence_order');
    click('clearSentenceBlocks'); [0, 1, 2, 5].forEach(i => click(`addSentenceBlock(${i})`)); click('checkEnglishStep3'); done('E1-3');
    next(); ok('E1 end -> english lesson 2 step 1', where('english', 2, 1));
  });

  /* ================= G. ENGLISH LESSON 2 ================= */
  guard('E2-1', () => {
    click('checkArticles'); ok('E2-1 incomplete answers are not graded', !banner() && stars() === exp);
    click("chooseArticle('apple', 'a')"); click("chooseArticle('sandwich', 'a')"); click("chooseArticle('egg', 'an')");
    click('checkArticles'); wrong('E2-1 a apple', 'confuse_a_an_sound');
    click("chooseArticle('apple', 'an')"); click('checkArticles'); done('E2-1'); next();
  });
  guard('E2-2', () => {
    ok('now english L2 step2', where('english', 2, 2));
    click("chooseArticle('banana', 'a')"); click("chooseArticle('milk', 'a')"); click("chooseArticle('cookies', 'a')");
    click('checkArticles'); wrong('E2-2 a milk / a cookies', 'use_a_with_uncountable_or_plural');
    click("chooseArticle('milk', 'some')"); click("chooseArticle('cookies', 'some')"); click("chooseArticle('banana', 'an')");
    click('checkArticles'); wrong('E2-2 an banana', 'confuse_a_an_sound');
    click("chooseArticle('banana', 'a')"); click('checkArticles'); done('E2-2'); next();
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
    click('checkCafeStep3'); done('E2-3');
    ok('E2-3 english_contextual_ordering mastered', appState.learningAnalytics.conceptMastery.english_contextual_ordering === 'mastered');
    next(); ok('E2 end -> english lesson 3 step 1', where('english', 3, 1));
  });


  /* ================= G2. ENGLISH LESSON 3 (daily routines) ================= */
  guard('E3-1', () => {
    ok('E3-1 three routine cards with sound + mini clocks', document.querySelectorAll('[onclick*="speakRoutine"]').length === 3 && document.querySelectorAll('#interactive-stage svg').length >= 9);
    click('checkRoutine1'); ok('E3-1 incomplete answers are not graded', !banner());
    click("chooseRoutineTime('wake', 390)"); click("chooseRoutineTime('school', 450)"); click("chooseRoutineTime('bed', 540)");
    click('checkRoutine1'); wrong('E3-1 wake 06:30 instead of 06:00', 'routine_time_mismatch');
    click("chooseRoutineTime('wake', 360)"); click("chooseRoutineTime('school', 420)"); click('checkRoutine1'); wrong('E3-1 school 07:00 instead of 07:30', 'routine_time_mismatch');
    click("chooseRoutineTime('school', 450)"); click('checkRoutine1'); done('E3-1'); next();
  });
  guard('E3-2', () => {
    ok('now english L3 step2', where('english', 3, 2));
    ok('E3-2 question audio + 3 answer options with audio', !!document.querySelector('[onclick*="speakRoutine(\'q\')"]') && document.querySelectorAll('[onclick*="answerRoutine2"]').length === 3 && document.querySelectorAll('[onclick*="speakQ2"]').length === 3);
    click("answerRoutine2('in')"); wrong('E3-2 "in four thirty"', 'time_preposition_in_at');
    click("answerRoutine2('bed')"); wrong('E3-2 "go to bed"', 'routine_meaning_confusion');
    click("answerRoutine2('ok')"); done('E3-2'); next();
  });
  guard('E3-3', () => {
    ok('now english L3 step3', where('english', 3, 3));
    const bank = EN3_BANK;
    const idx = (w, skip = []) => bank.findIndex((x, i) => x === w && !skip.includes(i));
    const add = i => click(`addRoutineBlock(${i})`);
    ok('E3-3 word bank has decoys (in, dinner, eight) and a duplicate "at"', ['in', 'dinner', 'eight'].every(w => bank.includes(w)) && bank.filter(w => w === 'at').length === 2);
    ['I eat', 'breakfast', 'in', 'seven', "o'clock."].forEach(w => add(idx(w)));
    click('checkRoutine3'); wrong('E3-3 uses "in"', 'time_preposition_in_at');
    click('clearRoutineBlocks');
    ['breakfast', 'I eat', 'at', 'eight', "o'clock."].forEach(w => add(idx(w)));
    click('checkRoutine3'); wrong('E3-3 bad order + eight', 'routine_sentence_order');
    click('clearRoutineBlocks');
    add(idx('at')); add(idx('at', [idx('at')]));
    ok('E3-3 both "at" tiles usable (index tracking)', appState.stageState.english3[3].chosenIdx.length === 2 && document.querySelectorAll('#interactive-stage button[disabled]').length === 2);
    click('clearRoutineBlocks');
    const at2 = bank.lastIndexOf('at');
    add(idx('I eat')); add(idx('breakfast')); add(at2); add(idx('seven')); add(idx("o'clock."));
    ok('E3-3 listen button present', !![...document.querySelectorAll('#interactive-stage button')].find(b => (b.getAttribute('onclick') || '').includes('speakEnglish(getRoutineSentence())')));
    ok('E3-3 built sentence matches (using the 2nd "at")', getRoutineSentence() === EN3_TARGET);
    click('checkRoutine3'); done('E3-3');
    ok('E3-3 english_daily_routine_time mastered', appState.learningAnalytics.conceptMastery.english_daily_routine_time === 'mastered');
    next(); ok('E3 end -> rotated back to math', appState.sessionState.activeSubject === 'math');
  });

  /* ================= H. FINAL STATE ================= */
  guard('final', () => {
    const cs = appState.studentProfile.completedSteps;
    ok('27 completed steps, no duplicates', cs.length === 27 && new Set(cs).size === 27);
    ok('key format: lesson1 math_1, lesson2 math2_1', cs.includes('math_1') && cs.includes('math2_1') && cs.includes('science2_3') && cs.includes('english2_2') && cs.includes('math3_1') && cs.includes('science3_3') && cs.includes('english3_2'));
    ok('stars = 27 and badge shows 27 (/27)', stars() === 27 && $('stars-count').textContent === '27' && $('stars-count').parentElement.textContent.includes('/27'));
    ok('all 9 mastery flags mastered', Object.keys(appState.learningAnalytics.conceptMastery).length === 9 && Object.values(appState.learningAnalytics.conceptMastery).every(v => v === 'mastered'));
    const log = appState.learningAnalytics.misconceptionLog;
    ok('every misconception resolved', log.length > 0 && log.every(l => l.resolved));
    const NEW_TAGS = ['fraction_denominator_confusion', 'larger_denominator_larger_piece', 'equivalent_fraction_mismatch', 'heat_vs_wind_confusion', 'energy_single_form_only', 'bulb_only_light_misconception', 'confuse_a_an_sound', 'use_a_with_uncountable_or_plural', 'café_order_structure'];
    ok('all 9 lesson-2 misconception tags were triggered', NEW_TAGS.every(t => log.some(l => l.misconceptionTag === t && l.lesson === 2)));
    const TAGS3 = ['clock_hour_hand_confusion', 'time_base100_confusion', 'time_subtraction_base100', 'sun_moves_around_earth', 'direction_east_west_swap', 'sun_importance_gap', 'routine_time_mismatch', 'time_preposition_in_at', 'routine_meaning_confusion', 'routine_sentence_order'];
    ok('all 10 lesson-3 misconception tags were triggered', TAGS3.every(t => log.some(l => l.misconceptionTag === t && l.lesson === 3)));
    ok('every new tag (lesson 2 + 3) has 3 Socratic levels', NEW_TAGS.concat(TAGS3).every(t => Array.isArray(SOCRATIC_RULES[t]) && SOCRATIC_RULES[t].length === 3));
    ok('lesson-3 level 1-2 hints never spell out the final answer', ['time_base100_confusion', 'sun_moves_around_earth', 'direction_east_west_swap'].every(t => !/ตะวันออก \(E\) เพราะ|= 45|ไม่ใช่ 100 นาที ถ้า/.test(SOCRATIC_RULES[t][0])));
    ok('persisted to localStorage', JSON.parse(localStorage.getItem(STORAGE_KEY)).studentProfile.starsEarned === 27);
    // reload round-trip keeps the state
    appState = loadState(); renderAll();
    ok('reload keeps 27 stars and lesson positions', stars() === 27 && appState.sessionState.steps.science[2] === 3);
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
    const OBEC = {
      math: ['ค 1.1 ป.3/7', 'ค 1.1 ป.3/3, ป.3/4', 'ค 2.1 ป.3/2'],
      science: ['ว 2.2 ป.3/2–4', 'ว 2.3 ป.3/1', 'ว 3.1 ป.3/1–3, ว 2.3 ป.3/2'],
      english: ['ต 1.1 ป.3/3–4, ต 1.3 ป.3/1', 'ต 1.2 ป.3/3–4', 'ต 1.1 ป.3/3–4, ต 1.2 ป.3/4, ต 3.1 ป.3/1']
    };
    Object.keys(OBEC).forEach(sub => {
      switchSubject(sub);
      ok(sub + ': lesson switcher has 3 buttons', document.querySelectorAll('#lesson-switcher button').length === 3);
      OBEC[sub].forEach((code, i) => {
        click(`switchLesson('${sub}', ${i + 1})`);
        ok(`OBEC badge ${sub} lesson ${i + 1} = ${code}`, $('obec-badge').textContent === `อิง สพฐ. ${code}` && ($('obec-badge').getAttribute('aria-label') || '').includes(code));
      });
    });
    switchSubject('math'); click("switchLesson('math', 2)");

  });


  /* ================= I2. THAI VOICE FOR P'MON (Web Speech API) ================= */
  guard('tts', () => {
    const synth = window.speechSynthesis;
    const rec = { spoken: [], cancels: 0 };
    synth.speak = u => { rec.spoken.push(u); };      // keep the headless run silent + observable
    synth.cancel = () => { rec.cancels++; };
    const RealUtter = window.SpeechSynthesisUtterance;
    window.SpeechSynthesisUtterance = function (text) { this.text = text; };   // plain object so any fake voice is accepted
    const V = (name, lang) => ({ name, lang });
    const zira = V('Microsoft Zira - English (United States)', 'en-US');
    const kanya = V('Kanya', 'th-TH');
    const premwadee = V('Microsoft Premwadee Online (Natural) - Thai (Thailand)', 'th-TH');
    const googleThai = V('Google ภาษาไทย', 'th-TH');
    let voices = [zira, kanya, googleThai, premwadee];
    synth.getVoices = () => voices;
    const last = () => rec.spoken[rec.spoken.length - 1];
    const aiBtns = () => [...document.querySelectorAll('#tutor-chat-feed [data-speak-key]')];
    const msgs = () => appState.tutorChat.messages;

    // --- text cleaning
    const cleaned = cleanForSpeech('สวัสดี 😊 **เก่ง**_มาก_ `ok` # หัวข้อ  \n  ✨ 1️⃣ ลอง 👩‍🏫');
    ok('cleanForSpeech strips emoji, markdown and extra spaces', cleaned === 'สวัสดี เก่งมาก ok หัวข้อ 1 ลอง', cleaned);
    ok('cleanForSpeech tolerates empty / null', cleanForSpeech('') === '' && cleanForSpeech(null) === '' && cleanForSpeech('😊✨') === '');

    // --- auto-speak toggle: default off, persists in localStorage
    ok('auto-speak default is off', appState.sessionState.autoSpeakTutor === false && $('auto-speak-btn').getAttribute('aria-pressed') === 'false');
    click('toggleAutoSpeak');
    ok('auto-speak toggles on (state + aria + button)', appState.sessionState.autoSpeakTutor === true && $('auto-speak-btn').getAttribute('aria-pressed') === 'true' && /เปิด/.test($('auto-speak-btn').textContent));
    ok('auto-speak saved to localStorage', JSON.parse(localStorage.getItem(STORAGE_KEY)).sessionState.autoSpeakTutor === true);
    appState = loadState(); renderAll();
    ok('auto-speak survives reload', appState.sessionState.autoSpeakTutor === true && $('auto-speak-btn').getAttribute('aria-pressed') === 'true');
    click('toggleAutoSpeak');
    ok('auto-speak toggles back off and is saved', appState.sessionState.autoSpeakTutor === false && JSON.parse(localStorage.getItem(STORAGE_KEY)).sessionState.autoSpeakTutor === false);

    // --- listen button on every finished tutor bubble
    addTutorMessage('ai', '**สวัสดี** 😊 ลองดูใหม่นะ ✨');
    const aiCount = msgs().filter(m => m.sender === 'ai' && !m.isPending).length;
    ok('every tutor bubble has a listen button (aria-label)', aiBtns().length === aiCount && aiBtns().every(b => b.getAttribute('aria-label') === 'ฟังเสียงพี่ม่อน' && b.textContent.includes('🔊 ฟัง')));
    ok('student bubbles have no listen button', document.querySelectorAll('#tutor-chat-feed .bg-indigo-600 [data-speak-key]').length === 0);
    const spokenBefore = rec.spoken.length, cancelsBefore = rec.cancels;
    aiBtns()[aiBtns().length - 1].click();
    ok('clicking Listen speaks once, cancelling first', rec.spoken.length === spokenBefore + 1 && rec.cancels > cancelsBefore);
    ok('utterance: th-TH, rate 0.95, cleaned text', last().lang === 'th-TH' && Math.abs(last().rate - 0.95) < 0.001 && last().text === 'สวัสดี ลองดูใหม่นะ');

    // --- stop button / tap again to stop
    last().onstart();
    const btn = aiBtns()[aiBtns().length - 1];
    ok('while speaking the button becomes Stop', btn.textContent.includes('⏹️ หยุด') && btn.getAttribute('aria-label') === 'หยุดเสียงพี่ม่อน');
    const c2 = rec.cancels;
    btn.click();
    ok('tapping again stops the voice', rec.cancels > c2 && aiBtns()[aiBtns().length - 1].textContent.includes('🔊 ฟัง'));
    last().onend();
    ok('onend after stop is harmless', aiBtns().every(b => b.getAttribute('aria-label') === 'ฟังเสียงพี่ม่อน'));

    // --- auto speak behaviour
    click('toggleAutoSpeak');
    let n = rec.spoken.length;
    addTutorMessage('ai', 'ข้อความใหม่จากพี่ม่อน 🎉');
    ok('auto-speak reads a new tutor message', rec.spoken.length === n + 1 && last().text === 'ข้อความใหม่จากพี่ม่อน');
    n = rec.spoken.length;
    addTutorMessage('ai', 'พี่ม่อนกำลังคิด... 🤔', 1, true);
    ok('pending "thinking" message is NOT read aloud', rec.spoken.length === n);
    ok('pending message has no Listen button yet', aiBtns().length === msgs().filter(m => m.sender === 'ai' && !m.isPending).length);
    replaceLastPendingTutorMessage('คำตอบจริงจากพี่ม่อน');
    ok('resolved message is read once it arrives', rec.spoken.length === n + 1 && last().text === 'คำตอบจริงจากพี่ม่อน');
    n = rec.spoken.length;
    addTutorMessage('student', 'ข้อความของนักเรียน');
    ok('student messages are never read aloud', rec.spoken.length === n);

    // --- muting the system stops speech immediately and silences auto-speak
    const c3 = rec.cancels;
    click('toggleSound');
    ok('mute button cancels speech right away', appState.sessionState.soundEnabled === false && rec.cancels > c3);
    n = rec.spoken.length;
    addTutorMessage('ai', 'ตอนปิดเสียงระบบ');
    ok('auto-speak stays silent while the system is muted', rec.spoken.length === n);
    click('toggleSound');
    ok('sound back on', appState.sessionState.soundEnabled === true);
    click('toggleAutoSpeak');   // turn auto-speak off again


    // --- Thai voice selection (never an English voice)
    const spokeWith = () => { const n0 = rec.spoken.length; speakThai('ทดสอบเสียง'); return rec.spoken.length === n0 + 1 ? last().voice : null; };
    ok('voice pick: Premwadee/Natural beats Google and Kanya', pickThaiVoice() === premwadee && spokeWith() === premwadee);
    voices = [zira, kanya, googleThai];
    ok('voice pick: Google beats other Thai voices', pickThaiVoice() === googleThai && spokeWith() === googleThai);
    voices = [zira, V('Microsoft Niwat Online (Natural)', 'th-TH'), V('Microsoft Achara Online', 'th-TH')];
    ok('voice pick: Niwat before Achara (priority order)', /Niwat/.test(pickThaiVoice().name));
    voices = [zira, kanya];
    ok('voice pick: other Thai voice (Kanya) is used when no preferred one', pickThaiVoice() === kanya && spokeWith() === kanya);
    voices = [zira, V('Android Thai', 'th_TH')];
    ok('voice pick: lang with underscore th_TH counts as Thai', !!pickThaiVoice() && spokeWith() !== null);
    voices = [V('Some English Voice', 'en-GB'), V('Thai-looking name but German', 'de-DE')];
    ok('voice pick: names that merely sound Thai are ignored if lang is not th', pickThaiVoice() === null);

    // --- no Thai voice at all: do not speak, show the notice in chat
    voices = [zira, V('Microsoft David', 'en-US')];
    const nBefore = rec.spoken.length, cBefore = rec.cancels;
    const result = speakThai('ข้อความภาษาไทย', null, { manual: true });
    ok('no Thai voice: speakThai returns false and nothing is spoken', result === false && rec.spoken.length === nBefore);
    ok('no Thai voice: current speech is cancelled', rec.cancels > cBefore);
    ok('no Thai voice: friendly notice appears in the chat', msgs()[msgs().length - 1].text === 'อุปกรณ์นี้ยังไม่รองรับเสียงภาษาไทย (แนะนำเปิดใน Microsoft Edge หรือมือถือ)');
    aiBtns()[0].click();
    ok('no Thai voice: Listen button shows the notice instead of an English voice', rec.spoken.length === nBefore && msgs()[msgs().length - 1].text.includes('ยังไม่รองรับเสียงภาษาไทย'));
    // automatic reading tells the child only once, then stays quiet
    appState.sessionState.autoSpeakTutor = true;
    const countNotices = () => msgs().filter(m => m.text.includes('ยังไม่รองรับเสียงภาษาไทย')).length;
    speechNoticeShown['no-thai-voice'] = false;
    addTutorMessage('ai', 'ข้อความอัตโนมัติ 1'); const k1 = countNotices();
    addTutorMessage('ai', 'ข้อความอัตโนมัติ 2'); const k2 = countNotices();
    ok('no Thai voice: auto-speak shows the notice once, not on every message', k2 === k1 && rec.spoken.length === nBefore);
    appState.sessionState.autoSpeakTutor = false;

    // --- voices that load late (voiceschanged)
    voices = [];
    const nLate = rec.spoken.length;
    const early = speakThai('รอเสียงโหลด');
    ok('voices not loaded yet: waits instead of failing', early === true && rec.spoken.length === nLate);
    voices = [zira, premwadee];
    synth.dispatchEvent(new Event('voiceschanged'));
    ok('after voiceschanged the Thai voice speaks', rec.spoken.length === nLate + 1 && last().voice === premwadee && last().text === 'รอเสียงโหลด');
    const nLate2 = rec.spoken.length; voices = [];
    speakThai('คำขอเก่า'); speakThai('คำขอใหม่ล่าสุด');
    voices = [kanya]; synth.dispatchEvent(new Event('voiceschanged'));
    ok('several waiting requests: only the latest one is spoken', rec.spoken.length === nLate2 + 1 && last().text === 'คำขอใหม่ล่าสุด');

    // --- safe when speechSynthesis does not exist at all
    const own = Object.getOwnPropertyDescriptor(window, 'speechSynthesis');
    let overridden = false;
    try { Object.defineProperty(window, 'speechSynthesis', { value: undefined, configurable: true }); overridden = window.speechSynthesis === undefined; } catch (e) { /* not overridable here */ }
    if (overridden) {
      let threw = false, res;
      try {
        res = speakThai('สวัสดี');
        aiBtns()[0].click();
        appState.sessionState.autoSpeakTutor = true; addTutorMessage('ai', 'ไม่มีเสียงในเบราว์เซอร์นี้');
        toggleSound(); toggleSound();
      } catch (e) { threw = true; }
      ok('no speechSynthesis: speakThai returns false and nothing throws', threw === false && res === false);
      ok('no speechSynthesis: friendly fallback message shown', msgs().some(m => /อ่านออกเสียงภาษาไทยไม่ได้/.test(m.text)));
      appState.sessionState.autoSpeakTutor = false;
      if (own) Object.defineProperty(window, 'speechSynthesis', own); else delete window.speechSynthesis;
    }
    delete synth.speak; delete synth.cancel; delete synth.getVoices;   // restore the real methods
    window.SpeechSynthesisUtterance = RealUtter;
    ok('real speechSynthesis restored', typeof window.speechSynthesis.speak === 'function');

    // --- real (unpatched) call in this headless browser must not throw even without a Thai voice
    let realThrew = false;
    try { speakThai('ทดสอบเสียงไทย'); aiBtns()[0].click(); stopSpeaking(); } catch (e) { realThrew = true; }
    ok('real speak/stop in headless browser does not throw', !realThrew);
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


  /* ================= K. NO voiceschanged EVER FIRES (timeout path) ================= */
  guard('tts-timeout', () => {
    const synth = window.speechSynthesis;
    let spoken = 0;
    synth.speak = () => { spoken++; };
    synth.cancel = () => {};
    synth.getVoices = () => [];                       // list never loads, event never fires
    speechNoticeShown['no-thai-voice'] = false;
    const before = appState.tutorChat.messages.length;
    const r = speakThai('ไม่มีอีเวนต์', null, { manual: true });
    ok('timeout path: request is accepted and waits', r === true && spoken === 0);
    setTimeout(() => {
      const last = appState.tutorChat.messages[appState.tutorChat.messages.length - 1];
      ok('timeout path: gives up after ~1.5s, nothing spoken, notice shown', spoken === 0 && last && /ยังไม่รองรับเสียงภาษาไทย/.test(last.text) && appState.tutorChat.messages.length >= Math.min(30, before + 1));
      delete synth.speak; delete synth.cancel; delete synth.getVoices;
    }, 1900);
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
    }, 2600); })();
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
