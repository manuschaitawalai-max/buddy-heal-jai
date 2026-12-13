import assert from 'node:assert/strict';
import {
  classifyStressTier,
  computeEngagementSummary,
  evaluatePrePostFollowUp,
  getPersonalizedPlan,
  MIND_QUEST_GAMES_META,
  RELAXING_GAMES_META,
  scoreTpss10,
} from './stressSegmentation';
import {
  createDefaultState,
  getCycleElapsedDay,
  getCurrentCycleWeek,
  getLocalDateKey,
  getUnlockedStage,
  getWeeklyQuestStats,
  hasCompletedToday21Day,
  is21DayCycleComplete,
  mergeRicherState,
} from './helpers';
import type { StressTestRecord } from '../types/app';

// 1. T-PSS-10 Scoring & Reverse-Scoring (Items 4, 5, 7, 8 -> indices 3, 4, 6, 7)
assert.equal(scoreTpss10([0, 0, 0, 4, 4, 0, 4, 4, 0, 0]), 0);
assert.equal(scoreTpss10([4, 4, 4, 0, 0, 4, 0, 0, 4, 4]), 40);
assert.equal(scoreTpss10([2, 2, 2, 2, 2, 2, 2, 2, 2, 2]), 20);

// 2. 3-Tier Segmentation Rules for T-PSS-10 (0-13 normal, 14-26 moderate, 27-40 high)
assert.equal(classifyStressTier(0, 0), 'normal');
assert.equal(classifyStressTier(13, 0), 'normal');
assert.equal(classifyStressTier(14, 0), 'moderate');
assert.equal(classifyStressTier(26, 0), 'moderate');
assert.equal(classifyStressTier(27, 0), 'high');
assert.equal(classifyStressTier(40, 0), 'high');
// Safety item >= 1 always forces high tier even if T-PSS-10 score is low
assert.equal(classifyStressTier(5, 1), 'high');
assert.equal(classifyStressTier(8, 2), 'high');

// 3. Personalized Recommendations & High-Tier Safety Warning
const normalPlan = getPersonalizedPlan('normal', []);
assert.equal(normalPlan.highStressWarning, null);
assert.ok(normalPlan.recommendedMqGames.includes(1));

const modSleepPlan = getPersonalizedPlan('moderate', ['sleep', 'quick_break']);
assert.equal(modSleepPlan.recommendedHealingTab, 'sleepmusic');
assert.equal(modSleepPlan.recommendedRelaxTab, 'bubble');
assert.equal(modSleepPlan.highStressWarning, null);

const highPlan = getPersonalizedPlan('high', ['counsel']);
assert.ok(highPlan.highStressWarning && highPlan.highStressWarning.length > 0);
assert.equal(highPlan.primaryView, 'assessment');
assert.equal(highPlan.actionCards[0].priority, 'referral');

// 4. Before & After Follow-Up Routing (T-PSS-10 /40)
const makeRec = (phase: 'pre' | 'post', score: number, safety = 0): StressTestRecord => ({
  phase,
  score,
  safety,
  answers: [0, 0, 0, 4, 4, 0, 4, 4, 0, 0],
  tier: classifyStressTier(score, safety),
  needs: [],
  timestamp: phase === 'pre' ? 1000 : 2000,
  dateText: 'test',
});

// Improved case (22 -> 10)
const improvedFollowUp = evaluatePrePostFollowUp(makeRec('pre', 22), makeRec('post', 10));
assert.equal(improvedFollowUp.outcome, 'improved');
assert.equal(improvedFollowUp.scoreDiff, -12);
assert.equal(improvedFollowUp.needsProfessionalSupport, false);

// Worsened case (10 -> 19)
const worsenedFollowUp = evaluatePrePostFollowUp(makeRec('pre', 10), makeRec('post', 19));
assert.equal(worsenedFollowUp.outcome, 'worsened');
assert.equal(worsenedFollowUp.scoreDiff, 9);
assert.equal(worsenedFollowUp.needsProfessionalSupport, true);

// High-risk case (30 -> 28 or safety=1)
const highFollowUp = evaluatePrePostFollowUp(makeRec('pre', 30), makeRec('post', 28));
assert.equal(highFollowUp.outcome, 'high_risk');
assert.equal(highFollowUp.needsProfessionalSupport, true);

const safetyTriggeredFollowUp = evaluatePrePostFollowUp(makeRec('pre', 10), makeRec('post', 6, 1));
assert.equal(safetyTriggeredFollowUp.outcome, 'high_risk');
assert.equal(safetyTriggeredFollowUp.needsProfessionalSupport, true);

// 5. Realistic 21-Day Cycle & Weekly Mind Quest (0/3, 0/21)
const startDay = new Date(2026, 2, 1);
assert.equal(getCycleElapsedDay('2026-03-01', new Date(2026, 2, 1)), 1);
assert.equal(getCycleElapsedDay('2026-03-01', new Date(2026, 2, 8)), 8);
assert.equal(getCycleElapsedDay('2026-03-01', new Date(2026, 2, 25)), 21);
assert.equal(getCurrentCycleWeek('2026-03-01', startDay), 1);
assert.equal(getCurrentCycleWeek('2026-03-01', new Date(2026, 2, 8)), 2);
assert.equal(getCurrentCycleWeek('2026-03-01', new Date(2026, 2, 16)), 3);

const cycleState = createDefaultState();
cycleState.challenge21.cycleStartDateKey = getLocalDateKey();
assert.equal(hasCompletedToday21Day(cycleState.challenge21), false);
cycleState.challenge21.daysStatus[1] = {
  day: 1,
  status: 'completed',
  dateKey: getLocalDateKey(),
  activity: 'เช็กอิน',
};
assert.equal(hasCompletedToday21Day(cycleState.challenge21), true);
cycleState.challenge21.weeklyQuestWeeks = [1, 2];
assert.equal(getWeeklyQuestStats(cycleState.challenge21).completedWeeksCount, 2);
assert.equal(is21DayCycleComplete(cycleState.challenge21), false);

// 6. All 6 Mind Quest & 4 Relaxing Games have explicit tier, age, and objective metadata
assert.equal(MIND_QUEST_GAMES_META.length, 6);
for (const g of MIND_QUEST_GAMES_META) {
  assert.ok(g.suitableTiers.length >= 1, `MQ ${g.gameNum} missing suitableTiers`);
  assert.ok(g.targetAge.length >= 5, `MQ ${g.gameNum} missing targetAge`);
  assert.ok(g.objective.length >= 10, `MQ ${g.gameNum} missing objective`);
}
assert.equal(RELAXING_GAMES_META.length, 4);
for (const g of RELAXING_GAMES_META) {
  assert.ok(g.suitableTiers.length >= 1);
  assert.ok(g.targetAge.length >= 5);
  assert.ok(g.objective.length >= 10);
}

// 7. Merge & Engagement Summary
const s1 = createDefaultState();
s1.stressPre = makeRec('pre', 20);
s1.stressPost = makeRec('post', 11);
s1.mindQuest.completedGames = [1, 2];
const s2 = createDefaultState();
s2.pdpaConsent = { accepted: true, acceptedAt: 12345, version: '1.0' };
const merged = mergeRicherState(s1, s2);
assert.equal(merged.pdpaConsent.accepted, true);
assert.equal(merged.stressPre?.score, 20);
assert.equal(merged.stressPost?.score, 11);

const engagement = computeEngagementSummary(merged);
assert.ok(engagement.badges.find((b) => b.id === 'pre_post_drop')?.unlocked);
assert.ok(engagement.badges.find((b) => b.id === 'first_quest')?.unlocked);

// 8. Mind Quest stage unlocking: must pass Stage 1 (games 1 & 2) before Stage 2, and Stage 2 (games 3 & 4) before Stage 3
assert.equal(getUnlockedStage([]), 1);
assert.equal(getUnlockedStage([1]), 1);
assert.equal(getUnlockedStage([2]), 1);
assert.equal(getUnlockedStage([3, 4, 5, 6]), 1);
assert.equal(getUnlockedStage([1, 2]), 2);
assert.equal(getUnlockedStage([1, 2, 3]), 2);
assert.equal(getUnlockedStage([1, 2, 3, 4]), 3);

console.log('ALL_STRESS_SEGMENTATION_TESTS_PASSED');
