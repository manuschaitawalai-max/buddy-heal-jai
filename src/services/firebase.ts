import { initializeApp } from 'firebase/app';
import {
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  inMemoryPersistence,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  signInWithPopup,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  verifyPasswordResetCode,
  confirmPasswordReset,
  updateProfile,
  signOut as fbSignOut,
  onAuthStateChanged,
  deleteUser,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  collection,
  query,
  where,
  limit,
  serverTimestamp,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  AffirmationItem,
  AppState,
  Assessment2Record,
  Assessment3Result,
  ChallengeDayInfo,
  JournalEntry,
  LastAssessment,
  MoodEntry,
  ReferralRequest,
  ResearchAssessmentResult,
  StressTestRecord,
  StressTier,
  UserTestFeedback,
} from '../types/app';
import {
  createDefaultState,
  formatThaiDateTime,
  getLocalDateKey,
  getUnlockedStage,
  is21DayCycleComplete,
  normalizeWeeklyQuestWeeks,
} from '../utils/helpers';
import { classifyStressTier, STRESS_TIER_META } from '../utils/stressSegmentation';

const app = initializeApp(firebaseConfig);
const resolvedDbId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-remixuntitled-c9d4fe92-d490-4287-ad21-d3f9fa13c191';
export const db = getFirestore(app, resolvedDbId);
// Explicitly avoid loading popup/redirect cross-origin iframe at startup so iPhone Safari & Chrome never block cookies for visitors
export const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence],
});

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration (client is offline).');
      return false;
    }
    return true;
  }
}

let cachedWorkspaceAccessToken: string | null = null;

export function subscribeAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedWorkspaceAccessToken = null;
    }
    callback(user);
  });
}

export async function registerWithEmailFirebase(
  email: string,
  password: string,
  displayName: string
): Promise<{ user: User; verificationSent: boolean }> {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  if (displayName.trim()) {
    try {
      await updateProfile(cred.user, { displayName: displayName.trim() });
    } catch {
      // Non-fatal
    }
  }
  let verificationSent = false;
  try {
    await sendEmailVerification(cred.user);
    verificationSent = true;
  } catch {
    verificationSent = false;
  }
  return { user: cred.user, verificationSent };
}

export async function loginWithEmailFirebase(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email, password);
  return cred.user;
}

export async function resendVerificationEmail(): Promise<void> {
  if (!auth.currentUser) throw new Error('no-current-user');
  await sendEmailVerification(auth.currentUser);
}

export async function reloadCurrentFirebaseUser(): Promise<User | null> {
  if (!auth.currentUser) return null;
  await auth.currentUser.reload();
  await auth.currentUser.getIdToken(true);
  return auth.currentUser;
}

export async function sendPasswordResetFirebase(email: string): Promise<void> {
  auth.languageCode = 'th';
  const cleanEmail = email.trim().toLowerCase();
  if (typeof window !== 'undefined' && window.location?.origin) {
    try {
      await sendPasswordResetEmail(auth, cleanEmail, {
        url: window.location.origin,
        handleCodeInApp: false,
      });
      return;
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (
        code === 'auth/unauthorized-continue-uri' ||
        code === 'auth/invalid-continue-uri' ||
        code === 'auth/missing-continue-uri'
      ) {
        await sendPasswordResetEmail(auth, cleanEmail);
        return;
      }
      throw err;
    }
  }
  await sendPasswordResetEmail(auth, cleanEmail);
}

export async function verifyPasswordResetCodeFirebase(oobCode: string): Promise<string> {
  return verifyPasswordResetCode(auth, oobCode);
}

export async function confirmPasswordResetFirebase(
  oobCode: string,
  newPassword: string
): Promise<void> {
  await confirmPasswordReset(auth, oobCode, newPassword);
}

export async function signOutFirebase(): Promise<void> {
  cachedWorkspaceAccessToken = null;
  await fbSignOut(auth);
}

function clampStr(val: string | undefined | null, maxLen: number): string {
  return String(val || '').slice(0, maxLen);
}

function clampNum(val: number | undefined | null, min: number, max: number): number {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function sanitizeDocId(raw: string): string {
  const clean = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  return (clean || `id_${Date.now()}`).slice(0, 120);
}

export async function ensureCloudUserProfile(uid: string, state: AppState): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const userPath = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  const normalizedEmail = clampStr(
    (auth.currentUser.email || state.student.username || '').trim().toLowerCase(),
    120
  );

  const latestStress = state.stressPost || state.stressPre;
  const lastTier: '' | StressTier = latestStress?.tier || '';

  const derivedName =
    clampStr(
      state.student.name || (normalizedEmail ? normalizedEmail.split('@')[0] : 'สมาชิก @bcn.ac.th'),
      120
    ) || 'สมาชิก @bcn.ac.th';

  const payloadBase = {
    ownerId: uid,
    email: normalizedEmail,
    name: derivedName,
    studentId: '',
    year: '',
    ward: '',
    pdpaAccepted: Boolean(state.pdpaConsent?.accepted),
    pdpaAcceptedAt: clampNum(state.pdpaConsent?.acceptedAt || 0, 0, Number.MAX_SAFE_INTEGER),
    pdpaVersion: clampStr(state.pdpaConsent?.version || '1.0', 20),
    userNeeds: (state.userNeeds || []).slice(0, 6).map((n) => clampStr(n, 40)),
    lastStressTier: lastTier,
    points: clampNum(state.points, 0, 1000000),
    healingActivities: clampNum(state.healingActivities, 0, 100000),
    soundEnabled: Boolean(state.soundEnabled),
    mindQuestCompletedGames: (state.mindQuest.completedGames || []).slice(0, 6).map(Number),
    mindQuestPuthoCycles: clampNum(state.mindQuest.puthoCycles, 0, 10000),
    mindQuestUnlockedStage: getUnlockedStage(state.mindQuest.completedGames || []),
    mindQuestScore: clampNum(state.mindQuest.score, 0, 1000000),
    mindQuestLastProudText: clampStr(state.mindQuest.lastProudText, 1000),
    mindQuestLastSelfCare: clampStr(state.mindQuest.lastSelfCare, 200),
    challenge21SelectedDay: clampNum(state.challenge21.selectedDay || 1, 1, 21),
    challenge21CycleStart: clampStr(state.challenge21.cycleStartDateKey || getLocalDateKey(), 20),
    weeklyQuestWeeks: normalizeWeeklyQuestWeeks(state.challenge21.weeklyQuestWeeks),
    unlockedCert: Boolean(state.challenge21.unlockedCert),
    certCompletedDate: clampStr(state.challenge21.certCompletedDate, 60),
    preferredMethod: clampStr(state.preferredMethod, 160),
    preferredMethodNote: clampStr(state.preferredMethodNote, 500),
    updatedAt: serverTimestamp(),
  };

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ...payloadBase,
        createdAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, payloadBase, { merge: true });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function addMoodToCloud(uid: string, entry: MoodEntry): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const docId = sanitizeDocId(entry.id);
  const path = `users/${uid}/moods/${docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'moods', docId), {
      ownerId: uid,
      moodKey: entry.moodKey,
      emoji: clampStr(entry.emoji, 16) || '😊',
      label: clampStr(entry.label, 60) || 'อารมณ์',
      score: clampNum(entry.score, 1, 5),
      tags: (entry.tags || []).slice(0, 8).map((t) => clampStr(t, 60)),
      note: clampStr(entry.note, 1000),
      timestamp: entry.timestamp,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveChallengeDayToCloud(uid: string, info: ChallengeDayInfo): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const docId = sanitizeDocId(`day_${info.day}`);
  const path = `users/${uid}/challengeDays/${docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'challengeDays', docId), {
      ownerId: uid,
      day: clampNum(info.day, 1, 21),
      status: info.status,
      dateKey: clampStr(info.dateKey, 20),
      activity: clampStr(info.activity, 120),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function addJournalToCloud(uid: string, entry: JournalEntry): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const docId = sanitizeDocId(entry.id);
  const path = `users/${uid}/journals/${docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'journals', docId), {
      ownerId: uid,
      text: clampStr(entry.text, 3000) || '-',
      timestamp: entry.timestamp,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteJournalFromCloud(uid: string, entryId: string): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const docId = sanitizeDocId(entryId);
  const path = `users/${uid}/journals/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'journals', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addAffirmationToCloud(uid: string, item: AffirmationItem): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const docId = sanitizeDocId(item.id);
  const path = `users/${uid}/affirmations/${docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'affirmations', docId), {
      ownerId: uid,
      emoji: clampStr(item.emoji, 16) || '💌',
      text: clampStr(item.text, 500) || '-',
      category: item.category || 'self',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function addReferralToCloud(uid: string, req: ReferralRequest): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const docId = sanitizeDocId(req.id);
  const path = `users/${uid}/referrals/${docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'referrals', docId), {
      ownerId: uid,
      channel: clampStr(req.channel, 120) || '-',
      urgency: clampStr(req.urgency, 120) || '-',
      note: clampStr(req.note, 1500),
      timestamp: req.timestamp,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveAssessmentToCloud(
  uid: string,
  docId: 'research' | 'stress' | 'stress_pre' | 'stress_post' | 'a2_pre' | 'a2_post' | 'a3_post',
  payload: {
    kind: 'research_5' | 'stress_screen' | 'stress_pre' | 'stress_post' | 'a2_pre' | 'a2_post' | 'a3_post';
    answers: number[];
    total: number;
    average: number;
    extraScore?: number;
    tierLabel?: string;
    needs?: string[];
    timestamp: number;
  }
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const path = `users/${uid}/assessments/${docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'assessments', docId), {
      ownerId: uid,
      kind: payload.kind,
      answers: (payload.answers || []).slice(0, 12).map((n) => clampNum(n, 0, 5)),
      total: clampNum(payload.total, 0, 100),
      average: clampNum(payload.average, 0, 5),
      ...(payload.extraScore !== undefined ? { extraScore: clampNum(payload.extraScore, 0, 10) } : {}),
      ...(payload.tierLabel !== undefined ? { tierLabel: clampStr(payload.tierLabel, 120) } : {}),
      ...(payload.needs !== undefined
        ? { needs: payload.needs.slice(0, 6).map((n) => clampStr(n, 40)) }
        : {}),
      timestamp: payload.timestamp,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function addStressLogToCloud(uid: string, rec: StressTestRecord): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const docId = sanitizeDocId(`sl_${rec.phase}_${rec.timestamp}`);
  const path = `users/${uid}/stressLogs/${docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'stressLogs', docId), {
      ownerId: uid,
      phase: rec.phase,
      score: clampNum(rec.score, 0, 40),
      safety: clampNum(rec.safety, 0, 2),
      tier: rec.tier,
      answers: (rec.answers || []).slice(0, 10).map((n) => clampNum(n, 0, 4)),
      needs: (rec.needs || []).slice(0, 6).map((n) => clampStr(n, 40)),
      timestamp: rec.timestamp,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function addTestFeedbackToCloud(uid: string, fb: UserTestFeedback): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const docId = sanitizeDocId(fb.id);
  const path = `users/${uid}/testFeedbacks/${docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'testFeedbacks', docId), {
      ownerId: uid,
      testerRole: clampStr(fb.testerRole, 80) || 'ผู้ทดลองใช้งาน',
      usabilityScore: clampNum(fb.usabilityScore, 1, 5),
      issueType: fb.issueType,
      comment: clampStr(fb.comment, 1500),
      deviceInfo: clampStr(fb.deviceInfo, 200),
      timestamp: fb.timestamp,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadUserCloudState(uid: string): Promise<AppState | null> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return null;
  const userPath = `users/${uid}`;
  let profileSnap;
  try {
    profileSnap = await getDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (!profileSnap.exists()) return null;
  const p = profileSnap.data();
  const state = createDefaultState();

  const isGoogle = auth.currentUser.providerData.some((pd) => pd.providerId === 'google.com');
  const resolvedEmail = String(p.email || auth.currentUser.email || '');
  const savedCloudName = String(p.name || '').trim();
  const resolvedDisplayName =
    savedCloudName && savedCloudName !== 'สมาชิก @bcn.ac.th'
      ? savedCloudName
      : resolvedEmail
        ? resolvedEmail.split('@')[0]
        : state.student.name;
  state.student = {
    loggedIn: true,
    username: resolvedEmail,
    name: resolvedDisplayName,
    studentId: '',
    year: '',
    ward: '',
    uid,
    authProvider: isGoogle ? 'google' : 'email',
    emailVerified: Boolean(auth.currentUser.emailVerified),
  };
  state.pdpaConsent = {
    accepted: Boolean(p.pdpaAccepted),
    acceptedAt: Number(p.pdpaAcceptedAt || 0),
    version: String(p.pdpaVersion || '1.0'),
  };
  state.userNeeds = Array.isArray(p.userNeeds) ? p.userNeeds.map(String) : [];
  state.points = Number(p.points || 0);
  state.healingActivities = Number(p.healingActivities || 0);
  state.soundEnabled = p.soundEnabled !== false;
  state.mindQuest = {
    completedGames: Array.isArray(p.mindQuestCompletedGames) ? p.mindQuestCompletedGames.map(Number) : [],
    activeGame: 1,
    score: Number(p.mindQuestScore || 0),
    puthoCycles: Number(p.mindQuestPuthoCycles || 0),
    lastProudText: String(p.mindQuestLastProudText || ''),
    lastSelfCare: String(p.mindQuestLastSelfCare || ''),
  };
  state.challenge21.selectedDay = Number(p.challenge21SelectedDay || 1);
  state.challenge21.cycleStartDateKey = String(p.challenge21CycleStart || getLocalDateKey());
  state.challenge21.weeklyQuestWeeks = normalizeWeeklyQuestWeeks(p.weeklyQuestWeeks);
  state.challenge21.unlockedCert = Boolean(p.unlockedCert);
  state.challenge21.certCompletedDate = String(p.certCompletedDate || '');
  state.preferredMethod = String(p.preferredMethod || '');
  state.preferredMethodNote = String(p.preferredMethodNote || '');

  const loadSimpleCol = async (sub: string, maxRows: number) => {
    const colPath = `users/${uid}/${sub}`;
    try {
      const q = query(collection(db, 'users', uid, sub), where('ownerId', '==', uid), limit(maxRows));
      return await getDocs(q);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, colPath);
    }
  };

  const [moodsSnap, daysSnap, journalsSnap, affSnap, refSnap, assessSnap, stressLogsSnap, fbSnap] =
    await Promise.all([
      loadSimpleCol('moods', 60),
      loadSimpleCol('challengeDays', 21),
      loadSimpleCol('journals', 40),
      loadSimpleCol('affirmations', 40),
      loadSimpleCol('referrals', 20),
      loadSimpleCol('assessments', 12),
      loadSimpleCol('stressLogs', 40),
      loadSimpleCol('testFeedbacks', 30),
    ]);

  state.moodHistory = moodsSnap.docs
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        moodKey: data.moodKey,
        emoji: data.emoji,
        label: data.label,
        score: Number(data.score),
        tags: Array.isArray(data.tags) ? data.tags : [],
        note: String(data.note || ''),
        timestamp: Number(data.timestamp),
      };
    })
    .sort((a, b) => b.timestamp - a.timestamp);

  daysSnap.docs.forEach((d) => {
    const data = d.data();
    const dayNum = Number(data.day);
    if (dayNum >= 1 && dayNum <= 21) {
      state.challenge21.daysStatus[dayNum] = {
        day: dayNum,
        status: data.status,
        dateKey: String(data.dateKey || ''),
        activity: String(data.activity || ''),
      };
      if (data.status === 'completed' && data.dateKey && !state.challenge21.completedDates.includes(data.dateKey)) {
        state.challenge21.completedDates.push(data.dateKey);
      }
    }
  });
  state.challenge21.completedDates.sort();

  state.journalEntries = journalsSnap.docs
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        text: String(data.text || ''),
        timestamp: Number(data.timestamp),
      };
    })
    .sort((a, b) => b.timestamp - a.timestamp);

  state.favoriteAffirmations = affSnap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      emoji: String(data.emoji || '💌'),
      text: String(data.text || ''),
      category: data.category || 'self',
    };
  });

  state.referralRequests = refSnap.docs
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        channel: String(data.channel || ''),
        urgency: String(data.urgency || ''),
        note: String(data.note || ''),
        timestamp: Number(data.timestamp),
      };
    })
    .sort((a, b) => b.timestamp - a.timestamp);

  state.stressHistory = stressLogsSnap.docs
    .map((d) => {
      const data = d.data();
      const ts = Number(data.timestamp || Date.now());
      const score = Number(data.score || 0);
      const safety = Number(data.safety || 0);
      return {
        phase: data.phase === 'post' ? 'post' : 'pre',
        score,
        safety,
        tier: classifyStressTier(score, safety),
        answers: Array.isArray(data.answers) ? data.answers.map(Number) : [],
        needs: Array.isArray(data.needs) ? data.needs.map(String) : [],
        timestamp: ts,
        dateText: formatThaiDateTime(ts),
      } satisfies StressTestRecord;
    })
    .sort((a, b) => b.timestamp - a.timestamp);

  state.testFeedbacks = fbSnap.docs
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        testerRole: String(data.testerRole || 'ผู้ทดลองใช้งาน'),
        usabilityScore: Number(data.usabilityScore || 5),
        issueType: data.issueType || 'no_issue',
        comment: String(data.comment || ''),
        deviceInfo: String(data.deviceInfo || ''),
        timestamp: Number(data.timestamp || Date.now()),
      } satisfies UserTestFeedback;
    })
    .sort((a, b) => b.timestamp - a.timestamp);

  assessSnap.docs.forEach((d) => {
    const data = d.data();
    const ts = Number(data.timestamp || Date.now());
    const dateObj = new Date(ts);
    const months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    const dateStr = `${dateObj.getDate()} ${months[dateObj.getMonth()]} ${dateObj.getFullYear() + 543}`;
    const dateTimeStr = formatThaiDateTime(ts);

    if (data.kind === 'stress_screen') {
      state.lastAssessment = {
        score: Number(data.total),
        safety: Number(data.extraScore || 0),
        timestamp: ts,
      } satisfies LastAssessment;
    } else if (data.kind === 'stress_pre' || data.kind === 'stress_post') {
      const score = Number(data.total);
      const safety = Number(data.extraScore || 0);
      const rec: StressTestRecord = {
        phase: data.kind === 'stress_pre' ? 'pre' : 'post',
        score,
        safety,
        answers: Array.isArray(data.answers) ? data.answers.map(Number) : [],
        tier: classifyStressTier(score, safety),
        needs: Array.isArray(data.needs) ? data.needs.map(String) : state.userNeeds,
        timestamp: ts,
        dateText: dateTimeStr,
      };
      if (data.kind === 'stress_pre') state.stressPre = rec;
      else state.stressPost = rec;
    } else if (data.kind === 'research_5') {
      state.lastResearchAssessment = {
        total: Number(data.total),
        date: dateStr,
        answers: Array.isArray(data.answers) ? data.answers.map(Number) : undefined,
      } satisfies ResearchAssessmentResult;
    } else if (data.kind === 'a2_pre' || data.kind === 'a2_post') {
      const phase = data.kind === 'a2_pre' ? 'pre' : 'post';
      state.assessment2[phase] = {
        phase,
        answers: Array.isArray(data.answers) ? data.answers.map(Number) : [],
        total: Number(data.total),
        mean: Number(data.average),
        timestamp: ts,
        dateText: dateTimeStr,
      } satisfies Assessment2Record;
    } else if (data.kind === 'a3_post') {
      state.assessment3 = {
        answers: Array.isArray(data.answers) ? data.answers.map(Number) : [],
        total: Number(data.total),
        mean: Number(data.average),
        timestamp: ts,
        dateText: dateTimeStr,
      } satisfies Assessment3Result;
    }
  });

  // Backfill legacy stress_screen into stressPre if stressPre wasn't set separately
  if (!state.stressPre && state.lastAssessment) {
    state.stressPre = {
      phase: 'pre',
      score: state.lastAssessment.score,
      safety: state.lastAssessment.safety,
      answers: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      tier: classifyStressTier(state.lastAssessment.score, state.lastAssessment.safety),
      needs: state.userNeeds,
      timestamp: state.lastAssessment.timestamp,
      dateText: formatThaiDateTime(state.lastAssessment.timestamp),
    };
  }

  if (is21DayCycleComplete(state.challenge21)) state.challenge21.unlockedCert = true;

  return state;
}

export async function syncMissingSubcollectionsToCloud(
  uid: string,
  cloudState: AppState | null,
  mergedState: AppState
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;

  const tasks: Promise<void>[] = [];

  const cloudMoodTimestamps = new Set((cloudState?.moodHistory || []).map((m) => m.timestamp));
  for (const mood of mergedState.moodHistory.slice(0, 60)) {
    if (!cloudMoodTimestamps.has(mood.timestamp)) {
      tasks.push(addMoodToCloud(uid, mood));
    }
  }

  for (let d = 1; d <= 21; d++) {
    const mDay = mergedState.challenge21.daysStatus[d];
    const cDay = cloudState?.challenge21.daysStatus[d];
    if (mDay && (!cDay || cDay.status !== mDay.status || cDay.dateKey !== mDay.dateKey)) {
      tasks.push(saveChallengeDayToCloud(uid, mDay));
    }
  }

  const cloudJournalTimestamps = new Set((cloudState?.journalEntries || []).map((j) => j.timestamp));
  for (const j of mergedState.journalEntries.slice(0, 40)) {
    if (!cloudJournalTimestamps.has(j.timestamp)) {
      tasks.push(addJournalToCloud(uid, j));
    }
  }

  const cloudFavTexts = new Set((cloudState?.favoriteAffirmations || []).map((a) => a.text));
  for (const a of mergedState.favoriteAffirmations.slice(0, 40)) {
    if (!cloudFavTexts.has(a.text)) {
      tasks.push(addAffirmationToCloud(uid, a));
    }
  }

  const cloudRefTimestamps = new Set((cloudState?.referralRequests || []).map((r) => r.timestamp));
  for (const r of mergedState.referralRequests.slice(0, 20)) {
    if (!cloudRefTimestamps.has(r.timestamp)) {
      tasks.push(addReferralToCloud(uid, r));
    }
  }

  const cloudStressTs = new Set((cloudState?.stressHistory || []).map((s) => s.timestamp));
  for (const s of mergedState.stressHistory.slice(0, 40)) {
    if (!cloudStressTs.has(s.timestamp)) {
      tasks.push(addStressLogToCloud(uid, s));
    }
  }

  const cloudFbTs = new Set((cloudState?.testFeedbacks || []).map((f) => f.timestamp));
  for (const f of mergedState.testFeedbacks.slice(0, 30)) {
    if (!cloudFbTs.has(f.timestamp)) {
      tasks.push(addTestFeedbackToCloud(uid, f));
    }
  }

  if (mergedState.stressPre && !cloudState?.stressPre) {
    const pre = mergedState.stressPre;
    tasks.push(
      saveAssessmentToCloud(uid, 'stress_pre', {
        kind: 'stress_pre',
        answers: pre.answers.length ? pre.answers : [0],
        total: pre.score,
        average: Number((pre.score / 10).toFixed(2)),
        extraScore: pre.safety,
        tierLabel: STRESS_TIER_META[pre.tier].thaiLabel,
        needs: pre.needs,
        timestamp: pre.timestamp,
      })
    );
  }

  if (mergedState.stressPost && !cloudState?.stressPost) {
    const post = mergedState.stressPost;
    tasks.push(
      saveAssessmentToCloud(uid, 'stress_post', {
        kind: 'stress_post',
        answers: post.answers.length ? post.answers : [0],
        total: post.score,
        average: Number((post.score / 10).toFixed(2)),
        extraScore: post.safety,
        tierLabel: STRESS_TIER_META[post.tier].thaiLabel,
        needs: post.needs,
        timestamp: post.timestamp,
      })
    );
  }

  if (mergedState.lastResearchAssessment && !cloudState?.lastResearchAssessment) {
    const res = mergedState.lastResearchAssessment;
    const ans = res.answers || [Math.max(1, Math.min(5, Math.round(res.total / 5)))];
    tasks.push(
      saveAssessmentToCloud(uid, 'research', {
        kind: 'research_5',
        answers: ans,
        total: res.total,
        average: Number((res.total / 5).toFixed(2)),
        timestamp: Date.now(),
      })
    );
  }

  if (mergedState.lastAssessment && !cloudState?.lastAssessment) {
    const la = mergedState.lastAssessment;
    tasks.push(
      saveAssessmentToCloud(uid, 'stress', {
        kind: 'stress_screen',
        answers: [Math.min(4, Math.max(0, Math.round(la.score / 10)))],
        total: la.score,
        average: Number((la.score / 10).toFixed(2)),
        extraScore: la.safety,
        timestamp: la.timestamp,
      })
    );
  }

  if (mergedState.assessment2.pre && !cloudState?.assessment2.pre) {
    const pre = mergedState.assessment2.pre;
    tasks.push(
      saveAssessmentToCloud(uid, 'a2_pre', {
        kind: 'a2_pre',
        answers: pre.answers,
        total: pre.total,
        average: pre.mean,
        timestamp: pre.timestamp,
      })
    );
  }

  if (mergedState.assessment2.post && !cloudState?.assessment2.post) {
    const post = mergedState.assessment2.post;
    tasks.push(
      saveAssessmentToCloud(uid, 'a2_post', {
        kind: 'a2_post',
        answers: post.answers,
        total: post.total,
        average: post.mean,
        timestamp: post.timestamp,
      })
    );
  }

  if (mergedState.assessment3 && !cloudState?.assessment3) {
    const a3 = mergedState.assessment3;
    tasks.push(
      saveAssessmentToCloud(uid, 'a3_post', {
        kind: 'a3_post',
        answers: a3.answers,
        total: a3.total,
        average: a3.mean,
        timestamp: a3.timestamp,
      })
    );
  }

  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
}

export async function clearCloudUserData(uid: string): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const subcollections = [
    'moods',
    'challengeDays',
    'journals',
    'affirmations',
    'referrals',
    'assessments',
    'stressLogs',
    'testFeedbacks',
  ];
  for (const sub of subcollections) {
    const colPath = `users/${uid}/${sub}`;
    try {
      const q = query(collection(db, 'users', uid, sub), where('ownerId', '==', uid), limit(100));
      const snap = await getDocs(q);
      await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, colPath);
    }
  }
}

export async function clearChallengeDaysInCloud(uid: string): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const colPath = `users/${uid}/challengeDays`;
  try {
    const q = query(collection(db, 'users', uid, 'challengeDays'), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, colPath);
  }
}

export async function deleteCloudAccountCompletely(uid: string): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  await clearCloudUserData(uid);
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
  }
  try {
    await deleteUser(auth.currentUser);
  } catch {
    // If re-auth is required by Firebase Auth, profile & all Firestore data are already erased; caller signs out.
    await fbSignOut(auth);
  }
}

export const PRIMARY_ADMIN_EMAIL = '15032549molly@gmail.com';

export function normalizeEmailDocId(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
}

export interface AnalyticsConfigRecord {
  appsScriptUrl: string;
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
  updatedByEmail: string;
}

export interface AdminEmailRecord {
  id: string;
  email: string;
  addedBy: string;
  active: boolean;
}

export interface AnonStatsEventRecord {
  id: string;
  anonId: string;
  eventType: 'visit' | 'activity' | 'game';
  dateKey: string;
  weekKey: string;
  monthKey: string;
  timeTh: string;
  pagePath?: string;
  deviceType?: string;
  browserType?: string;
  activityCategory?: string;
  activityName?: string;
  gameKey?: string;
  gameName?: string;
  gameCategory?: string;
  syncedToSheets: boolean;
}

export const WORKSPACE_SHEETS_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
] as const;

const adminLoginGoogleProvider = new GoogleAuthProvider();
adminLoginGoogleProvider.setCustomParameters({ prompt: 'select_account' });

export async function signInAdminWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, adminLoginGoogleProvider, browserPopupRedirectResolver);
  return result.user;
}

export function getWorkspaceSheetsAccessToken(): string | null {
  return cachedWorkspaceAccessToken;
}

export function clearWorkspaceSheetsAccessToken(): void {
  cachedWorkspaceAccessToken = null;
}

export async function authorizeWorkspaceSheetsAccess(): Promise<{
  user: User;
  accessToken: string;
}> {
  cachedWorkspaceAccessToken = null;
  const provider = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SHEETS_SCOPES) {
    provider.addScope(scope);
  }
  const currentEmail = auth.currentUser?.email?.trim().toLowerCase() || '';
  const isKnownPrimaryAdmin =
    currentEmail === PRIMARY_ADMIN_EMAIL.toLowerCase() ||
    currentEmail === 'manuschaitawalai@gmail.com';
  provider.setCustomParameters(
    isKnownPrimaryAdmin
      ? { prompt: 'consent', login_hint: currentEmail }
      : { prompt: 'consent select_account' }
  );

  let popupTimeoutId: number | undefined;
  const popupPromise = signInWithPopup(auth, provider, browserPopupRedirectResolver);
  const timeoutPromise = new Promise<never>((_, reject) => {
    popupTimeoutId = window.setTimeout(() => {
      reject(new Error('POPUP_TIMEOUT'));
    }, 60000);
  });

  let result;
  try {
    result = await Promise.race([popupPromise, timeoutPromise]);
  } finally {
    if (popupTimeoutId !== undefined) {
      window.clearTimeout(popupTimeoutId);
    }
  }

  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = credential?.accessToken;
  if (!token) {
    throw new Error('ไม่ได้รับสิทธิ์เข้าถึง Google Sheets จากบัญชี Google ของคุณ');
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    try {
      const infoRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`,
        { signal: controller.signal }
      );
      if (infoRes.ok) {
        const infoData = (await infoRes.json()) as { scope?: string };
        const grantedScopes = String(infoData.scope || '').split(/\s+/).filter(Boolean);
        if (!grantedScopes.includes('https://www.googleapis.com/auth/spreadsheets')) {
          cachedWorkspaceAccessToken = null;
          throw new Error('MISSING_SHEETS_SCOPE');
        }
      }
    } finally {
      window.clearTimeout(timer);
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'MISSING_SHEETS_SCOPE') {
      throw err;
    }
    // Non-fatal network/timeout fallback: Google Sheets API call validates scope directly
  }

  cachedWorkspaceAccessToken = token;
  return { user: result.user, accessToken: token };
}

export async function registerAdminEmailFirebase(email: string, password: string): Promise<User> {
  const cred = await createUserWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
  await updateProfile(cred.user, { displayName: 'Buddy Heal Jai Admin' }).catch(() => {});
  await sendEmailVerification(cred.user).catch(() => {});
  return cred.user;
}

export async function checkIsAuthorizedAdmin(fbUser: User | null): Promise<{
  isAdmin: boolean;
  reason?: string;
}> {
  if (!fbUser || !fbUser.email) {
    return { isAdmin: false, reason: 'unauthenticated' };
  }
  const cleanEmail = fbUser.email.trim().toLowerCase();
  if (!fbUser.emailVerified) {
    return { isAdmin: false, reason: 'email_unverified' };
  }
  const allowedAdmins = [PRIMARY_ADMIN_EMAIL.toLowerCase(), 'manuschaitawalai@gmail.com'];
  if (allowedAdmins.includes(cleanEmail)) {
    return { isAdmin: true };
  }
  const emailDocId = normalizeEmailDocId(cleanEmail);
  try {
    const snap = await getDoc(doc(db, 'adminEmails', emailDocId));
    if (snap.exists() && snap.data()?.active === true) {
      return { isAdmin: true };
    }
    return { isAdmin: false, reason: 'not_in_allowlist' };
  } catch (error) {
    console.warn('Admin allowlist check failed:', error);
    return { isAdmin: false, reason: 'not_in_allowlist' };
  }
}

export async function loadPublicAnalyticsConfig(): Promise<AnalyticsConfigRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'analyticsConfig', 'public'));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      appsScriptUrl: String(data.appsScriptUrl || ''),
      spreadsheetId: String(data.spreadsheetId || ''),
      spreadsheetUrl: String(data.spreadsheetUrl || ''),
      spreadsheetTitle: String(data.spreadsheetTitle || ''),
      updatedByEmail: String(data.updatedByEmail || ''),
    };
  } catch {
    return null;
  }
}

export async function savePublicAnalyticsConfig(cfg: {
  appsScriptUrl: string;
  spreadsheetId?: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email || !user.emailVerified) {
    throw new Error('กรุณาเข้าสู่ระบบด้วยบัญชีผู้ดูแลระบบที่ยืนยันอีเมลแล้ว');
  }
  const path = 'analyticsConfig/public';
  try {
    await setDoc(doc(db, 'analyticsConfig', 'public'), {
      appsScriptUrl: clampStr(cfg.appsScriptUrl.trim(), 300),
      spreadsheetId: clampStr((cfg.spreadsheetId || '').trim(), 120).replace(/[^a-zA-Z0-9_-]/g, ''),
      spreadsheetUrl: clampStr(cfg.spreadsheetUrl.trim(), 300),
      spreadsheetTitle: clampStr(cfg.spreadsheetTitle.trim(), 160),
      updatedByEmail: clampStr(user.email.trim().toLowerCase(), 120),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recordAnonStatsEventToCloud(evt: Omit<AnonStatsEventRecord, 'id' | 'syncedToSheets'>): Promise<void> {
  const eventId = `ev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const payload: Record<string, unknown> = {
    anonId: evt.anonId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'v_unknown',
    eventType: evt.eventType,
    dateKey: clampStr(evt.dateKey, 16),
    weekKey: clampStr(evt.weekKey, 16),
    monthKey: clampStr(evt.monthKey, 12),
    timeTh: clampStr(evt.timeTh, 16),
    syncedToSheets: false,
    createdAt: serverTimestamp(),
  };
  if (evt.pagePath) payload.pagePath = clampStr(evt.pagePath, 120);
  if (evt.deviceType) payload.deviceType = clampStr(evt.deviceType, 40);
  if (evt.browserType) payload.browserType = clampStr(evt.browserType, 40);
  if (evt.activityCategory) payload.activityCategory = clampStr(evt.activityCategory, 60);
  if (evt.activityName) payload.activityName = clampStr(evt.activityName, 120);
  if (evt.gameKey) payload.gameKey = clampStr(evt.gameKey, 60);
  if (evt.gameName) payload.gameName = clampStr(evt.gameName, 120);
  if (evt.gameCategory) payload.gameCategory = clampStr(evt.gameCategory, 60);

  await setDoc(doc(db, 'anonStatsEvents', eventId), payload);
}

export async function listPendingAnonStatsEvents(maxItems = 250): Promise<AnonStatsEventRecord[]> {
  const path = 'anonStatsEvents';
  try {
    const snap = await getDocs(
      query(collection(db, 'anonStatsEvents'), where('syncedToSheets', '==', false), limit(maxItems))
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        anonId: String(data.anonId || ''),
        eventType: (data.eventType as 'visit' | 'activity' | 'game') || 'visit',
        dateKey: String(data.dateKey || ''),
        weekKey: String(data.weekKey || ''),
        monthKey: String(data.monthKey || ''),
        timeTh: String(data.timeTh || ''),
        pagePath: data.pagePath ? String(data.pagePath) : undefined,
        deviceType: data.deviceType ? String(data.deviceType) : undefined,
        browserType: data.browserType ? String(data.browserType) : undefined,
        activityCategory: data.activityCategory ? String(data.activityCategory) : undefined,
        activityName: data.activityName ? String(data.activityName) : undefined,
        gameKey: data.gameKey ? String(data.gameKey) : undefined,
        gameName: data.gameName ? String(data.gameName) : undefined,
        gameCategory: data.gameCategory ? String(data.gameCategory) : undefined,
        syncedToSheets: Boolean(data.syncedToSheets),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listRecentAnonStatsEvents(maxItems = 5000): Promise<AnonStatsEventRecord[]> {
  const path = 'anonStatsEvents';
  try {
    const snap = await getDocs(
      query(
        collection(db, 'anonStatsEvents'),
        where('eventType', 'in', ['visit', 'activity', 'game']),
        limit(maxItems)
      )
    );
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          anonId: String(data.anonId || ''),
          eventType: (data.eventType as 'visit' | 'activity' | 'game') || 'visit',
          dateKey: String(data.dateKey || ''),
          weekKey: String(data.weekKey || ''),
          monthKey: String(data.monthKey || ''),
          timeTh: String(data.timeTh || ''),
          pagePath: data.pagePath ? String(data.pagePath) : undefined,
          deviceType: data.deviceType ? String(data.deviceType) : undefined,
          browserType: data.browserType ? String(data.browserType) : undefined,
          activityCategory: data.activityCategory ? String(data.activityCategory) : undefined,
          activityName: data.activityName ? String(data.activityName) : undefined,
          gameKey: data.gameKey ? String(data.gameKey) : undefined,
          gameName: data.gameName ? String(data.gameName) : undefined,
          gameCategory: data.gameCategory ? String(data.gameCategory) : undefined,
          syncedToSheets: Boolean(data.syncedToSheets),
        };
      })
      .sort((a, b) => {
        const ka = `${a.dateKey} ${a.timeTh}`;
        const kb = `${b.dateKey} ${b.timeTh}`;
        return ka > kb ? -1 : ka < kb ? 1 : 0;
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function markAnonStatsEventsSynced(eventIds: string[]): Promise<void> {
  if (!eventIds.length) return;
  for (let i = 0; i < eventIds.length; i += 400) {
    const chunk = eventIds.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const id of chunk) {
      batch.update(doc(db, 'anonStatsEvents', id), { syncedToSheets: true });
    }
    await batch.commit().catch(() => {});
  }
}

export async function listAdminEmailsFromCloud(): Promise<AdminEmailRecord[]> {
  const path = 'adminEmails';
  try {
    const snap = await getDocs(
      query(collection(db, 'adminEmails'), where('active', '==', true), limit(50))
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        email: String(data.email || ''),
        addedBy: String(data.addedBy || ''),
        active: Boolean(data.active),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addAdminEmailToCloud(targetEmail: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email || !user.emailVerified) {
    throw new Error('กรุณาเข้าสู่ระบบด้วยบัญชีผู้ดูแลระบบ');
  }
  const cleanEmail = targetEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 120) {
    throw new Error('รูปแบบอีเมลไม่ถูกต้อง');
  }
  const docId = normalizeEmailDocId(cleanEmail);
  const path = `adminEmails/${docId}`;
  try {
    await setDoc(doc(db, 'adminEmails', docId), {
      email: cleanEmail,
      addedBy: clampStr(user.email.trim().toLowerCase(), 120),
      active: true,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeAdminEmailFromCloud(docId: string): Promise<void> {
  const path = `adminEmails/${docId}`;
  try {
    await deleteDoc(doc(db, 'adminEmails', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export type { Timestamp };
