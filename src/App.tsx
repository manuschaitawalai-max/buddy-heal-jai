import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AuthModal } from './components/AuthModal';
import { EntryAuthGate } from './components/EntryAuthGate';
import { HeaderNav } from './components/HeaderNav';
import { StressPreTestGate } from './components/StressPreTestGate';
import { Toast } from './components/Toast';
import { MOOD_META } from './data/content';
import {
  addAffirmationToCloud,
  addJournalToCloud,
  addMoodToCloud,
  addReferralToCloud,
  addStressLogToCloud,
  addTestFeedbackToCloud,
  auth,
  checkLinkedGmailExistsInCloud,
  checkRegisteredAppAccountInCloud,
  clearActiveAccountBackupSession,
  clearChallengeDaysInCloud,
  clearCloudUserData,
  confirmPasswordResetFirebase,
  deleteCloudAccountCompletely,
  deleteJournalFromCloud,
  ensureCloudUserProfile,
  getRegisteredAppAccountInCloud,
  isAppEmailUser,
  loadActiveAccountBackupFromCloud,
  loadAppAccountBackupFromCloud,
  loadUserCloudState,
  loginWithEmailFirebase,
  pushAppAccountBackupToCloud,
  pushAppStateToSyncedGmailCloud,
  registerAppAccountInCloud,
  registerWithEmailFirebase,
  reloadCurrentFirebaseUser,
  resendVerificationEmail,
  saveAssessmentToCloud,
  saveChallengeDayToCloud,
  sendPasswordResetFirebase,
  setActiveAccountBackupSession,
  signInWithLinkedGmailInCloud,
  signOutFirebase,
  signOutGmailSyncFirebase,
  subscribeAuth,
  syncAppUserStatsToCloud,
  syncMissingSubcollectionsToCloud,
  testFirestoreConnection,
  verifyAppAccountLoginInCloud,
  verifyPasswordResetCodeFirebase,
  type AppUserStatEventKind,
} from './services/firebase';
import {
  trackActivityEvent,
  trackGameEvent,
  trackPageVisit,
} from './services/googleSheets';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  clearLocalCurrentState,
  clearSessionMarker,
  hydrateIndexedDBAccounts,
  loadLocalAccounts,
  loadLocalStateImmediate,
  persistLocalState,
  saveLocalAccounts,
} from './services/localPersistence';
import type {
  AffirmationItem,
  AppState,
  Assessment2Record,
  Assessment3Result,
  ChallengeDayInfo,
  JournalEntry,
  MoodEntry,
  MoodKey,
  ReferralRequest,
  StressTestRecord,
  SyncState,
  UserTestFeedback,
  ViewName,
} from './types/app';
import { soundEngine } from './utils/audio';
import {
  buildLineSummary,
  copyToClipboardSafe,
  createDefaultState,
  DEFAULT_STUDENT_NAME,
  formatThaiDate,
  formatThaiDateTime,
  getCurrentCycleWeek,
  getCycleElapsedDay,
  getLocalDateKey,
  hasCompletedToday21Day,
  hasCompletedTodayPreTest,
  hashPasswordText,
  hasMeaningfulProgress,
  is21DayCycleComplete,
  isDefaultPlaceholderName,
  isGmailAddress,
  isUniversityEmail,
  mergeRicherState,
  normalizeWeeklyQuestWeeks,
} from './utils/helpers';
import { classifyStressTier, STRESS_TIER_META } from './utils/stressSegmentation';
import { AssessmentView } from './views/AssessmentView';
import { GamesView } from './views/GamesView';
import { HealingView } from './views/HealingView';
import { HomeView } from './views/HomeView';
import { MindQuestView } from './views/MindQuestView';
import { MoodView } from './views/MoodView';
import { ProgressView } from './views/ProgressView';
import { AdminSheetsView } from './views/AdminSheetsView';

const GUEST_ENTRY_SESSION_KEY = 'bhj_guest_entry_date_v1';

function isAdminPathRequested(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.toLowerCase();
  if (/^\/(admin|admin-portal|admin-sheets)\/?$/i.test(path)) return true;
  const params = new URLSearchParams(window.location.search);
  if (params.get('page') === 'admin' || params.get('admin') === '1') return true;
  const hash = window.location.hash.toLowerCase();
  if (hash === '#/admin' || hash === '#admin') return true;
  return false;
}

function readGuestEntryDate(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.sessionStorage.getItem(GUEST_ENTRY_SESSION_KEY) || '';
  } catch {
    return '';
  }
}

function applyAuto21DayProgress(
  prev: AppState,
  activityLabel: string,
  options?: { markWeeklyQuest?: boolean }
): {
  nextChallenge21: AppState['challenge21'];
  recordedDayInfo: ChallengeDayInfo | null;
  justUnlockedCert: boolean;
} {
  const todayKey = getLocalDateKey(new Date());
  const cycleStartDateKey = prev.challenge21.cycleStartDateKey || todayKey;
  const maxAllowedDay = getCycleElapsedDay(cycleStartDateKey);
  const currentWeek = getCurrentCycleWeek(cycleStartDateKey);
  const existingWeeks = normalizeWeeklyQuestWeeks(prev.challenge21.weeklyQuestWeeks);
  const nextWeeks = options?.markWeeklyQuest
    ? normalizeWeeklyQuestWeeks([...existingWeeks, currentWeek])
    : existingWeeks;

  const nextDays: Record<number, ChallengeDayInfo> = { ...(prev.challenge21.daysStatus || {}) };
  const alreadyDoneToday = hasCompletedToday21Day(prev.challenge21, todayKey);

  let recordedDayInfo: ChallengeDayInfo | null = null;
  let nextCompletedDates = [...prev.challenge21.completedDates];
  let nextSelectedDay = prev.challenge21.selectedDay || 1;

  if (!alreadyDoneToday) {
    let targetDay = Math.min(maxAllowedDay, Math.max(1, prev.challenge21.selectedDay || 1));
    const curInfo = nextDays[targetDay];
    if (curInfo && curInfo.status === 'completed') {
      const nextOpen = Array.from({ length: maxAllowedDay }, (_, idx) => idx + 1).find(
        (d) => nextDays[d]?.status !== 'completed'
      );
      targetDay = nextOpen || 0;
    }

    if (targetDay >= 1 && targetDay <= maxAllowedDay) {
      recordedDayInfo = {
        day: targetDay,
        status: 'completed',
        dateKey: todayKey,
        activity: activityLabel || 'กิจกรรมดูแลใจ',
      };
      nextDays[targetDay] = recordedDayInfo;
      if (!nextCompletedDates.includes(todayKey)) {
        nextCompletedDates = [...nextCompletedDates, todayKey].sort();
      }
      const nextUnfinished = Array.from({ length: maxAllowedDay }, (_, idx) => idx + 1).find(
        (d) => nextDays[d]?.status !== 'completed'
      );
      nextSelectedDay = nextUnfinished || targetDay;
    }
  }

  const tempChallenge: AppState['challenge21'] = {
    ...prev.challenge21,
    cycleStartDateKey,
    weeklyQuestWeeks: nextWeeks,
    daysStatus: nextDays,
    completedDates: nextCompletedDates,
    selectedDay: nextSelectedDay,
  };
  const cycleComplete = is21DayCycleComplete(tempChallenge);
  const justUnlockedCert = cycleComplete && !prev.challenge21.unlockedCert;

  return {
    nextChallenge21: {
      ...tempChallenge,
      unlockedCert: prev.challenge21.unlockedCert || cycleComplete,
      certCompletedDate:
        prev.challenge21.certCompletedDate ||
        (cycleComplete ? formatThaiDate(new Date()) : ''),
    },
    recordedDayInfo,
    justUnlockedCert,
  };
}

export default function App() {
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => isAdminPathRequested());
  const [appState, setAppState] = useState<AppState>(() => loadLocalStateImmediate());
  const [currentDayKey, setCurrentDayKey] = useState<string>(() => getLocalDateKey());
  const [currentView, setCurrentView] = useState<ViewName>('home');
  const [guestEntryDate, setGuestEntryDate] = useState<string>(() => readGuestEntryDate());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [resetOobCode, setResetOobCode] = useState('');
  const [resetAccountEmail, setResetAccountEmail] = useState('');
  const [resetVerifyError, setResetVerifyError] = useState<string | null>(null);
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [resetFormError, setResetFormError] = useState<string | null>(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncState>('saved');
  const [syncMessage, setSyncMessage] = useState('💾 บันทึกในเครื่องพร้อมใช้งาน');
  const [toastState, setToastState] = useState<{ visible: boolean; emoji: string; text: string }>({
    visible: false,
    emoji: '💙',
    text: '',
  });

  const appStateRef = useRef<AppState>(appState);
  appStateRef.current = appState;
  const isAdminRouteRef = useRef<boolean>(isAdminRoute);
  isAdminRouteRef.current = isAdminRoute;
  const toastTimerRef = useRef<number | null>(null);
  const syncLockRef = useRef<Promise<void>>(Promise.resolve());
  const pendingProfileSeedRef = useRef<{ email: string; state: AppState } | null>(null);

  const showToast = useCallback((emoji: string, text: string) => {
    setToastState({ visible: true, emoji, text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastState((prev) => ({ ...prev, visible: false }));
    }, 3200);
  }, []);

  const commitLocalState = useCallback((updater: (prev: AppState) => AppState): AppState => {
    const next = updater(appStateRef.current);
    appStateRef.current = next;
    setAppState(next);
    persistLocalState(next);
    return next;
  }, []);

  const syncCloudSafe = useCallback(
    async (
      task: (uid: string) => Promise<void>,
      statFallback?: {
        state: AppState;
        eventKind?: AppUserStatEventKind;
        mood?: MoodEntry;
        feedback?: UserTestFeedback;
      }
    ) => {
      const user = auth.currentUser;
      const curState = statFallback?.state ?? appStateRef.current;
      if (user) {
        setSyncStatus('saving');
        setSyncMessage('☁️ กำลังบันทึกคลาวด์...');
        try {
          await task(user.uid);
          if (curState.student.loggedIn) {
            void pushAppAccountBackupToCloud(curState);
            if (curState.student.linkedGmail) {
              void pushAppStateToSyncedGmailCloud(curState);
            }
          }
          setSyncStatus('saved');
          setSyncMessage('☁️ ซิงค์คลาวด์สำเร็จ');
        } catch (err) {
          console.error('Cloud sync failed:', err);
          setSyncStatus('offline');
          setSyncMessage('💾 บันทึกในเครื่องแล้ว (รอซิงค์)');
        }
        return;
      }

      if (curState.student.loggedIn && isUniversityEmail(curState.student.username)) {
        setSyncStatus('saving');
        setSyncMessage('☁️ กำลังบันทึกข้อมูลและสถิติลงฐานข้อมูล...');
        try {
          await Promise.all([
            syncAppUserStatsToCloud(curState, statFallback?.eventKind ?? 'profile', {
              mood: statFallback?.mood,
              feedback: statFallback?.feedback,
            }),
            pushAppAccountBackupToCloud(curState),
          ]);
          if (curState.student.linkedGmail) {
            void pushAppStateToSyncedGmailCloud(curState);
          }
          setSyncStatus('saved');
          setSyncMessage('☁️ บันทึกข้อมูลข้ามเครื่องลงฐานข้อมูลแล้ว');
        } catch (err) {
          console.error('App user stats sync failed:', err);
          setSyncStatus('offline');
          setSyncMessage('💾 บันทึกในเครื่องแล้ว (รอซิงค์)');
        }
      }
    },
    []
  );

  const syncWithFirebaseUser = useCallback((fbUser: FirebaseUser): Promise<void> => {
    const run = async () => {
      if (!isAppEmailUser(fbUser)) {
        return;
      }
      const provider = 'email' as const;
      const cur = appStateRef.current;

      const emailKey = (fbUser.email || cur.student.username || '').trim().toLowerCase();
      const seedMatch =
        pendingProfileSeedRef.current &&
        pendingProfileSeedRef.current.email === emailKey
          ? pendingProfileSeedRef.current.state
          : null;
      if (seedMatch) {
        pendingProfileSeedRef.current = null;
      }

      const localAcc = emailKey ? loadLocalAccounts()[emailKey] : undefined;
      const isDifferentLoggedInUser =
        cur.student.loggedIn && Boolean(cur.student.uid) && cur.student.uid !== fbUser.uid;

      let baseSource: AppState;
      if (seedMatch) {
        baseSource = seedMatch;
      } else if (isDifferentLoggedInUser) {
        baseSource = localAcc?.appState ?? createDefaultState();
      } else if (localAcc?.appState && (!cur.student.loggedIn || cur.student.username.toLowerCase() === emailKey)) {
        baseSource = mergeRicherState(cur, localAcc.appState);
      } else {
        baseSource = cur;
      }

      const existingChosenName = !isDefaultPlaceholderName(baseSource.student.name)
        ? baseSource.student.name.trim()
        : (fbUser.displayName || '').trim();
      const handleName =
        existingChosenName ||
        (emailKey ? emailKey.split('@')[0] : DEFAULT_STUDENT_NAME);

      const baseWithUser: AppState = {
        ...baseSource,
        student: {
          ...baseSource.student,
          loggedIn: true,
          uid: fbUser.uid,
          username: fbUser.email || baseSource.student.username,
          name: handleName,
          studentId: '',
          year: '',
          ward: '',
          authProvider: provider,
          emailVerified: Boolean(fbUser.emailVerified),
        },
      };

      setSyncStatus('saving');
      setSyncMessage('☁️ กำลังซิงค์ข้อมูลและหัวใจ...');

      try {
        const [cloudState, acctLookup, cloudBackup] = await Promise.all([
          loadUserCloudState(fbUser.uid),
          emailKey
            ? checkRegisteredAppAccountInCloud(emailKey)
            : Promise.resolve({ status: 'not_found' as const }),
          emailKey ? loadActiveAccountBackupFromCloud(emailKey) : Promise.resolve(null),
        ]);

        let merged = cloudState
          ? mergeRicherState(cloudState, baseWithUser)
          : baseWithUser;
        if (cloudBackup) {
          merged = mergeRicherState(cloudBackup, merged);
        }

        const seedUsername =
          seedMatch && !isDefaultPlaceholderName(seedMatch.student.name)
            ? seedMatch.student.name.trim()
            : '';
        const cloudAccountUsername =
          acctLookup.status === 'found' &&
          acctLookup.record.displayName.trim().length >= 3 &&
          !isDefaultPlaceholderName(acctLookup.record.displayName)
            ? acctLookup.record.displayName.trim()
            : '';
        const resolvedBoundName =
          seedUsername ||
          cloudAccountUsername ||
          (!isDefaultPlaceholderName(merged.student.name) ? merged.student.name.trim() : '') ||
          handleName;

        merged.student.loggedIn = true;
        merged.student.uid = fbUser.uid;
        merged.student.username = fbUser.email || merged.student.username;
        merged.student.name = resolvedBoundName;
        merged.student.authProvider = provider;
        merged.student.emailVerified = Boolean(fbUser.emailVerified);

        if (emailKey) {
          const allLocal = loadLocalAccounts();
          allLocal[emailKey] = {
            username: merged.student.username || emailKey,
            uid: fbUser.uid,
            passwordHash: allLocal[emailKey]?.passwordHash || '',
            createdAt: allLocal[emailKey]?.createdAt || Date.now(),
            updatedAt: Date.now(),
            appState: merged,
          };
          saveLocalAccounts(allLocal);
        }

        appStateRef.current = merged;
        setAppState(merged);
        persistLocalState(merged);
        if (hasCompletedTodayPreTest(merged)) {
          setCurrentView('home');
        }

        await ensureCloudUserProfile(fbUser.uid, merged);
        await syncMissingSubcollectionsToCloud(fbUser.uid, cloudState, merged);
        void pushAppAccountBackupToCloud(merged);

        setSyncStatus('saved');
        setSyncMessage('☁️ ซิงค์คลาวด์สำเร็จ (ใช้ได้ทุกเครื่อง)');
      } catch (err) {
        console.error('Cloud profile sync error:', err);
        appStateRef.current = baseWithUser;
        setAppState(baseWithUser);
        persistLocalState(baseWithUser);
        if (hasCompletedTodayPreTest(baseWithUser)) {
          setCurrentView('home');
        }
        setSyncStatus('offline');
        setSyncMessage('💾 บันทึกในเครื่องแล้ว (รอซิงค์)');
      }
    };

    const nextTask = syncLockRef.current.then(run, run);
    syncLockRef.current = nextTask;
    return nextTask;
  }, []);

  useEffect(() => {
    let active = true;

    void testFirestoreConnection().then((ok) => {
      if (!active) return;
      if (!ok) {
        setSyncStatus('offline');
        setSyncMessage('💾 โหมดออฟไลน์ (บันทึกในเครื่อง)');
      }
    });

    const verifyCachedSessionRegistered = async (candidate: AppState) => {
      if (!active || auth.currentUser || isAdminRouteRef.current) return;
      if (!candidate.student.loggedIn || !isUniversityEmail(candidate.student.username)) return;
      const lookup = await checkRegisteredAppAccountInCloud(candidate.student.username);
      if (!active || auth.currentUser) return;
      if (lookup.status === 'not_found') {
        clearSessionMarker();
        clearActiveAccountBackupSession();
        const resetStudentState: AppState = {
          ...candidate,
          student: {
            loggedIn: false,
            username: '',
            name: DEFAULT_STUDENT_NAME,
            studentId: '',
            year: '',
            ward: '',
            uid: '',
            authProvider: 'local',
            emailVerified: false,
          },
        };
        appStateRef.current = resetStudentState;
        setAppState(resetStudentState);
        persistLocalState(resetStudentState);
        return;
      }

      const cloudBackup = await loadActiveAccountBackupFromCloud(candidate.student.username);
      if (!active || auth.currentUser) return;
      if (cloudBackup) {
        const syncedState = mergeRicherState(cloudBackup, appStateRef.current);
        syncedState.student.loggedIn = true;
        syncedState.student.username = candidate.student.username;
        if (lookup.status === 'found' && lookup.record.displayName.trim().length >= 3) {
          syncedState.student.name = lookup.record.displayName.trim();
        }
        appStateRef.current = syncedState;
        setAppState(syncedState);
        persistLocalState(syncedState);
        setSyncStatus('saved');
        setSyncMessage('☁️ ซิงค์ข้อมูลข้ามเครื่องอัปเดตล่าสุดแล้ว');
      } else {
        void pushAppAccountBackupToCloud(candidate);
      }
    };

    if (appStateRef.current.student.loggedIn && !auth.currentUser) {
      void verifyCachedSessionRegistered(appStateRef.current);
    }

    void hydrateIndexedDBAccounts().then(async ({ accounts, session, mainState }) => {
      if (!active) return;
      if (auth.currentUser) return;
      const cur = appStateRef.current;
      if (!cur.student.loggedIn && session?.loggedIn && session.username) {
        const acc = accounts[session.username.toLowerCase()];
        if (acc?.appState) {
          let restored = mergeRicherState(acc.appState, mainState);
          if (isUniversityEmail(restored.student.username)) {
            const lookup = await checkRegisteredAppAccountInCloud(restored.student.username);
            if (!active) return;
            if (lookup.status === 'not_found') {
              clearSessionMarker();
              clearActiveAccountBackupSession();
              return;
            }
            const cloudBackup = await loadActiveAccountBackupFromCloud(restored.student.username);
            if (!active) return;
            if (cloudBackup) {
              restored = mergeRicherState(cloudBackup, restored);
            }
            if (lookup.status === 'found' && lookup.record.displayName.trim().length >= 3) {
              restored.student.name = lookup.record.displayName.trim();
            }
          }
          restored.student.loggedIn = true;
          appStateRef.current = restored;
          setAppState(restored);
          persistLocalState(restored);
          if (isUniversityEmail(restored.student.username)) {
            setSyncStatus('saved');
            setSyncMessage('☁️ บันทึกข้อมูลข้ามเครื่องลงฐานข้อมูลแล้ว');
          }
          return;
        }
      }
      if (mainState && !hasMeaningfulProgress(cur) && hasMeaningfulProgress(mainState)) {
        const merged = mergeRicherState(mainState, cur);
        appStateRef.current = merged;
        setAppState(merged);
        persistLocalState(merged);
      }
    });

    const unsub = subscribeAuth((fbUser) => {
      if (!active || !fbUser || isAdminRouteRef.current) return;
      void syncWithFirebaseUser(fbUser);
    });

    const handleRouteChange = () => {
      setIsAdminRoute(isAdminPathRequested());
    };
    const handleOnline = () => {
      if (auth.currentUser && isAppEmailUser(auth.currentUser) && !isAdminRouteRef.current) {
        void syncWithFirebaseUser(auth.currentUser);
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('popstate', handleRouteChange);
    window.addEventListener('hashchange', handleRouteChange);

    if (!isAdminRouteRef.current) {
      trackPageVisit('landing');
    }

    return () => {
      active = false;
      unsub();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('popstate', handleRouteChange);
      window.removeEventListener('hashchange', handleRouteChange);
    };
  }, [syncWithFirebaseUser]);

  const navigate = useCallback(
    (view: ViewName) => {
      const cur = appStateRef.current;
      const todayKey = getLocalDateKey();
      const guestOk = readGuestEntryDate() === todayKey;
      if (!cur.student.loggedIn && !guestOk) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        showToast('🔐', 'กรุณาเข้าสู่ระบบ หรือเลือกเข้าใช้งานโดยไม่ล็อกอินก่อนค่ะ');
        return;
      }
      if (!hasCompletedTodayPreTest(cur)) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        showToast('🩺', 'กรุณาทำแบบประเมิน Pre-test ประจำวันให้เสร็จก่อนเข้าสู่หน้าแรกค่ะ');
        return;
      }
      setCurrentView(view);
      trackPageVisit(view);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [showToast]
  );

  const handleContinueAsGuest = useCallback(() => {
    const todayKey = getLocalDateKey();
    try {
      window.sessionStorage.setItem(GUEST_ENTRY_SESSION_KEY, todayKey);
    } catch {
      // Ignore storage errors
    }
    setCurrentDayKey(todayKey);
    setGuestEntryDate(todayKey);
    commitLocalState((prev) => ({
      ...prev,
      pdpaConsent: prev.pdpaConsent.accepted
        ? prev.pdpaConsent
        : { accepted: true, acceptedAt: Date.now(), version: '1.0' },
    }));
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (!hasCompletedTodayPreTest(appStateRef.current)) {
      showToast('🩺', 'เข้าสู่ขั้นตอนที่ 2: กรุณาทำแบบประเมิน Pre-test ประจำวันก่อนเข้าเว็บค่ะ');
    }
  }, [commitLocalState, showToast]);

  const handleToggleSound = useCallback(() => {
    const next = commitLocalState((prev) => ({
      ...prev,
      soundEnabled: !prev.soundEnabled,
    }));
    showToast(
      next.soundEnabled ? '🔊' : '🔇',
      next.soundEnabled ? 'เปิดเสียงเอฟเฟกต์แล้ว' : 'ปิดเสียงเอฟเฟกต์แล้ว'
    );
    void syncCloudSafe((uid) => ensureCloudUserProfile(uid, next));
  }, [commitLocalState, showToast, syncCloudSafe]);

  const handleAddPoints = useCallback(
    (amount: number, reason: string) => {
      const next = commitLocalState((prev) => ({
        ...prev,
        points: prev.points + amount,
      }));
      if (reason) showToast('💖', `+${amount} คะแนนพลังใจ: ${reason}`);
      void syncCloudSafe((uid) => ensureCloudUserProfile(uid, next));
    },
    [commitLocalState, showToast, syncCloudSafe]
  );

  const handleSaveMood = useCallback(
    (entry: MoodEntry) => {
      let dayInfoToSync: ChallengeDayInfo | null = null;

      const next = commitLocalState((prev) => {
        const auto = applyAuto21DayProgress(prev, 'เช็กอินอารมณ์ประจำวัน');
        dayInfoToSync = auto.recordedDayInfo;
        return {
          ...prev,
          points: prev.points + 15,
          moodHistory: [entry, ...prev.moodHistory],
          challenge21: auto.nextChallenge21,
        };
      });

      soundEngine.playChime(next.soundEnabled);
      showToast('💖', `+15 คะแนนพลังใจ: บันทึกอารมณ์ "${entry.label}"`);
      trackActivityEvent('mood', `${entry.label} (${entry.score}/5)`);

      void syncCloudSafe(
        async (uid) => {
          await ensureCloudUserProfile(uid, next);
          await addMoodToCloud(uid, entry);
          if (dayInfoToSync) await saveChallengeDayToCloud(uid, dayInfoToSync);
        },
        { state: next, eventKind: 'mood', mood: entry }
      );
    },
    [commitLocalState, showToast, syncCloudSafe]
  );

  const handleSaveResearchAssessment = useCallback(
    (total: number, answers: number[], dateStr: string) => {
      const next = commitLocalState((prev) => ({
        ...prev,
        points: prev.points + 10,
        lastResearchAssessment: { total, answers, date: dateStr },
      }));
      soundEngine.playChime(next.soundEnabled);
      showToast('🧪', 'บันทึกผลประเมินตามเกณฑ์งานวิจัยแล้ว (+10 คะแนน)');
      void syncCloudSafe(
        async (uid) => {
          await ensureCloudUserProfile(uid, next);
          await saveAssessmentToCloud(uid, 'research', {
            kind: 'research_5',
            answers,
            total,
            average: Number((total / answers.length).toFixed(2)),
            timestamp: Date.now(),
          });
        },
        { state: next, eventKind: 'assessment' }
      );
    },
    [commitLocalState, showToast, syncCloudSafe]
  );

  const handleCompleteMqGame = useCallback(
    (
      gameNum: number,
      bonusPoints: number,
      reason: string,
      extra?: { proudText?: string; selfCare?: string }
    ) => {
      let dayInfoToSync: ChallengeDayInfo | null = null;
      let firstTime = false;

      const next = commitLocalState((prev) => {
        const alreadyDone = prev.mindQuest.completedGames.includes(gameNum);
        firstTime = !alreadyDone;
        const completedGames = alreadyDone
          ? prev.mindQuest.completedGames
          : [...prev.mindQuest.completedGames, gameNum].sort((a, b) => a - b);

        const auto = applyAuto21DayProgress(prev, reason || `Mind Quest เกมที่ ${gameNum}`, {
          markWeeklyQuest: true,
        });
        dayInfoToSync = auto.recordedDayInfo;

        return {
          ...prev,
          points: prev.points + (firstTime ? bonusPoints : 0),
          challenge21: auto.nextChallenge21,
          mindQuest: {
            ...prev.mindQuest,
            completedGames,
            activeGame: gameNum,
            score: prev.mindQuest.score + (firstTime ? bonusPoints : 5),
            lastProudText: extra?.proudText ?? prev.mindQuest.lastProudText,
            lastSelfCare: extra?.selfCare ?? prev.mindQuest.lastSelfCare,
          },
        };
      });

      soundEngine.playChime(next.soundEnabled);
      if (firstTime) {
        showToast('💖', `+${bonusPoints} คะแนนพลังใจ: ${reason}`);
      } else {
        showToast('🏅', `ทบทวน${reason}สำเร็จแล้ว!`);
      }
      trackGameEvent(`mq_${gameNum}`, reason || `Mind Quest เกมที่ ${gameNum}`, 'Mind Quest');

      void syncCloudSafe(async (uid) => {
        await ensureCloudUserProfile(uid, next);
        if (dayInfoToSync) await saveChallengeDayToCloud(uid, dayInfoToSync);
      });
    },
    [commitLocalState, showToast, syncCloudSafe]
  );

  const handleIncrementPuthoCycle = useCallback(
    (manual: boolean) => {
      let reachedFive = false;
      const next = commitLocalState((prev) => {
        const nextCycles = prev.mindQuest.puthoCycles + 1;
        reachedFive = nextCycles >= 5 && !prev.mindQuest.completedGames.includes(2);
        return {
          ...prev,
          points: prev.points + (manual ? 5 : 0),
          mindQuest: {
            ...prev.mindQuest,
            puthoCycles: nextCycles,
          },
        };
      });
      if (manual) {
        showToast('🪷', 'บันทึกการหายใจ พุท-โธ +1 รอบ (+5 คะแนน)');
      }
      if (reachedFive) {
        handleCompleteMqGame(2, 20, 'ฝึกหายใจพุท-โธครบ 5 รอบ');
      } else {
        void syncCloudSafe((uid) => ensureCloudUserProfile(uid, next));
      }
    },
    [commitLocalState, handleCompleteMqGame, showToast, syncCloudSafe]
  );

  const handleResetPuthoCount = useCallback(() => {
    const next = commitLocalState((prev) => ({
      ...prev,
      mindQuest: { ...prev.mindQuest, puthoCycles: 0 },
    }));
    showToast('🔄', 'รีเซ็ตจำนวนรอบ พุท-โธ แล้ว');
    void syncCloudSafe((uid) => ensureCloudUserProfile(uid, next));
  }, [commitLocalState, showToast, syncCloudSafe]);

  const handleResetMindQuest = useCallback(() => {
    const next = commitLocalState((prev) => ({
      ...prev,
      mindQuest: {
        ...prev.mindQuest,
        completedGames: [],
        activeGame: 1,
        score: 0,
        puthoCycles: 0,
      },
    }));
    showToast('🔄', 'รีเซ็ตภารกิจ Mind Quest ทั้ง 3 ด่านแล้ว');
    void syncCloudSafe((uid) => ensureCloudUserProfile(uid, next));
  }, [commitLocalState, showToast, syncCloudSafe]);

  const handleSelect21Day = useCallback(
    (day: number) => {
      const clamped = Math.max(1, Math.min(21, day));
      const next = commitLocalState((prev) => ({
        ...prev,
        challenge21: { ...prev.challenge21, selectedDay: clamped },
      }));
      void syncCloudSafe((uid) => ensureCloudUserProfile(uid, next));
    },
    [commitLocalState, syncCloudSafe]
  );

  const handleComplete21Day = useCallback(
    (day: number) => {
      const targetDay = Math.max(1, Math.min(21, day));
      const todayKey = getLocalDateKey(new Date());
      const curCh = appStateRef.current.challenge21;
      const cycleStartDateKey = curCh.cycleStartDateKey || todayKey;
      const maxAllowedDay = getCycleElapsedDay(cycleStartDateKey);

      if (targetDay > maxAllowedDay) {
        showToast(
          '⏳',
          `ยังไม่ถึงวันตามปฏิทินจริงค่ะ (วันนี้ปลดล็อกถึงวันที่ ${maxAllowedDay}/21 แล้ว — เล่น Mind Quest ได้ทุกวันค่ะ)`
        );
        return;
      }

      const wasDone = curCh.daysStatus[targetDay]?.status === 'completed';
      if (!wasDone && hasCompletedToday21Day(curCh, todayKey)) {
        showToast(
          '📅',
          'วันนี้บันทึกชาเลนจ์ครบ 1 วันแล้วค่ะ พรุ่งนี้ค่อยมาบันทึกวันถัดไปนะ (แต่เล่น Mind Quest ได้ทุกวันค่ะ)'
        );
        return;
      }

      let newlyCompleted = false;
      const dayInfo: ChallengeDayInfo = {
        day: targetDay,
        status: 'completed',
        dateKey: todayKey,
        activity: `บันทึกสำเร็จวันที่ ${targetDay}`,
      };

      const next = commitLocalState((prev) => {
        const prevDone = prev.challenge21.daysStatus[targetDay]?.status === 'completed';
        newlyCompleted = !prevDone;
        const nextDays = {
          ...prev.challenge21.daysStatus,
          [targetDay]: dayInfo,
        };
        const completedDates = prev.challenge21.completedDates.includes(todayKey)
          ? [...prev.challenge21.completedDates]
          : [...prev.challenge21.completedDates, todayKey].sort();

        const nextUnfinished = Array.from({ length: maxAllowedDay }, (_, idx) => idx + 1).find(
          (d) => nextDays[d]?.status !== 'completed'
        );

        const tempChallenge: AppState['challenge21'] = {
          ...prev.challenge21,
          cycleStartDateKey,
          daysStatus: nextDays,
          completedDates,
          selectedDay: nextUnfinished || targetDay,
        };
        const cycleComplete = is21DayCycleComplete(tempChallenge);

        return {
          ...prev,
          points: prev.points + (newlyCompleted ? 20 : 0),
          challenge21: {
            ...tempChallenge,
            unlockedCert: prev.challenge21.unlockedCert || cycleComplete,
            certCompletedDate:
              prev.challenge21.certCompletedDate ||
              (cycleComplete ? formatThaiDate(new Date()) : ''),
          },
        };
      });

      soundEngine.playChime(next.soundEnabled);
      showToast(
        '📅',
        newlyCompleted
          ? `บันทึกสำเร็จวันที่ ${targetDay} แล้ว (+20 คะแนน)`
          : `วันที่ ${targetDay} บันทึกสำเร็จเรียบร้อยแล้ว`
      );

      void syncCloudSafe(async (uid) => {
        await ensureCloudUserProfile(uid, next);
        await saveChallengeDayToCloud(uid, dayInfo);
      });
    },
    [commitLocalState, showToast, syncCloudSafe]
  );

  const handleSkip21Day = useCallback(
    (day: number) => {
      const targetDay = Math.max(1, Math.min(21, day));
      const todayKey = getLocalDateKey(new Date());
      const cycleStartDateKey = appStateRef.current.challenge21.cycleStartDateKey || todayKey;
      const maxAllowedDay = getCycleElapsedDay(cycleStartDateKey);

      if (targetDay > maxAllowedDay) {
        showToast(
          '⏳',
          `กดข้ามได้เฉพาะวันที่ปลดล็อกตามปฏิทินจริง (วันที่ 1–${maxAllowedDay}) เท่านั้นค่ะ`
        );
        return;
      }

      const dayInfo: ChallengeDayInfo = {
        day: targetDay,
        status: 'skipped',
        dateKey: todayKey,
        activity: 'ข้าม',
      };

      const next = commitLocalState((prev) => {
        const nextDays = {
          ...prev.challenge21.daysStatus,
          [targetDay]: dayInfo,
        };
        const nextOpen = Array.from({ length: maxAllowedDay }, (_, idx) => idx + 1).find(
          (d) => d > targetDay && !nextDays[d]?.status
        );
        return {
          ...prev,
          challenge21: {
            ...prev.challenge21,
            cycleStartDateKey,
            daysStatus: nextDays,
            selectedDay: nextOpen || targetDay,
          },
        };
      });

      showToast('⏭️', `ข้ามวันที่ ${targetDay} แล้ว (แสดงสถานะข้าม — กลับมาบันทึกย้อนหลังได้)`);
      void syncCloudSafe(async (uid) => {
        await ensureCloudUserProfile(uid, next);
        await saveChallengeDayToCloud(uid, dayInfo);
      });
    },
    [commitLocalState, showToast, syncCloudSafe]
  );

  const handleResetMonthly21Day = useCallback(async () => {
    const todayKey = getLocalDateKey(new Date());
    const next = commitLocalState((prev) => ({
      ...prev,
      challenge21: {
        completedDates: [],
        daysStatus: {},
        selectedDay: 1,
        unlockedCert: false,
        certCompletedDate: '',
        cycleStartDateKey: todayKey,
        weeklyQuestWeeks: [],
      },
    }));
    const emailKey = next.student.username.trim().toLowerCase();
    if (emailKey) {
      const accounts = loadLocalAccounts();
      if (accounts[emailKey]) {
        accounts[emailKey] = {
          ...accounts[emailKey],
          updatedAt: Date.now(),
          appState: next,
        };
        saveLocalAccounts(accounts);
      }
    }
    showToast('🗓️', 'รีเซ็ตชาเลนจ์ 21 วันและ Mind Quest รายสัปดาห์สำหรับเดือนใหม่แล้ว (0/3 • 0/21)');
    await syncCloudSafe(async (uid) => {
      await clearChallengeDaysInCloud(uid);
      await ensureCloudUserProfile(uid, next);
    });
  }, [commitLocalState, showToast, syncCloudSafe]);

  const handleGameReward = useCallback(
    (points: number, reason: string, activityLabel: string) => {
      let dayInfoToSync: ChallengeDayInfo | null = null;

      if (points > 0) {
        const next = commitLocalState((prev) => {
          const auto = applyAuto21DayProgress(prev, activityLabel);
          dayInfoToSync = auto.recordedDayInfo;
          return {
            ...prev,
            points: prev.points + points,
            healingActivities: prev.healingActivities + 1,
            challenge21: auto.nextChallenge21,
          };
        });

        soundEngine.playChime(next.soundEnabled);
        if (reason) {
          showToast('💖', `+${points} คะแนนพลังใจ: ${reason}`);
        }
        trackGameEvent('relax_game', activityLabel || reason || 'เกมคลายเครียด', 'Stress Relief Games');

        void syncCloudSafe(async (uid) => {
          await ensureCloudUserProfile(uid, next);
          if (dayInfoToSync) await saveChallengeDayToCloud(uid, dayInfoToSync);
        });
      }
    },
    [commitLocalState, showToast, syncCloudSafe]
  );

  const handleRecordHealingActivity = useCallback(
    (points: number, reason: string, activityLabel: string) => {
      let dayInfoToSync: ChallengeDayInfo | null = null;

      const next = commitLocalState((prev) => {
        const auto = applyAuto21DayProgress(prev, activityLabel);
        dayInfoToSync = auto.recordedDayInfo;
        return {
          ...prev,
          points: prev.points + points,
          healingActivities: prev.healingActivities + 1,
          challenge21: auto.nextChallenge21,
        };
      });

      if (points > 0 && reason) {
        showToast('💖', `+${points} คะแนนพลังใจ: ${reason}`);
      }
      trackActivityEvent('healing', activityLabel || 'กิจกรรมฮีลใจ');

      void syncCloudSafe(async (uid) => {
        await ensureCloudUserProfile(uid, next);
        if (dayInfoToSync) await saveChallengeDayToCloud(uid, dayInfoToSync);
      });
    },
    [commitLocalState, showToast, syncCloudSafe]
  );

  const handleSaveFavoriteAffirmation = useCallback(
    (item: AffirmationItem) => {
      const next = commitLocalState((prev) => ({
        ...prev,
        favoriteAffirmations: [item, ...prev.favoriteAffirmations],
      }));
      void syncCloudSafe(async (uid) => {
        await ensureCloudUserProfile(uid, next);
        await addAffirmationToCloud(uid, item);
      });
    },
    [commitLocalState, syncCloudSafe]
  );

  const handleSaveJournalEntry = useCallback(
    (entry: JournalEntry) => {
      let dayInfoToSync: ChallengeDayInfo | null = null;
      const next = commitLocalState((prev) => {
        const auto = applyAuto21DayProgress(prev, 'บันทึกไดอารี่ใจ');
        dayInfoToSync = auto.recordedDayInfo;
        return {
          ...prev,
          points: prev.points + 10,
          healingActivities: prev.healingActivities + 1,
          journalEntries: [entry, ...prev.journalEntries],
          challenge21: auto.nextChallenge21,
        };
      });

      soundEngine.playChime(next.soundEnabled);
      showToast('📔', 'บันทึกไดอารี่ใจของคุณแล้ว (+10 คะแนน)');
      trackActivityEvent('healing', 'บันทึกไดอารี่ใจ');

      void syncCloudSafe(async (uid) => {
        await ensureCloudUserProfile(uid, next);
        await addJournalToCloud(uid, entry);
        if (dayInfoToSync) await saveChallengeDayToCloud(uid, dayInfoToSync);
      });
    },
    [commitLocalState, showToast, syncCloudSafe]
  );

  const handleDeleteJournalEntry = useCallback(
    (id: string) => {
      const next = commitLocalState((prev) => ({
        ...prev,
        journalEntries: prev.journalEntries.filter((j) => j.id !== id),
      }));
      showToast('🗑️', 'ลบข้อความในไดอารี่แล้ว');
      void syncCloudSafe(async (uid) => {
        await ensureCloudUserProfile(uid, next);
        await deleteJournalFromCloud(uid, id);
      });
    },
    [commitLocalState, showToast, syncCloudSafe]
  );

  const handleSavePrePostStress = useCallback(
    (phase: 'pre' | 'post', score: number, safety: number, answers: number[], needs: string[]) => {
      let dayInfoToSync: ChallengeDayInfo | null = null;
      const wasTodayPreDone = hasCompletedTodayPreTest(appStateRef.current);
      const now = Date.now();
      const todayKey = getLocalDateKey(new Date(now));
      const tier = classifyStressTier(score, safety);
      const cleanNeeds = Array.from(
        new Set(needs.map((n) => String(n).slice(0, 40)))
      ).slice(0, 6);

      const record: StressTestRecord = {
        phase,
        score,
        safety,
        answers: answers.slice(0, 10),
        tier,
        needs: cleanNeeds,
        timestamp: now,
        dateText: formatThaiDateTime(now),
      };

      const next = commitLocalState((prev) => {
        const auto = applyAuto21DayProgress(
          prev,
          phase === 'pre'
            ? 'คัดกรองความเครียดก่อนทำกิจกรรม (Pre-test)'
            : 'ประเมินความเครียดหลังทำกิจกรรม (Post-test)'
        );
        dayInfoToSync = auto.recordedDayInfo;
        const resetOldPost =
          phase === 'pre' &&
          prev.stressPost &&
          getLocalDateKey(new Date(prev.stressPost.timestamp)) !== todayKey;
        return {
          ...prev,
          points: prev.points + 15,
          userNeeds: cleanNeeds.length ? cleanNeeds : prev.userNeeds,
          dailyPreTestDateKey: phase === 'pre' ? todayKey : prev.dailyPreTestDateKey,
          stressPre: phase === 'pre' ? record : prev.stressPre,
          stressPost: phase === 'post' ? record : resetOldPost ? null : prev.stressPost,
          stressHistory: [record, ...prev.stressHistory].slice(0, 40),
          lastAssessment: { score, safety, timestamp: now },
          challenge21: auto.nextChallenge21,
        };
      });

      if (phase === 'pre' && !wasTodayPreDone) {
        setCurrentView('home');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }

      soundEngine.playChime(next.soundEnabled);
      const tierMeta = STRESS_TIER_META[tier];
      showToast(
        tier === 'high' ? '🆘' : '📊',
        `บันทึก ${phase === 'pre' ? 'Pre-test' : 'Post-test'} แล้ว (${tierMeta.thaiLabel}) +15 คะแนน`
      );
      trackActivityEvent(
        'assessment',
        `${phase === 'pre' ? 'Pre-test' : 'Post-test'} T-PSS-10 (${score}/40)`
      );

      void syncCloudSafe(
        async (uid) => {
          await ensureCloudUserProfile(uid, next);
          await saveAssessmentToCloud(uid, phase === 'pre' ? 'stress_pre' : 'stress_post', {
            kind: phase === 'pre' ? 'stress_pre' : 'stress_post',
            answers: record.answers,
            total: score,
            average: Number((score / 10).toFixed(2)),
            extraScore: safety,
            tierLabel: tierMeta.thaiLabel.slice(0, 120),
            needs: cleanNeeds,
            timestamp: now,
          });
          await addStressLogToCloud(uid, record);
          if (dayInfoToSync) await saveChallengeDayToCloud(uid, dayInfoToSync);
        },
        { state: next, eventKind: phase === 'pre' ? 'stress_pre' : 'stress_post' }
      );
    },
    [commitLocalState, showToast, syncCloudSafe]
  );

  const handleSubmitTestFeedback = useCallback(
    (fb: UserTestFeedback) => {
      const next = commitLocalState((prev) => ({
        ...prev,
        testFeedbacks: [fb, ...prev.testFeedbacks].slice(0, 30),
      }));
      soundEngine.playChime(next.soundEnabled);
      showToast('🧪', 'บันทึกผลการทดลองใช้งานจริง (UAT) เรียบร้อยแล้ว');
      void syncCloudSafe(
        async (uid) => {
          await ensureCloudUserProfile(uid, next);
          await addTestFeedbackToCloud(uid, fb);
        },
        { state: next, eventKind: 'feedback', feedback: fb }
      );
    },
    [commitLocalState, showToast, syncCloudSafe]
  );

  const handleDeleteEntireAccount = useCallback(async () => {
    const currentEmail = appStateRef.current.student.username.trim().toLowerCase();
    try {
      if (auth.currentUser) {
        await deleteCloudAccountCompletely(auth.currentUser.uid);
      }
    } catch (err) {
      console.error('PDPA deletion error:', err);
    }

    if (currentEmail) {
      const accounts = loadLocalAccounts();
      if (accounts[currentEmail]) {
        delete accounts[currentEmail];
        saveLocalAccounts(accounts);
      }
    }
    clearSessionMarker();
    clearLocalCurrentState();
    try {
      window.sessionStorage.removeItem(GUEST_ENTRY_SESSION_KEY);
    } catch {
      // Ignore
    }
    setGuestEntryDate('');
    const fresh = createDefaultState();
    appStateRef.current = fresh;
    setAppState(fresh);
    setCurrentView('home');
    setSyncStatus('saved');
    setSyncMessage('💾 ลบข้อมูลทั้งหมดเรียบร้อย');
    showToast('🗑️', 'ลบบัญชีและข้อมูลส่วนบุคคลทั้งหมดถาวรแล้ว (PDPA Erasure)');
  }, [showToast]);

  const handleSaveReferral = useCallback(
    (req: ReferralRequest) => {
      const next = commitLocalState((prev) => ({
        ...prev,
        referralRequests: [req, ...prev.referralRequests],
      }));
      void syncCloudSafe(async (uid) => {
        await ensureCloudUserProfile(uid, next);
        await addReferralToCloud(uid, req);
      });
    },
    [commitLocalState, syncCloudSafe]
  );

  const handleSaveAssessment2 = useCallback(
    (record: Assessment2Record) => {
      let dayInfoToSync: ChallengeDayInfo | null = null;
      const next = commitLocalState((prev) => {
        const auto =
          record.phase === 'post'
            ? applyAuto21DayProgress(prev, 'ทำแบบประเมินที่ 2 หลังใช้นวัตกรรม')
            : null;
        dayInfoToSync = auto?.recordedDayInfo ?? null;
        return {
          ...prev,
          points: prev.points + 15,
          assessment2: {
            ...prev.assessment2,
            [record.phase]: record,
          },
          challenge21: auto ? auto.nextChallenge21 : prev.challenge21,
        };
      });

      soundEngine.playChime(next.soundEnabled);
      showToast(
        '💖',
        `+15 คะแนนพลังใจ: บันทึกแบบประเมินที่ 2 ${
          record.phase === 'pre' ? 'ก่อนใช้นวัตกรรม (Pre-test)' : 'หลังใช้นวัตกรรม (Post-test)'
        }`
      );

      void syncCloudSafe(
        async (uid) => {
          await ensureCloudUserProfile(uid, next);
          await saveAssessmentToCloud(uid, record.phase === 'pre' ? 'a2_pre' : 'a2_post', {
            kind: record.phase === 'pre' ? 'a2_pre' : 'a2_post',
            answers: record.answers,
            total: record.total,
            average: record.mean,
            timestamp: record.timestamp,
          });
          if (dayInfoToSync) await saveChallengeDayToCloud(uid, dayInfoToSync);
        },
        { state: next, eventKind: 'assessment' }
      );
    },
    [commitLocalState, showToast, syncCloudSafe]
  );

  const handleSaveAssessment3 = useCallback(
    (result: Assessment3Result) => {
      let dayInfoToSync: ChallengeDayInfo | null = null;
      const next = commitLocalState((prev) => {
        const auto = applyAuto21DayProgress(prev, 'ทำแบบประเมินที่ 3 หลังใช้นวัตกรรม');
        dayInfoToSync = auto.recordedDayInfo;
        return {
          ...prev,
          points: prev.points + 20,
          assessment3: result,
          challenge21: auto.nextChallenge21,
        };
      });

      soundEngine.playChime(next.soundEnabled);
      showToast('🌟', 'บันทึกแบบประเมินที่ 3 หลังใช้นวัตกรรมแล้ว (+20 คะแนน)');

      void syncCloudSafe(
        async (uid) => {
          await ensureCloudUserProfile(uid, next);
          await saveAssessmentToCloud(uid, 'a3_post', {
            kind: 'a3_post',
            answers: result.answers,
            total: result.total,
            average: result.mean,
            timestamp: result.timestamp,
          });
          if (dayInfoToSync) await saveChallengeDayToCloud(uid, dayInfoToSync);
        },
        { state: next, eventKind: 'assessment' }
      );
    },
    [commitLocalState, showToast, syncCloudSafe]
  );

  const handleCopySummary = useCallback(
    async (type: 'mood' | 'assessment' | 'assessment2' | 'assessment3' | 'all') => {
      const txt = buildLineSummary(appStateRef.current, type);
      await copyToClipboardSafe(txt);
      showToast('📋', 'คัดลอกสรุปผลเรียบร้อย! นำไปวางส่งในแชต LINE ได้เลย');
    },
    [showToast]
  );

  const handleSavePreferredMethod = useCallback(
    (method: string, note: string) => {
      const firstAnswer = !appStateRef.current.preferredMethod;
      const next = commitLocalState((prev) => ({
        ...prev,
        points: prev.points + (firstAnswer ? 10 : 0),
        preferredMethod: method,
        preferredMethodNote: note,
      }));
      soundEngine.playChime(next.soundEnabled);
      showToast(
        '⭐',
        firstAnswer
          ? 'บันทึกวิธีผ่อนคลายที่ชอบมากที่สุดแล้ว (+10 คะแนนพลังใจ)'
          : 'อัปเดตวิธีผ่อนคลายที่ชอบมากที่สุดเรียบร้อยแล้ว'
      );
      void syncCloudSafe((uid) => ensureCloudUserProfile(uid, next));
    },
    [commitLocalState, showToast, syncCloudSafe]
  );

  const handleSeedDemoData = useCallback(() => {
    const sampleKeys: MoodKey[] = [
      'happy',
      'relaxed',
      'stressed',
      'neutral',
      'cheerful',
      'exhausted',
      'happy',
    ];
    const sampleNotes = [
      'ผ่านการสอบ OSCE ไปได้ด้วยดี!',
      'พักผ่อนและฟังเพลงคลายเครียด',
      'ขึ้นวอร์ดเช้า เคสค่อนข้างเยอะ',
      'วันสบาย ๆ อ่านทบทวนบทเรียน',
      'เพื่อนร่วมกลุ่มช่วยเหลือกันน่ารักมาก',
      'ทำแผนการพยาบาลจนดึก แต่อดทนสำเร็จ',
      'ขอบคุณตัวเองที่ตั้งใจทุกวัน',
    ];

    const demoEntries: MoodEntry[] = sampleKeys.map((k, idx) => {
      const d = new Date();
      d.setDate(d.getDate() - (6 - idx));
      const info = MOOD_META[k];
      return {
        id: `demo_${d.getTime()}_${idx}`,
        moodKey: k,
        emoji: info.emoji,
        label: info.label,
        score: info.score,
        tags: ['🏥 ขึ้นวอร์ด / ฝึกปฏิบัติ'],
        note: sampleNotes[idx],
        timestamp: d.getTime(),
      };
    });

    const next = commitLocalState((prev) => ({
      ...prev,
      moodHistory: [...demoEntries, ...prev.moodHistory].sort(
        (a, b) => b.timestamp - a.timestamp
      ),
      points: prev.points + 45,
      healingActivities: prev.healingActivities + 3,
    }));

    showToast('✨', 'เติมข้อมูลตัวอย่าง 7 วันเรียบร้อยแล้ว');
    void syncCloudSafe(async (uid) => {
      await ensureCloudUserProfile(uid, next);
      await Promise.all(demoEntries.map((e) => addMoodToCloud(uid, e)));
    });
  }, [commitLocalState, showToast, syncCloudSafe]);

  const handleConfirmClearAllData = useCallback(() => {
    const next = commitLocalState((prev) => {
      const fresh = createDefaultState();
      return {
        ...fresh,
        student: { ...prev.student },
        soundEnabled: prev.soundEnabled,
      };
    });
    setCurrentView('home');
    showToast('🗑️', 'ล้างข้อมูลในบัญชีนี้เรียบร้อยแล้ว');
    void syncCloudSafe(async (uid) => {
      await clearCloudUserData(uid);
      await ensureCloudUserProfile(uid, next);
    });
  }, [commitLocalState, showToast, syncCloudSafe]);

  // --- AUTH MODAL HANDLERS ---
  const isProviderDisabledError = (err: unknown): boolean => {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    return code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation';
  };

  const mapFirebaseAuthError = (err: unknown): string => {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    switch (code) {
      case 'auth/email-already-in-use':
        return 'อีเมลนี้เคยสมัครสมาชิกไว้แล้ว กรุณาเปลี่ยนไปแท็บ “เข้าสู่ระบบ” หรือกด “ลืมรหัสผ่าน?” ค่ะ';
      case 'auth/invalid-email':
        return 'รูปแบบอีเมลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้งค่ะ';
      case 'auth/weak-password':
        return 'รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษรค่ะ';
      case 'auth/user-not-found':
      case 'auth/wrong-password':
      case 'auth/invalid-credential':
        return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง (หากยังไม่เคยสมัคร ให้เลือกแท็บ “สมัครสมาชิกใหม่” ค่ะ)';
      case 'auth/too-many-requests':
        return 'มีการลองมากเกินไป กรุณารอสักครู่แล้วลองใหม่อีกครั้งค่ะ';
      case 'auth/network-request-failed':
        return 'ไม่สามารถเชื่อมต่ออินเทอร์เน็ตได้ กรุณาตรวจสอบสัญญาณแล้วลองใหม่ค่ะ';
      default:
        return 'ไม่สามารถดำเนินการเข้าสู่ระบบได้ กรุณาลองใหม่อีกครั้งค่ะ';
    }
  };

  const mapGmailSyncError = (err: unknown): string => {
    const msg = err instanceof Error ? err.message : '';
    switch (msg) {
      case 'GMAIL_NOT_VERIFIED':
        return 'บัญชี Gmail นี้ยังไม่ได้ยืนยันอีเมลกับ Google กรุณาเลือกบัญชี Gmail ที่ยืนยันแล้วค่ะ';
      case 'GMAIL_NOT_LINKED':
        return 'ไม่พบบัญชีอีเมลนี้ในระบบ กรุณาใช้อีเมล @bcn.ac.th ที่สมัครสมาชิกแล้ว หรือสมัครสมาชิกใหม่ด้วยอีเมล @bcn.ac.th ก่อนค่ะ';
      case 'GMAIL_MISMATCH':
        return 'บัญชีที่เลือกในหน้าต่างยืนยันไม่ตรงกับอีเมลที่กรอก กรุณาเลือกบัญชีให้ตรงกันค่ะ';
      case 'SYNC_STATE_NOT_FOUND':
        return 'ไม่พบข้อมูลของบัญชีนี้ในระบบ กรุณาเข้าสู่ระบบด้วยอีเมล @bcn.ac.th ที่ใช้สมัครค่ะ';
      default:
        break;
    }
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    switch (code) {
      case 'auth/popup-closed-by-user':
        return 'ปิดหน้าต่างยืนยันบัญชีก่อนดำเนินการเสร็จสิ้น กรุณากดลองใหม่อีกครั้งค่ะ';
      case 'auth/popup-blocked':
        return 'เบราว์เซอร์บล็อกหน้าต่างป๊อปอัปยืนยันบัญชี กรุณาอนุญาตป๊อปอัปแล้วลองใหม่อีกครั้งค่ะ';
      case 'auth/network-request-failed':
        return 'ไม่สามารถเชื่อมต่ออินเทอร์เน็ตได้ กรุณาตรวจสอบสัญญาณแล้วลองใหม่อีกครั้งค่ะ';
      default:
        return 'ไม่สามารถเข้าสู่ระบบด้วยอีเมลนี้ได้ กรุณาลองใหม่อีกครั้งค่ะ';
    }
  };

  const handleLoginWithSyncedGmail = useCallback(
    async (preferredGmailHint?: string): Promise<string | null> => {
      try {
        setSyncStatus('saving');
        setSyncMessage('☁️ กำลังตรวจสอบและดึงข้อมูลบัญชี...');
        const { state: cloudSyncedState, gmail, displayName } =
          await signInWithLinkedGmailInCloud(preferredGmailHint);

        const accounts = loadLocalAccounts();
        const bcnKey = cloudSyncedState.student.username.trim().toLowerCase();
        const localAcc = bcnKey ? accounts[bcnKey] : undefined;
        let merged = localAcc?.appState
          ? mergeRicherState(cloudSyncedState, localAcc.appState)
          : cloudSyncedState;

        if (
          !appStateRef.current.student.loggedIn &&
          hasMeaningfulProgress(appStateRef.current)
        ) {
          merged = mergeRicherState(merged, appStateRef.current);
        }

        merged = {
          ...merged,
          pdpaConsent: {
            accepted: true,
            acceptedAt: merged.pdpaConsent?.acceptedAt || Date.now(),
            version: '1.0',
          },
          student: {
            ...merged.student,
            loggedIn: true,
            username: bcnKey,
            name: displayName || merged.student.name,
            studentId: '',
            year: '',
            ward: '',
            linkedGmail: gmail,
            lastGmailSyncAt: Date.now(),
          },
        };

        if (bcnKey) {
          accounts[bcnKey] = {
            username: bcnKey,
            uid: accounts[bcnKey]?.uid || merged.student.uid || `local_${bcnKey}`,
            passwordHash: accounts[bcnKey]?.passwordHash || '',
            createdAt: accounts[bcnKey]?.createdAt || Date.now(),
            updatedAt: Date.now(),
            appState: merged,
          };
          saveLocalAccounts(accounts);
        }

        appStateRef.current = merged;
        setAppState(merged);
        persistLocalState(merged);
        if (hasCompletedTodayPreTest(merged)) {
          setCurrentView('home');
        }
        setAuthModalOpen(false);
        setSyncStatus('saved');
        setSyncMessage('☁️ ซิงค์ข้อมูลข้ามเครื่องสำเร็จ');
        void pushAppStateToSyncedGmailCloud(merged);
        void syncAppUserStatsToCloud(merged, 'profile');
        showToast('☁️', `ยินดีต้อนรับกลับมาค่ะ ${merged.student.name}`);
        return null;
      } catch (err) {
        setSyncStatus('offline');
        setSyncMessage('💾 บันทึกในเครื่องพร้อมใช้งาน');
        return mapGmailSyncError(err);
      }
    },
    [showToast]
  );

  const handleSubmitEmailAuth = useCallback(
    async ({
      mode,
      email,
      username,
      password,
      pdpaAccepted,
    }: {
      mode: 'login' | 'register' | 'edit';
      email: string;
      username?: string;
      password: string;
      pdpaAccepted: boolean;
    }): Promise<string | null> => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail) {
        return 'กรุณากรอกอีเมล @bcn.ac.th ของคุณค่ะ';
      }
      const isGmailCandidate = mode === 'login' && isGmailAddress(cleanEmail);
      if (!isUniversityEmail(cleanEmail) && !isGmailCandidate) {
        return 'กรุณาใช้อีเมล @bcn.ac.th เท่านั้นค่ะ';
      }

      if (mode === 'login' && isGmailCandidate) {
        const linked = await checkLinkedGmailExistsInCloud(cleanEmail);
        if (!linked.exists) {
          return 'กรุณาใช้อีเมล @bcn.ac.th ที่สมัครสมาชิกแล้ว หรือสมัครสมาชิกใหม่ด้วยอีเมล @bcn.ac.th ก่อนค่ะ';
        }
        if (!pdpaAccepted) {
          return 'กรุณาติ๊กยืนยันรับทราบเจตจำนงจริยธรรมการวิจัยและการเก็บข้อมูลเป็นความลับก่อนเข้าใช้งานค่ะ';
        }
        return await handleLoginWithSyncedGmail(cleanEmail);
      }

      const accounts = loadLocalAccounts();
      const key = cleanEmail;
      const cleanUsername = (username || '').trim();
      const handleName = cleanUsername || cleanEmail.split('@')[0] || DEFAULT_STUDENT_NAME;

      const completeDatabaseTrackedEntry = async (
        targetState: AppState,
        pwdHash: string,
        toastMsg: string,
        backupCredentials?: { email: string; password: string }
      ) => {
        accounts[key] = {
          username: cleanEmail,
          uid: targetState.student.uid || `local_${key}`,
          passwordHash: pwdHash,
          createdAt: accounts[key]?.createdAt || Date.now(),
          updatedAt: Date.now(),
          appState: targetState,
        };
        saveLocalAccounts(accounts);
        appStateRef.current = targetState;
        setAppState(targetState);
        persistLocalState(targetState);
        if (hasCompletedTodayPreTest(targetState)) {
          setCurrentView('home');
        }
        setAuthModalOpen(false);
        setSyncStatus('saving');
        setSyncMessage('☁️ กำลังบันทึกข้อมูลและสถิติลงฐานข้อมูล...');
        if (targetState.student.linkedGmail) {
          void pushAppStateToSyncedGmailCloud(targetState);
        }
        Promise.all([
          syncAppUserStatsToCloud(targetState, 'profile'),
          pushAppAccountBackupToCloud(targetState, backupCredentials),
        ])
          .then(() => {
            setSyncStatus('saved');
            setSyncMessage('☁️ บันทึกข้อมูลข้ามเครื่องลงฐานข้อมูลแล้ว');
          })
          .catch(() => {
            setSyncStatus('offline');
            setSyncMessage('💾 บันทึกในเครื่องแล้ว (รอซิงค์)');
          });
        showToast('☁️', toastMsg);
      };

      if (mode === 'login') {
        if (!password || password.length < 6) {
          return 'กรุณากรอกรหัสผ่านอย่างน้อย 6 ตัวอักษรค่ะ';
        }
        try {
          const fbUser = await loginWithEmailFirebase(cleanEmail, password);
          await setActiveAccountBackupSession(cleanEmail, password);
          await syncWithFirebaseUser(fbUser);
          void pushAppAccountBackupToCloud(appStateRef.current, { email: cleanEmail, password });
          setAuthModalOpen(false);
          showToast(
            '☁️',
            `ยินดีต้อนรับกลับมาค่ะ ${appStateRef.current.student.name || handleName}`
          );
          return null;
        } catch (err) {
          if (isProviderDisabledError(err)) {
            const foundLocal = accounts[key];
            const pwdHash = await hashPasswordText(password);
            const cloudAuth = await verifyAppAccountLoginInCloud(cleanEmail, password);

            if (cloudAuth.status === 'not_found') {
              return 'ไม่พบบัญชีอีเมล @bcn.ac.th นี้ในระบบ กรุณาสมัครสมาชิกและตั้งชื่อผู้ใช้งาน (Username) ก่อนเข้าสู่ระบบค่ะ';
            }
            if (cloudAuth.status === 'wrong_password') {
              return 'รหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบอีกครั้งค่ะ';
            }

            if (cloudAuth.status === 'ok') {
              const cloudBackup = await loadAppAccountBackupFromCloud(cleanEmail, password);
              const guestOrCurrent = appStateRef.current.student.loggedIn
                ? null
                : appStateRef.current;
              let merged = foundLocal?.appState
                ? mergeRicherState(cloudBackup, foundLocal.appState)
                : cloudBackup
                  ? mergeRicherState(cloudBackup, guestOrCurrent)
                  : hasMeaningfulProgress(appStateRef.current) && !appStateRef.current.student.loggedIn
                    ? { ...appStateRef.current }
                    : createDefaultState();

              if (guestOrCurrent && foundLocal?.appState) {
                merged = mergeRicherState(merged, guestOrCurrent);
              }

              merged = {
                ...merged,
                pdpaConsent: {
                  accepted: true,
                  acceptedAt: merged.pdpaConsent?.acceptedAt || Date.now(),
                  version: '1.0',
                },
                student: {
                  ...merged.student,
                  loggedIn: true,
                  username: cleanEmail,
                  name: cloudAuth.displayName,
                  studentId: '',
                  year: '',
                  ward: '',
                  authProvider: 'local',
                },
              };

              await completeDatabaseTrackedEntry(
                merged,
                foundLocal?.passwordHash || pwdHash,
                `ยินดีต้อนรับกลับมาค่ะ ${cloudAuth.displayName}`,
                { email: cleanEmail, password }
              );
              return null;
            }

            if (foundLocal) {
              const savedLocalName = (foundLocal.appState?.student?.name || '').trim();
              const hasValidLocalUsername =
                savedLocalName.length >= 3 && !isDefaultPlaceholderName(savedLocalName);

              if (foundLocal.passwordHash && foundLocal.passwordHash !== pwdHash) {
                return 'รหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบอีกครั้งค่ะ';
              }
              if (!hasValidLocalUsername) {
                return 'บัญชีนี้ยังไม่ได้ตั้งชื่อผู้ใช้งาน (Username) กรุณาเปลี่ยนไปแท็บ “สมัครสมาชิกใหม่” เพื่อสมัครและตั้ง Username ก่อนเข้าสู่ระบบค่ะ';
              }

              const restored: AppState = mergeRicherState(
                foundLocal.appState,
                appStateRef.current.student.loggedIn ? null : appStateRef.current
              );
              restored.student.loggedIn = true;
              restored.student.username = cleanEmail;
              restored.student.name = savedLocalName;
              restored.student.studentId = '';
              restored.student.year = '';
              restored.student.ward = '';
              restored.student.authProvider = 'local';
              if (pdpaAccepted && !restored.pdpaConsent.accepted) {
                restored.pdpaConsent = {
                  accepted: true,
                  acceptedAt: Date.now(),
                  version: '1.0',
                };
              }
              await completeDatabaseTrackedEntry(
                restored,
                foundLocal.passwordHash || pwdHash,
                `ยินดีต้อนรับกลับมาค่ะ ${restored.student.name}`,
                { email: cleanEmail, password }
              );
              return null;
            }

            return 'ไม่สามารถตรวจสอบบัญชีได้ในขณะนี้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่อีกครั้งค่ะ';
          }

          const code =
            typeof err === 'object' && err !== null && 'code' in err
              ? String((err as { code?: unknown }).code || '')
              : '';
          if (code === 'auth/user-not-found' || code === 'auth/invalid-credential') {
            const cloudAuth = await verifyAppAccountLoginInCloud(cleanEmail, password);
            if (cloudAuth.status === 'not_found') {
              return 'ไม่พบบัญชีอีเมล @bcn.ac.th นี้ในระบบ กรุณาสมัครสมาชิกและตั้งชื่อผู้ใช้งาน (Username) ก่อนเข้าสู่ระบบค่ะ';
            }
            if (cloudAuth.status === 'wrong_password') {
              return 'รหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบอีกครั้งค่ะ';
            }
            if (cloudAuth.status === 'ok') {
              const foundLocal = accounts[key];
              const savedLocalName = cloudAuth.displayName;
              const pwdHash = await hashPasswordText(password);
              const cloudBackup = await loadAppAccountBackupFromCloud(cleanEmail, password);
              const baseMerged = foundLocal
                ? mergeRicherState(cloudBackup, foundLocal.appState)
                : cloudBackup;
              const migratedSeed: AppState = baseMerged
                ? mergeRicherState(
                    baseMerged,
                    appStateRef.current.student.loggedIn ? null : appStateRef.current
                  )
                : hasMeaningfulProgress(appStateRef.current) && !appStateRef.current.student.loggedIn
                  ? { ...appStateRef.current }
                  : createDefaultState();
              migratedSeed.student.loggedIn = true;
              migratedSeed.student.username = cleanEmail;
              migratedSeed.student.name = savedLocalName;
              migratedSeed.student.studentId = '';
              migratedSeed.student.year = '';
              migratedSeed.student.ward = '';
              migratedSeed.student.authProvider = 'email';
              if (pdpaAccepted && !migratedSeed.pdpaConsent.accepted) {
                migratedSeed.pdpaConsent = {
                  accepted: true,
                  acceptedAt: Date.now(),
                  version: '1.0',
                };
              }
              pendingProfileSeedRef.current = { email: key, state: migratedSeed };
              try {
                const { user: migratedUser } = await registerWithEmailFirebase(
                  cleanEmail,
                  password,
                  savedLocalName
                );
                await setActiveAccountBackupSession(cleanEmail, password);
                await syncWithFirebaseUser(migratedUser);
                void pushAppAccountBackupToCloud(appStateRef.current, { email: cleanEmail, password });
                setAuthModalOpen(false);
                showToast('☁️', 'อัปเกรดบัญชีและซิงค์ข้อมูลขึ้นคลาวด์แล้ว ใช้ได้ทุกเครื่องค่ะ!');
                return null;
              } catch (migErr) {
                pendingProfileSeedRef.current = null;
                if (isProviderDisabledError(migErr)) {
                  migratedSeed.student.authProvider = 'local';
                  await completeDatabaseTrackedEntry(
                    migratedSeed,
                    pwdHash,
                    `ยินดีต้อนรับกลับมาค่ะ ${savedLocalName}`,
                    { email: cleanEmail, password }
                  );
                  return null;
                }
                return mapFirebaseAuthError(migErr);
              }
            }
          }
          return mapFirebaseAuthError(err);
        }
      }

      if (mode === 'register') {
        if (!cleanUsername || cleanUsername.length < 3 || isDefaultPlaceholderName(cleanUsername)) {
          return 'กรุณากรอกชื่อผู้ใช้งาน (Username) อย่างน้อย 3 ตัวอักษรค่ะ';
        }
        if (cleanUsername.length > 40) {
          return 'ชื่อผู้ใช้งาน (Username) ต้องไม่เกิน 40 ตัวอักษรค่ะ';
        }
        if (!password || password.length < 6) {
          return 'กรุณาตั้งรหัสผ่านอย่างน้อย 6 ตัวอักษรค่ะ';
        }
        if (!pdpaAccepted) {
          return 'กรุณาติ๊กยืนยันรับทราบเจตจำนงจริยธรรมการวิจัยและการเก็บข้อมูลเป็นความลับก่อนสมัครสมาชิกค่ะ';
        }

        const freshOrCurrent = hasMeaningfulProgress(appStateRef.current)
          ? { ...appStateRef.current }
          : createDefaultState();

        const nextState: AppState = {
          ...freshOrCurrent,
          pdpaConsent: {
            accepted: true,
            acceptedAt: Date.now(),
            version: '1.0',
          },
          student: {
            loggedIn: true,
            username: cleanEmail,
            name: handleName,
            studentId: '',
            year: '',
            ward: '',
            uid: '',
            authProvider: 'email',
            emailVerified: false,
          },
        };
        pendingProfileSeedRef.current = { email: key, state: nextState };

        try {
          await registerAppAccountInCloud({
            email: cleanEmail,
            username: cleanUsername,
            password,
          });
        } catch (cloudRegErr) {
          pendingProfileSeedRef.current = null;
          const msg = cloudRegErr instanceof Error ? cloudRegErr.message : '';
          if (msg === 'EMAIL_ALREADY_REGISTERED') {
            return 'อีเมลนี้ถูกใช้สมัครไปแล้ว ไม่สามารถสมัครซ้ำได้ กรุณาเปลี่ยนไปแท็บ “เข้าสู่ระบบ” ค่ะ';
          }
          if (msg === 'USERNAME_ALREADY_TAKEN') {
            return 'ชื่อผู้ใช้งาน (Username) นี้ถูกใช้ไปแล้ว ไม่สามารถสมัครซ้ำได้ กรุณาตั้งชื่อผู้ใช้งานใหม่ค่ะ';
          }
          return 'ไม่สามารถบันทึกการสมัครสมาชิกได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่อีกครั้งค่ะ';
        }

        try {
          const { user: fbUser } = await registerWithEmailFirebase(
            cleanEmail,
            password,
            handleName
          );

          nextState.student.uid = fbUser.uid;
          nextState.student.username = fbUser.email || cleanEmail;
          nextState.student.emailVerified = Boolean(fbUser.emailVerified);

          accounts[key] = {
            username: nextState.student.username,
            uid: fbUser.uid,
            passwordHash: '',
            createdAt: Date.now(),
            updatedAt: Date.now(),
            appState: nextState,
          };
          saveLocalAccounts(accounts);
          appStateRef.current = nextState;
          setAppState(nextState);
          persistLocalState(nextState);

          await setActiveAccountBackupSession(cleanEmail, password);
          await syncWithFirebaseUser(fbUser);
          void pushAppAccountBackupToCloud(appStateRef.current, { email: cleanEmail, password });
          setAuthModalOpen(false);
          showToast('✨', `สมัครสมาชิกสำเร็จ! ยินดีต้อนรับ ${handleName}`);
          return null;
        } catch (err) {
          pendingProfileSeedRef.current = null;
          if (isProviderDisabledError(err)) {
            const pwdHash = await hashPasswordText(password);
            nextState.student.authProvider = 'local';
            await completeDatabaseTrackedEntry(
              nextState,
              pwdHash,
              `สมัครสมาชิกสำเร็จ! ยินดีต้อนรับ ${handleName}`,
              { email: cleanEmail, password }
            );
            return null;
          }
          if (
            typeof err === 'object' &&
            err !== null &&
            'code' in err &&
            String((err as { code?: unknown }).code) === 'auth/email-already-in-use'
          ) {
            return 'อีเมล/ชื่อผู้ใช้งานนี้ถูกใช้สมัครไปแล้ว ไม่สามารถสมัครซ้ำได้ กรุณาเปลี่ยนไปแท็บ “เข้าสู่ระบบ” ค่ะ';
          }
          return mapFirebaseAuthError(err);
        }
      }

      setAuthModalOpen(false);
      return null;
    },
    [handleLoginWithSyncedGmail, showToast, syncWithFirebaseUser]
  );

  const handleResendVerification = useCallback(async (): Promise<string | null> => {
    try {
      await resendVerificationEmail();
      showToast('📨', 'ส่งลิงก์ยืนยันไปยังอีเมลของคุณแล้ว');
      return null;
    } catch (err) {
      return mapFirebaseAuthError(err);
    }
  }, [showToast]);

  const handleRefreshVerification = useCallback(async (): Promise<string | null> => {
    try {
      const updatedUser = await reloadCurrentFirebaseUser();
      if (!updatedUser) return 'ไม่พบข้อมูลผู้ใช้ที่กำลังเข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่อีกครั้งค่ะ';
      await syncWithFirebaseUser(updatedUser);
      if (updatedUser.emailVerified) {
        setAuthModalOpen(false);
        showToast('☁️', 'ยืนยันอีเมลสำเร็จ! ตอนนี้ล็อกอินใช้อีเมลนี้ได้ทุกเครื่องแล้ว');
        return null;
      }
      return 'ระบบยังไม่พบการยืนยันอีเมล กรุณาเปิดอีเมลแล้วคลิกลิงก์ยืนยันให้เรียบร้อยก่อนกดปุ่มนี้อีกครั้งค่ะ';
    } catch (err) {
      return mapFirebaseAuthError(err);
    }
  }, [showToast, syncWithFirebaseUser]);

  const handleSendPasswordReset = useCallback(
    async (email: string): Promise<string | null> => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail) return 'กรุณากรอกอีเมล @bcn.ac.th ของคุณค่ะ';
      if (!isUniversityEmail(cleanEmail)) {
        return 'กรุณาใช้อีเมล @bcn.ac.th เท่านั้นค่ะ';
      }
      try {
        await sendPasswordResetFirebase(cleanEmail);
        showToast('📬', `ส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่ ${cleanEmail} แล้ว`);
        return null;
      } catch (err) {
        if (isProviderDisabledError(err)) {
          const localAccounts = loadLocalAccounts();
          const foundLocal = localAccounts[cleanEmail];
          const cloudAcct = await getRegisteredAppAccountInCloud(cleanEmail);
          if (foundLocal || cloudAcct) {
            return 'บัญชี @bcn.ac.th นี้สมัครสมาชิกแล้ว กรุณากรอกรหัสผ่านที่ตั้งไว้เพื่อเข้าสู่ระบบค่ะ';
          }
          return 'ไม่พบบัญชีอีเมล @bcn.ac.th นี้ในระบบ กรุณาเปลี่ยนไปแท็บ “สมัครสมาชิกใหม่” เพื่อสมัครและตั้งชื่อผู้ใช้งาน (Username) ก่อนค่ะ';
        }
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';
        if (code === 'auth/user-not-found') {
          const localAccounts = loadLocalAccounts();
          const foundLocal = localAccounts[cleanEmail];
          const cloudAcct = await getRegisteredAppAccountInCloud(cleanEmail);
          if ((foundLocal && foundLocal.appState?.student?.authProvider !== 'email') || cloudAcct) {
            return 'บัญชีนี้บันทึกไว้ในระบบแล้ว กรุณาไปที่แท็บ “เข้าสู่ระบบ” เพื่อเข้าใช้งานค่ะ';
          }
          return 'ไม่พบบัญชีอีเมล @bcn.ac.th นี้ในระบบ กรุณาเปลี่ยนไปแท็บ “สมัครสมาชิกใหม่” เพื่อสมัครและตั้งชื่อผู้ใช้งาน (Username) ก่อนค่ะ';
        }
        return mapFirebaseAuthError(err);
      }
    },
    [showToast]
  );

  const clearResetUrlParams = useCallback(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.delete('mode');
    url.searchParams.delete('oobCode');
    url.searchParams.delete('apiKey');
    url.searchParams.delete('continueUrl');
    url.searchParams.delete('lang');
    window.history.replaceState({}, '', url.toString());
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const urlMode = params.get('mode');
    const oobCode = params.get('oobCode');
    if (urlMode === 'resetPassword' && oobCode) {
      setResetOobCode(oobCode);
      setResetVerifyError(null);
      setResetFormError(null);
      setResetAccountEmail('');
      void verifyPasswordResetCodeFirebase(oobCode)
        .then((verifiedEmail) => {
          setResetAccountEmail(verifiedEmail);
        })
        .catch(() => {
          setResetVerifyError(
            'ลิงก์ตั้งรหัสผ่านใหม่หมดอายุหรือถูกใช้งานไปแล้ว กรุณากด “ลืมรหัสผ่าน?” เพื่อขอลิงก์ใหม่อีกครั้งค่ะ'
          );
        });
    }
  }, []);

  const handleCloseResetDialog = useCallback(() => {
    setResetOobCode('');
    setResetAccountEmail('');
    setResetVerifyError(null);
    setResetFormError(null);
    setResetNewPassword('');
    setResetConfirmPassword('');
    clearResetUrlParams();
  }, [clearResetUrlParams]);

  const handleConfirmResetPassword = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setResetFormError(null);
      if (resetNewPassword.length < 6) {
        setResetFormError('กรุณาตั้งรหัสผ่านใหม่อย่างน้อย 6 ตัวอักษรค่ะ');
        return;
      }
      if (resetNewPassword !== resetConfirmPassword) {
        setResetFormError('รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน กรุณาตรวจสอบอีกครั้งค่ะ');
        return;
      }
      setResetBusy(true);
      try {
        await confirmPasswordResetFirebase(resetOobCode, resetNewPassword);
        handleCloseResetDialog();
        showToast('🔐', 'ตั้งรหัสผ่านใหม่สำเร็จ! เข้าสู่ระบบด้วยรหัสผ่านใหม่ได้เลยค่ะ');
      } catch (err) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';
        if (code === 'auth/weak-password') {
          setResetFormError('รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 6 ตัวอักษรค่ะ');
        } else if (code === 'auth/expired-action-code' || code === 'auth/invalid-action-code') {
          setResetVerifyError(
            'ลิงก์ตั้งรหัสผ่านใหม่หมดอายุหรือถูกใช้งานไปแล้ว กรุณากด “ลืมรหัสผ่าน?” เพื่อขอลิงก์ใหม่อีกครั้งค่ะ'
          );
        } else {
          setResetFormError('ไม่สามารถบันทึกรหัสผ่านใหม่ได้ กรุณาลองขอลิงก์ใหม่อีกครั้งค่ะ');
        }
      } finally {
        setResetBusy(false);
      }
    },
    [handleCloseResetDialog, resetConfirmPassword, resetNewPassword, resetOobCode, showToast]
  );

  const handleLogout = useCallback(async () => {
    try {
      if (auth.currentUser) await signOutFirebase();
    } catch {
      // Ignore Firebase signout error
    }
    try {
      await signOutGmailSyncFirebase();
    } catch {
      // Ignore Gmail sync signout error
    }
    clearSessionMarker();
    clearActiveAccountBackupSession();
    clearLocalCurrentState();
    try {
      window.sessionStorage.removeItem(GUEST_ENTRY_SESSION_KEY);
    } catch {
      // Ignore
    }
    setGuestEntryDate('');
    const fresh = createDefaultState();
    appStateRef.current = fresh;
    setAppState(fresh);
    setCurrentView('home');
    setAuthModalOpen(false);
    setSyncStatus('saved');
    setSyncMessage('💾 ล็อกเอาต์และบันทึกในเครื่องพร้อมใช้งาน');
    showToast('👋', 'ออกจากระบบเรียบร้อยแล้ว');
  }, [showToast]);

  useEffect(() => {
    const syncDay = () => {
      const nextKey = getLocalDateKey();
      setCurrentDayKey((prev) => (prev === nextKey ? prev : nextKey));
    };
    const timer = window.setInterval(syncDay, 60000);
    window.addEventListener('focus', syncDay);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', syncDay);
    };
  }, []);

  const isGuestActiveToday = guestEntryDate === currentDayKey;
  const isEntryAuthLocked =
    !appState.student.loggedIn && !isGuestActiveToday;
  const isDailyPreTestLocked =
    !isEntryAuthLocked &&
    appState.dailyPreTestDateKey !== currentDayKey;
  const gateStage: 'entry' | 'pretest' | null = isEntryAuthLocked
    ? 'entry'
    : isDailyPreTestLocked
      ? 'pretest'
      : null;

  const handleExitAdmin = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', '/');
    }
    setIsAdminRoute(false);
  }, []);

  if (isAdminRoute) {
    return (
      <>
        <AdminSheetsView onExitAdmin={handleExitAdmin} onToast={showToast} />
        <Toast
          visible={toastState.visible}
          emoji={toastState.emoji}
          text={toastState.text}
        />
      </>
    );
  }

  return (
    <div className="bg-pastel-canvas text-ink min-h-screen w-full max-w-full min-w-0 overflow-x-hidden flex flex-col">
      <HeaderNav
        currentView={currentView}
        onNavigate={navigate}
        student={appState.student}
        points={appState.points}
        soundEnabled={appState.soundEnabled}
        syncStatus={syncStatus}
        syncMessage={syncMessage}
        gateStage={gateStage}
        onOpenAuth={() => setAuthModalOpen(true)}
        onToggleSound={handleToggleSound}
      />

      <main
        className={`max-w-6xl w-full min-w-0 overflow-x-hidden mx-auto px-3 sm:px-4 pt-5 flex-1 ${
          gateStage !== null ? 'pb-10 lg:pb-12' : 'pb-24 lg:pb-12'
        }`}
      >
        {gateStage === 'entry' ? (
          <EntryAuthGate
            pdpaAccepted={appState.pdpaConsent.accepted}
            onSubmitEmailAuth={handleSubmitEmailAuth}
            onSendPasswordReset={handleSendPasswordReset}
            onContinueAsGuest={handleContinueAsGuest}
          />
        ) : gateStage === 'pretest' ? (
          <StressPreTestGate
            lockedMode
            activityTitle="Buddy Heal Jai (บัดดี้ฮีลใจ)"
            initialNeeds={appState.userNeeds}
            isLoggedIn={appState.student.loggedIn}
            studentName={appState.student.name}
            studentEmail={appState.student.username}
            onOpenAuth={() => setAuthModalOpen(true)}
            onSavePreStress={(score, safety, answers, needs) =>
              handleSavePrePostStress('pre', score, safety, answers, needs)
            }
            onToast={showToast}
          />
        ) : (
          <>
            {currentView === 'home' && (
              <HomeView
                state={appState}
                onNavigate={navigate}
                onAddPoints={handleAddPoints}
              />
            )}

            {currentView === 'mood' && (
              <MoodView
                state={appState}
                onSavePreStress={(score, safety, answers, needs) =>
                  handleSavePrePostStress('pre', score, safety, answers, needs)
                }
                onSaveMood={handleSaveMood}
                onSaveResearchAssessment={handleSaveResearchAssessment}
                onNavigate={navigate}
                onCopySummary={(t) => void handleCopySummary(t)}
                onToast={showToast}
              />
            )}

            {currentView === 'mindquest' && (
              <MindQuestView
                state={appState}
                onSavePreStress={(score, safety, answers, needs) =>
                  handleSavePrePostStress('pre', score, safety, answers, needs)
                }
                onNavigate={navigate}
                onCompleteMqGame={handleCompleteMqGame}
                onIncrementPuthoCycle={handleIncrementPuthoCycle}
                onResetPuthoCount={handleResetPuthoCount}
                onResetMindQuest={handleResetMindQuest}
                onSelect21Day={handleSelect21Day}
                onComplete21Day={handleComplete21Day}
                onSkip21Day={handleSkip21Day}
                onResetMonthly21Day={() => void handleResetMonthly21Day()}
                onCopySummary={(t) => void handleCopySummary(t)}
                onToast={showToast}
              />
            )}

            {currentView === 'games' && (
              <GamesView
                state={appState}
                onSavePreStress={(score, safety, answers, needs) =>
                  handleSavePrePostStress('pre', score, safety, answers, needs)
                }
                onNavigate={navigate}
                onGameReward={handleGameReward}
                onToast={showToast}
              />
            )}

            {currentView === 'healing' && (
              <HealingView
                state={appState}
                onSavePreStress={(score, safety, answers, needs) =>
                  handleSavePrePostStress('pre', score, safety, answers, needs)
                }
                onNavigate={navigate}
                onRecordHealingActivity={handleRecordHealingActivity}
                onSaveFavoriteAffirmation={handleSaveFavoriteAffirmation}
                onSaveJournalEntry={handleSaveJournalEntry}
                onDeleteJournalEntry={handleDeleteJournalEntry}
                onToast={showToast}
              />
            )}

            {currentView === 'assessment' && (
              <AssessmentView
                state={appState}
                onSavePrePostStress={handleSavePrePostStress}
                onSaveReferral={handleSaveReferral}
                onSaveAssessment2={handleSaveAssessment2}
                onSaveAssessment3={handleSaveAssessment3}
                onSavePreferredMethod={handleSavePreferredMethod}
                onNavigate={navigate}
                onCopySummary={(t) => void handleCopySummary(t)}
                onToast={showToast}
              />
            )}

            {currentView === 'progress' && (
              <ProgressView
                state={appState}
                onCopySummary={(t) => void handleCopySummary(t)}
                onSeedDemoData={handleSeedDemoData}
                onConfirmClearAllData={handleConfirmClearAllData}
                onNavigate={navigate}
                onSubmitTestFeedback={handleSubmitTestFeedback}
                onDeleteEntireAccount={handleDeleteEntireAccount}
                onToast={showToast}
              />
            )}
          </>
        )}

        <footer className="mt-10 pt-5 border-t border-sky-100 text-center text-xs text-ink-muted space-y-1">
          <p className="font-display font-semibold text-ink">
            Buddy Heal Jai (บัดดี้ฮีลใจ) • Mind Quest &amp; 21-Day Wellbeing Challenge
          </p>
          <p>
            พื้นที่ปลอดภัยสำหรับนักศึกษาพยาบาล • หากต้องการความช่วยเหลือเร่งด่วน โทร{' '}
            <a href="tel:1323" className="text-rose-600 font-bold hover:underline">
              สายด่วนสุขภาพจิต 1323
            </a>{' '}
            (ตลอด 24 ชั่วโมง)
          </p>
        </footer>
      </main>

      <AuthModal
        open={authModalOpen}
        canDismiss
        student={appState.student}
        pdpaAccepted={appState.pdpaConsent.accepted}
        onClose={() => setAuthModalOpen(false)}
        onSubmitEmailAuth={handleSubmitEmailAuth}
        onResendVerification={handleResendVerification}
        onRefreshVerification={handleRefreshVerification}
        onSendPasswordReset={handleSendPasswordReset}
        onLogout={handleLogout}
      />

      {resetOobCode && (
        <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-soft border border-sky-100 space-y-4 animate-view">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-display font-semibold text-sky-600">
                  ตั้งรหัสผ่านใหม่ • @bcn.ac.th
                </p>
                <h3 className="font-display font-bold text-lg text-ink">
                  กำหนดรหัสผ่านใหม่
                </h3>
              </div>
              <button
                type="button"
                onClick={handleCloseResetDialog}
                className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-ink font-display text-sm shrink-0"
                aria-label="ปิดหน้าต่างตั้งรหัสผ่านใหม่"
              >
                ✕
              </button>
            </div>

            {resetVerifyError ? (
              <div className="space-y-3">
                <p className="text-xs font-display font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-2xl p-3 leading-relaxed">
                  {resetVerifyError}
                </p>
                <button
                  type="button"
                  onClick={handleCloseResetDialog}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-sky-500 hover:bg-sky-600 text-white font-display font-semibold text-xs sm:text-sm transition"
                >
                  กลับไปหน้าเข้าสู่ระบบ
                </button>
              </div>
            ) : (
              <form onSubmit={handleConfirmResetPassword} className="space-y-3">
                {resetAccountEmail && (
                  <p className="text-xs text-ink-muted bg-sky-50 border border-sky-100 rounded-2xl px-3.5 py-2.5">
                    บัญชีอีเมล: <strong className="text-ink">{resetAccountEmail}</strong>
                  </p>
                )}
                <div>
                  <label className="block text-xs font-display font-semibold text-ink mb-1">
                    รหัสผ่านใหม่ (อย่างน้อย 6 ตัวอักษร) *
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={resetNewPassword}
                    onChange={(e) => setResetNewPassword(e.target.value)}
                    autoComplete="new-password"
                    placeholder="กรอกรหัสผ่านใหม่อย่างน้อย 6 ตัวอักษร"
                    className="w-full min-h-[44px] rounded-2xl border border-slate-200 bg-pastelCream/50 px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-sky-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-display font-semibold text-ink mb-1">
                    ยืนยันรหัสผ่านใหม่อีกครั้ง *
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={resetConfirmPassword}
                    onChange={(e) => setResetConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    placeholder="กรอกรหัสผ่านใหม่อีกครั้งให้ตรงกัน"
                    className="w-full min-h-[44px] rounded-2xl border border-slate-200 bg-pastelCream/50 px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-sky-300"
                  />
                </div>
                {resetFormError && (
                  <p className="text-xs font-display font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl p-2.5 leading-relaxed">
                    {resetFormError}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={resetBusy}
                  className="w-full min-h-[46px] px-5 py-2.5 rounded-2xl bg-gradient-to-r from-[#60B5FF] to-[#5CC9A7] text-white font-display font-semibold text-xs sm:text-sm shadow-sm disabled:opacity-60"
                >
                  {resetBusy ? 'กำลังบันทึกรหัสผ่านใหม่...' : 'บันทึกรหัสผ่านใหม่'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      <Toast
        visible={toastState.visible}
        emoji={toastState.emoji}
        text={toastState.text}
      />
    </div>
  );
}
