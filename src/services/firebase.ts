import { initializeApp, type FirebaseApp } from 'firebase/app';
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
  type Auth,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  limit,
  serverTimestamp,
  writeBatch,
  type DocumentData,
  type Firestore,
  type QueryDocumentSnapshot,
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
  DEFAULT_STUDENT_NAME,
  formatThaiDateTime,
  get21DayStats,
  getLocalDateKey,
  getUnlockedStage,
  is21DayCycleComplete,
  isDefaultPlaceholderName,
  isGmailAddress,
  isUniversityEmail,
  mergeWithDefaultState,
  normalizeWeeklyQuestWeeks,
} from '../utils/helpers';
import { classifyStressTier, STRESS_TIER_META } from '../utils/stressSegmentation';

function createResilientFirestore(targetApp: FirebaseApp, dbId?: string): Firestore {
  try {
    return dbId
      ? initializeFirestore(targetApp, { experimentalAutoDetectLongPolling: true }, dbId)
      : initializeFirestore(targetApp, { experimentalAutoDetectLongPolling: true });
  } catch {
    return dbId ? getFirestore(targetApp, dbId) : getFirestore(targetApp);
  }
}

// Primary Firebase App: strictly for regular application users (university email accounts)
const app = initializeApp(firebaseConfig);
const USER_NAMED_DB_ID = 'ai-studio-remixremixremixu-624cadad-1cfa-424a-bdb7-859fde40b65e';
const configuredDbId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId || USER_NAMED_DB_ID;
export const db = createResilientFirestore(app, configuredDbId);
// Explicitly avoid loading popup/redirect cross-origin iframe at startup so iPhone Safari & Chrome never block cookies for visitors;
// browserPopupRedirectResolver is passed directly to signInWithPopup when interactive sign-in is triggered.
export const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence],
  popupRedirectResolver: browserPopupRedirectResolver,
});

// Lazy-initialized Secondary Firebase App: strictly for backoffice / Google Sheets admin portal (/admin)
let _adminServices: {
  adminApp: FirebaseApp;
  adminDb: Firestore;
  adminDefaultFallbackDb: Firestore | null;
  adminAuth: Auth;
} | null = null;

function getAdminServices() {
  if (!_adminServices) {
    const adminApp = initializeApp(firebaseConfig, 'bhj-admin-backoffice');
    const adminDb = createResilientFirestore(adminApp, configuredDbId);
    const adminDefaultFallbackDb =
      configuredDbId !== '(default)' ? createResilientFirestore(adminApp) : null;
    const adminAuth = initializeAuth(adminApp, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
    _adminServices = { adminApp, adminDb, adminDefaultFallbackDb, adminAuth };
  }
  return _adminServices;
}

// Lazy-initialized Third Firebase App: strictly for legacy linked Gmail Sync (only instantiated if used)
let _syncServices: {
  syncApp: FirebaseApp;
  syncDb: Firestore;
  syncAuth: Auth;
} | null = null;

function getSyncServices() {
  if (!_syncServices) {
    const syncApp = initializeApp(firebaseConfig, 'bhj-gmail-sync');
    const syncDb = createResilientFirestore(syncApp, configuredDbId);
    const syncAuth = initializeAuth(syncApp, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
    _syncServices = { syncApp, syncDb, syncAuth };
  }
  return _syncServices;
}

export const WORKSPACE_SHEETS_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
] as const;

export const PRIMARY_ADMIN_EMAILS = [
  '15032549molly@gmail.com',
  'manuschaitawalai@gmail.com',
] as const;

// Strictly in-memory OAuth access token storage (never persisted in localStorage/sessionStorage)
let memorySheetsAccessToken = '';
let memorySheetsTokenExpiresAt = 0;

export function getWorkspaceSheetsAccessToken(): string {
  if (!memorySheetsAccessToken) return '';
  if (Date.now() >= memorySheetsTokenExpiresAt - 30_000) {
    memorySheetsAccessToken = '';
    memorySheetsTokenExpiresAt = 0;
    return '';
  }
  return memorySheetsAccessToken;
}

export function clearWorkspaceSheetsAccessToken(): void {
  memorySheetsAccessToken = '';
  memorySheetsTokenExpiresAt = 0;
}

function storeMemoryWorkspaceToken(token: string | undefined): boolean {
  if (!token) return false;
  memorySheetsAccessToken = token;
  memorySheetsTokenExpiresAt = Date.now() + 55 * 60 * 1000;
  return true;
}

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
  path: string | null,
  targetAuth = auth
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: targetAuth.currentUser?.uid,
      email: targetAuth.currentUser?.email,
      emailVerified: targetAuth.currentUser?.emailVerified,
      isAnonymous: targetAuth.currentUser?.isAnonymous,
      tenantId: targetAuth.currentUser?.tenantId,
      providerInfo:
        targetAuth.currentUser?.providerData?.map((provider) => ({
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

export function isAppEmailUser(user: User | null): boolean {
  if (!user || !user.email) return false;
  const usesPassword = user.providerData.some((pd) => pd.providerId === 'password');
  return usesPassword && isUniversityEmail(user.email);
}

// Primary auth listener for regular application users only (university email + password)
export function subscribeAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (user && !isAppEmailUser(user)) {
      // Never allow non-university or Google/admin sessions inside the main application auth instance
      void fbSignOut(auth).catch(() => {});
      callback(null);
      return;
    }
    callback(user);
  });
}

// Isolated auth listener for /admin portal only
export function subscribeAdminAuth(callback: (user: User | null) => void): () => void {
  const { adminAuth } = getAdminServices();
  return onAuthStateChanged(adminAuth, (user) => {
    if (!user) {
      clearWorkspaceSheetsAccessToken();
    }
    callback(user);
  });
}

export async function signInAdminWithGoogle(): Promise<{ user: User; hasSheetsAccess: boolean }> {
  const { adminAuth } = getAdminServices();
  const provider = new GoogleAuthProvider();
  WORKSPACE_SHEETS_SCOPES.forEach((scope) => provider.addScope(scope));
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(adminAuth, provider, browserPopupRedirectResolver);
  const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
  const hasSheetsAccess = storeMemoryWorkspaceToken(oauthCred?.accessToken);
  return { user: cred.user, hasSheetsAccess };
}

export async function authorizeWorkspaceSheetsAccess(): Promise<string> {
  const { adminAuth } = getAdminServices();
  const provider = new GoogleAuthProvider();
  WORKSPACE_SHEETS_SCOPES.forEach((scope) => provider.addScope(scope));
  const loginHint = adminAuth.currentUser?.email;
  provider.setCustomParameters({
    prompt: 'consent select_account',
    ...(loginHint ? { login_hint: loginHint } : {}),
  });
  const cred = await signInWithPopup(adminAuth, provider, browserPopupRedirectResolver);
  const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
  const token = oauthCred?.accessToken || '';
  if (!token) {
    throw new Error('ไม่ได้รับสิทธิ์ Google Sheets / Google Drive Access Token กรุณากดอนุญาตอีกครั้งค่ะ');
  }
  storeMemoryWorkspaceToken(token);
  return token;
}

export async function registerWithEmailFirebase(
  email: string,
  password: string,
  displayName: string
): Promise<{ user: User; verificationSent: boolean }> {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  if (displayName.trim()) {
    void updateProfile(cred.user, { displayName: displayName.trim() }).catch(() => {});
  }
  void sendEmailVerification(cred.user).catch(() => {});
  return { user: cred.user, verificationSent: true };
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
  await fbSignOut(auth);
}

export async function signOutAdminFirebase(): Promise<void> {
  clearWorkspaceSheetsAccessToken();
  if (!_adminServices) return;
  await fbSignOut(_adminServices.adminAuth);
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

export function detectClientDeviceSummary(): {
  deviceType: string;
  browserType: string;
  userAgentSummary: string;
} {
  if (typeof navigator === 'undefined') {
    return {
      deviceType: 'คอมพิวเตอร์ (Desktop)',
      browserType: 'Other',
      userAgentSummary: 'Unknown',
    };
  }
  const ua = navigator.userAgent || '';
  const isTablet = /iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua));
  const isMobile = !isTablet && /iPhone|iPod|Android.*Mobile|Windows Phone|BlackBerry/i.test(ua);
  const deviceType = isTablet
    ? 'แท็บเล็ต (Tablet)'
    : isMobile
      ? 'มือถือ (Mobile)'
      : 'คอมพิวเตอร์ (Desktop)';

  let browserType = 'Other';
  if (/Line\//i.test(ua)) browserType = 'LINE In-App';
  else if (/Edg\//i.test(ua)) browserType = 'Edge';
  else if (/Firefox\//i.test(ua)) browserType = 'Firefox';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browserType = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browserType = 'Safari';

  let osLabel = 'Desktop';
  if (/iPhone/i.test(ua)) osLabel = 'iPhone';
  else if (/iPad/i.test(ua)) osLabel = 'iPad';
  else if (/Android/i.test(ua)) osLabel = 'Android';
  else if (/Mac OS X/i.test(ua)) osLabel = 'macOS';
  else if (/Windows/i.test(ua)) osLabel = 'Windows';

  return {
    deviceType,
    browserType,
    userAgentSummary: clampStr(`${osLabel} • ${browserType}`, 120),
  };
}

export async function ensureCloudUserProfile(uid: string, state: AppState): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const userPath = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  const normalizedEmail = clampStr(
    (auth.currentUser.email || state.student.username || '').trim().toLowerCase(),
    120
  );

  const authProvider = 'email';

  const latestStress = state.stressPost || state.stressPre;
  const lastTier: '' | StressTier = latestStress?.tier || '';

  const derivedName =
    clampStr(
      (!isDefaultPlaceholderName(state.student.name) ? state.student.name : '') ||
        (normalizedEmail ? normalizedEmail.split('@')[0] : DEFAULT_STUDENT_NAME),
      120
    ) || DEFAULT_STUDENT_NAME;

  const deviceSummary = detectClientDeviceSummary();
  const moodCount = state.moodHistory.length;
  const latestMood = state.moodHistory[0];
  const moodAvgScore =
    moodCount > 0
      ? Number(
          (
            state.moodHistory.reduce((acc, m) => acc + Number(m.score || 0), 0) / moodCount
          ).toFixed(2)
        )
      : 0;

  const hasPre = Boolean(state.stressPre);
  const hasPost = Boolean(state.stressPost);
  const stressDiff =
    state.stressPre && state.stressPost
      ? clampNum(state.stressPre.score - state.stressPost.score, -40, 40)
      : 0;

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
    authProvider: clampStr(authProvider, 20),
    deviceType: clampStr(deviceSummary.deviceType, 40),
    browserType: clampStr(deviceSummary.browserType, 40),
    userAgentSummary: clampStr(deviceSummary.userAgentSummary, 120),
    dailyPreTestDateKey: clampStr(state.dailyPreTestDateKey, 20),
    latestMoodLabel: clampStr(latestMood?.label || '', 60),
    latestMoodScore: clampNum(latestMood?.score ?? 0, 0, 5),
    latestMoodAt: clampNum(latestMood?.timestamp ?? 0, 0, Number.MAX_SAFE_INTEGER),
    moodCount: clampNum(moodCount, 0, 10000),
    moodAvgScore: clampNum(moodAvgScore, 0, 5),
    preStressScore: hasPre ? clampNum(state.stressPre?.score, -1, 40) : -1,
    preStressTier: clampStr(state.stressPre?.tier || '', 20),
    preStressAt: clampNum(state.stressPre?.timestamp ?? 0, 0, Number.MAX_SAFE_INTEGER),
    postStressScore: hasPost ? clampNum(state.stressPost?.score, -1, 40) : -1,
    postStressTier: clampStr(state.stressPost?.tier || '', 20),
    postStressAt: clampNum(state.stressPost?.timestamp ?? 0, 0, Number.MAX_SAFE_INTEGER),
    stressDiff,
    a2PreTotal: clampNum(state.assessment2.pre?.total ?? 0, 0, 100),
    a2PostTotal: clampNum(state.assessment2.post?.total ?? 0, 0, 100),
    a3Total: clampNum(state.assessment3?.total ?? 0, 0, 100),
    researchTotal: clampNum(state.lastResearchAssessment?.total ?? 0, 0, 100),
    lastActiveAt: Date.now(),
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

  const resolvedEmail = String(p.email || auth.currentUser.email || '');
  const savedCloudName = String(p.name || '').trim();
  const resolvedDisplayName = !isDefaultPlaceholderName(savedCloudName)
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
    authProvider: 'email',
    emailVerified: Boolean(auth.currentUser.emailVerified),
  };
  state.pdpaConsent = {
    accepted: Boolean(p.pdpaAccepted),
    acceptedAt: Number(p.pdpaAcceptedAt || 0),
    version: String(p.pdpaVersion || '1.0'),
  };
  state.userNeeds = Array.isArray(p.userNeeds) ? p.userNeeds.map(String) : [];
  state.dailyPreTestDateKey = String(p.dailyPreTestDateKey || '');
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
  try {
    await clearCloudUserData(uid);
  } catch (err) {
    console.warn('Failed clearing subcollections:', err);
  }
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (err) {
    console.warn('Failed deleting user doc:', err);
  }
  if (auth.currentUser) {
    try {
      await deleteUser(auth.currentUser);
    } catch {
      await fbSignOut(auth);
    }
  }
}

// ==========================================
// ADMIN & ANALYTICS CLOUD FUNCTIONS
// ==========================================

export function toAdminEmailDocId(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
}

export async function checkIsAuthorizedAdmin(user: User | null): Promise<boolean> {
  if (!user || !user.email || !user.emailVerified) return false;
  const lower = user.email.trim().toLowerCase();
  if ((PRIMARY_ADMIN_EMAILS as readonly string[]).includes(lower)) {
    return true;
  }
  try {
    const { adminDb } = getAdminServices();
    const snap = await getDoc(doc(adminDb, 'adminEmails', toAdminEmailDocId(lower)));
    return snap.exists() && snap.data()?.active === true;
  } catch {
    return false;
  }
}

export interface PublicAnalyticsConfig {
  appsScriptUrl: string;
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
  updatedByEmail: string;
  updatedAtMs: number;
}

export async function loadPublicAnalyticsConfig(): Promise<PublicAnalyticsConfig | null> {
  try {
    const { adminDb } = getAdminServices();
    const snap = await getDoc(doc(adminDb, 'analyticsConfig', 'public'));
    if (!snap.exists()) return null;
    const d = snap.data();
    const updatedAtTs = d.updatedAt as Timestamp | undefined;
    return {
      appsScriptUrl: String(d.appsScriptUrl || ''),
      spreadsheetId: String(d.spreadsheetId || ''),
      spreadsheetUrl: String(d.spreadsheetUrl || ''),
      spreadsheetTitle: String(d.spreadsheetTitle || ''),
      updatedByEmail: String(d.updatedByEmail || ''),
      updatedAtMs: updatedAtTs?.toMillis ? updatedAtTs.toMillis() : 0,
    };
  } catch {
    return null;
  }
}

export async function savePublicAnalyticsConfig(input: {
  appsScriptUrl?: string;
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
}): Promise<void> {
  const { adminAuth, adminDb } = getAdminServices();
  if (!adminAuth.currentUser?.email) {
    throw new Error('กรุณาเข้าสู่ระบบผู้ดูแลก่อนบันทึกการตั้งค่าค่ะ');
  }
  const cleanId = clampStr(input.spreadsheetId.trim(), 120);
  const cleanUrl = clampStr(input.spreadsheetUrl.trim(), 300);
  if (!cleanUrl && !input.appsScriptUrl) {
    throw new Error('กรุณาระบุลิงก์ Google Sheets ค่ะ');
  }
  await setDoc(doc(adminDb, 'analyticsConfig', 'public'), {
    appsScriptUrl: clampStr(input.appsScriptUrl || '', 300),
    spreadsheetId: cleanId,
    spreadsheetUrl: cleanUrl,
    spreadsheetTitle: clampStr(input.spreadsheetTitle || 'Buddy Heal Jai - Backoffice Analytics', 160),
    updatedByEmail: clampStr(adminAuth.currentUser.email.toLowerCase(), 120),
    updatedAt: serverTimestamp(),
  });
}

export interface AdminEmailRecord {
  id: string;
  email: string;
  addedBy: string;
  active: boolean;
  createdAtMs: number;
}

export async function listAdminEmailsFromCloud(): Promise<AdminEmailRecord[]> {
  const { adminDb } = getAdminServices();
  const q = query(collection(adminDb, 'adminEmails'), where('active', '==', true), limit(50));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => {
      const data = d.data();
      const ts = data.createdAt as Timestamp | undefined;
      return {
        id: d.id,
        email: String(data.email || ''),
        addedBy: String(data.addedBy || ''),
        active: Boolean(data.active),
        createdAtMs: ts?.toMillis ? ts.toMillis() : 0,
      };
    })
    .sort((a, b) => a.email.localeCompare(b.email));
}

export async function addAdminEmailToCloud(email: string): Promise<void> {
  const { adminAuth, adminDb } = getAdminServices();
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) || clean.length < 5 || clean.length > 120) {
    throw new Error('รูปแบบอีเมลไม่ถูกต้อง');
  }
  if (!adminAuth.currentUser?.email) {
    throw new Error('กรุณาเข้าสู่ระบบผู้ดูแลก่อนค่ะ');
  }
  const docId = toAdminEmailDocId(clean);
  await setDoc(doc(adminDb, 'adminEmails', docId), {
    email: clean,
    addedBy: clampStr(adminAuth.currentUser.email.toLowerCase(), 120),
    active: true,
    createdAt: serverTimestamp(),
  });
}

export async function removeAdminEmailFromCloud(emailDocId: string): Promise<void> {
  const { adminDb } = getAdminServices();
  await deleteDoc(doc(adminDb, 'adminEmails', sanitizeDocId(emailDocId)));
}

export interface AnonStatsEventInput {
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
}

export interface AnonStatsEventRecord extends AnonStatsEventInput {
  id: string;
  syncedToSheets: boolean;
  createdAtMs: number;
}

export type AppUserStatEventKind =
  | 'profile'
  | 'mood'
  | 'stress_pre'
  | 'stress_post'
  | 'assessment'
  | 'feedback';

export async function syncAppUserStatsToCloud(
  state: AppState,
  eventKind: AppUserStatEventKind = 'profile',
  extra?: {
    mood?: MoodEntry;
    feedback?: UserTestFeedback;
  }
): Promise<void> {
  if (!state.student.loggedIn) return;
  const normalizedEmail = clampStr(state.student.username.trim().toLowerCase(), 120);
  if (!isUniversityEmail(normalizedEmail) || normalizedEmail.length < 11) return;

  const userKey = sanitizeDocId(`u_${normalizedEmail}`);
  const statId = `stat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `appUserStats/${statId}`;

  const derivedName =
    clampStr(
      (!isDefaultPlaceholderName(state.student.name) ? state.student.name : '') ||
        normalizedEmail.split('@')[0] ||
        'student',
      120
    ) || 'student';

  const latestStress = state.stressPost || state.stressPre;
  const rawLastTier = String(latestStress?.tier || '').trim();
  const lastTier: '' | StressTier =
    rawLastTier === 'normal' || rawLastTier === 'moderate' || rawLastTier === 'high'
      ? rawLastTier
      : '';
  const deviceSummary = detectClientDeviceSummary();
  const moodCount = clampNum(state.moodHistory.length, 0, 10000);
  const latestMood = extra?.mood || state.moodHistory[0];
  const moodAvgScore =
    moodCount > 0
      ? Number(
          (
            state.moodHistory.reduce((acc, m) => acc + Number(m.score || 0), 0) / moodCount
          ).toFixed(2)
        )
      : 0;

  const hasPre = Boolean(state.stressPre);
  const hasPost = Boolean(state.stressPost);
  const stressDiff =
    state.stressPre && state.stressPost
      ? clampNum(state.stressPre.score - state.stressPost.score, -40, 40)
      : 0;
  const { completedCount, skippedCount } = get21DayStats(state.challenge21);
  const latestFb = extra?.feedback || state.testFeedbacks[0];
  const normalizedCompletedGames = Array.from(
    new Set(
      (state.mindQuest.completedGames || [])
        .map((n) => Math.trunc(Number(n)))
        .filter((n) => Number.isFinite(n) && n >= 1 && n <= 6)
    )
  ).slice(0, 6);

  try {
    await setDoc(doc(db, 'appUserStats', statId), {
      userKey,
      email: normalizedEmail,
      name: derivedName,
      eventKind,
      pdpaAccepted: Boolean(state.pdpaConsent?.accepted),
      pdpaAcceptedAt: clampNum(state.pdpaConsent?.acceptedAt || 0, 0, Number.MAX_SAFE_INTEGER),
      pdpaVersion: clampStr(state.pdpaConsent?.version || '1.0', 20),
      userNeeds: (state.userNeeds || [])
        .slice(0, 6)
        .map((n) => clampStr(n, 40))
        .filter(Boolean),
      lastStressTier: lastTier,
      points: clampNum(state.points, 0, 1000000),
      healingActivities: clampNum(state.healingActivities, 0, 100000),
      mindQuestCompletedGames: normalizedCompletedGames,
      mindQuestUnlockedStage: getUnlockedStage(normalizedCompletedGames),
      mindQuestPuthoCycles: clampNum(state.mindQuest.puthoCycles, 0, 10000),
      mindQuestScore: clampNum(state.mindQuest.score, 0, 1000000),
      challenge21CompletedCount: clampNum(completedCount, 0, 21),
      challenge21SkippedCount: clampNum(skippedCount, 0, 21),
      weeklyQuestWeeks: normalizeWeeklyQuestWeeks(state.challenge21.weeklyQuestWeeks),
      unlockedCert: Boolean(state.challenge21.unlockedCert),
      preferredMethod: clampStr(state.preferredMethod, 160),
      deviceType: clampStr(deviceSummary.deviceType, 40),
      browserType: clampStr(deviceSummary.browserType, 40),
      userAgentSummary: clampStr(deviceSummary.userAgentSummary, 120),
      dailyPreTestDateKey: clampStr(state.dailyPreTestDateKey, 20),
      latestMoodKey: clampStr(latestMood?.moodKey || '', 24),
      latestMoodEmoji: clampStr(latestMood?.emoji || '', 16),
      latestMoodLabel: clampStr(latestMood?.label || '', 60),
      latestMoodScore: clampNum(latestMood?.score ?? 0, 0, 5),
      latestMoodNote: clampStr(latestMood?.note || '', 1000),
      latestMoodAt: clampNum(latestMood?.timestamp ?? 0, 0, Number.MAX_SAFE_INTEGER),
      moodCount: clampNum(moodCount, 0, 10000),
      moodAvgScore: clampNum(moodAvgScore, 0, 5),
      preStressScore: hasPre ? clampNum(state.stressPre?.score, -1, 40) : -1,
      preStressTier: clampStr(state.stressPre?.tier || '', 20),
      preStressSafety: clampNum(state.stressPre?.safety ?? 0, 0, 2),
      preStressAt: clampNum(state.stressPre?.timestamp ?? 0, 0, Number.MAX_SAFE_INTEGER),
      postStressScore: hasPost ? clampNum(state.stressPost?.score, -1, 40) : -1,
      postStressTier: clampStr(state.stressPost?.tier || '', 20),
      postStressSafety: clampNum(state.stressPost?.safety ?? 0, 0, 2),
      postStressAt: clampNum(state.stressPost?.timestamp ?? 0, 0, Number.MAX_SAFE_INTEGER),
      stressDiff,
      a2PreTotal: clampNum(state.assessment2.pre?.total ?? 0, 0, 100),
      a2PostTotal: clampNum(state.assessment2.post?.total ?? 0, 0, 100),
      a3Total: clampNum(state.assessment3?.total ?? 0, 0, 100),
      researchTotal: clampNum(state.lastResearchAssessment?.total ?? 0, 0, 100),
      latestFeedbackRole: clampStr(latestFb?.testerRole || '', 80),
      latestFeedbackScore: clampNum(latestFb?.usabilityScore ?? 0, 0, 5),
      latestFeedbackIssue: clampStr(latestFb?.issueType || '', 40),
      latestFeedbackComment: clampStr(latestFb?.comment || '', 1500),
      lastActiveAt: Date.now(),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

async function sha256Hex(raw: string): Promise<string> {
  const bytes = new TextEncoder().encode(raw);
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const digest = await window.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic 64-char hex fallback if subtle crypto is unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[i] + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part = ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0'));
  return (part + part + part + part).slice(0, 64);
}

export interface RegisteredAppAccountRecord {
  accountHash: string;
  usernameHash: string;
  displayName: string;
  passwordVerifier: string;
}

export type AppAccountLookupResult =
  | { status: 'found'; record: RegisteredAppAccountRecord }
  | { status: 'not_found' }
  | { status: 'unavailable' };

export async function checkRegisteredAppAccountInCloud(
  email: string
): Promise<AppAccountLookupResult> {
  const cleanEmail = email.trim().toLowerCase();
  if (!isUniversityEmail(cleanEmail)) return { status: 'not_found' };
  const accountHash = await sha256Hex(`bhj_acct_${cleanEmail}`);
  const path = `appAccounts/${accountHash}`;
  try {
    const snap = await getDoc(doc(db, 'appAccounts', accountHash));
    if (!snap.exists()) return { status: 'not_found' };
    const d = snap.data();
    return {
      status: 'found',
      record: {
        accountHash: String(d.accountHash || accountHash),
        usernameHash: String(d.usernameHash || ''),
        displayName: String(d.displayName || ''),
        passwordVerifier: String(d.passwordVerifier || ''),
      },
    };
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.GET, path);
    }
    return { status: 'unavailable' };
  }
}

export async function getRegisteredAppAccountInCloud(
  email: string
): Promise<RegisteredAppAccountRecord | null> {
  const res = await checkRegisteredAppAccountInCloud(email);
  return res.status === 'found' ? res.record : null;
}

export async function registerAppAccountInCloud(input: {
  email: string;
  username: string;
  password: string;
}): Promise<void> {
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanUsername = input.username.trim();
  if (!isUniversityEmail(cleanEmail)) {
    throw new Error('INVALID_EMAIL_DOMAIN');
  }
  if (cleanUsername.length < 3 || cleanUsername.length > 40) {
    throw new Error('INVALID_USERNAME_LENGTH');
  }
  if (!input.password || input.password.length < 6) {
    throw new Error('INVALID_PASSWORD_LENGTH');
  }

  const [accountHash, usernameHash, passwordVerifier] = await Promise.all([
    sha256Hex(`bhj_acct_${cleanEmail}`),
    sha256Hex(`bhj_uname_${cleanUsername.toLowerCase()}`),
    sha256Hex(`bhj_pwd_${cleanEmail}:${input.password}`),
  ]);

  const [existingAcct, existingUname] = await Promise.all([
    getDoc(doc(db, 'appAccounts', accountHash)).catch((error) => {
      if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
        handleFirestoreError(error, OperationType.GET, `appAccounts/${accountHash}`);
      }
      throw error;
    }),
    getDoc(doc(db, 'appUsernames', usernameHash)).catch((error) => {
      if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
        handleFirestoreError(error, OperationType.GET, `appUsernames/${usernameHash}`);
      }
      throw error;
    }),
  ]);

  if (existingAcct.exists()) {
    throw new Error('EMAIL_ALREADY_REGISTERED');
  }
  if (existingUname.exists()) {
    throw new Error('USERNAME_ALREADY_TAKEN');
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'appUsernames', usernameHash), {
    usernameHash,
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'appAccounts', accountHash), {
    accountHash,
    usernameHash,
    displayName: cleanUsername,
    passwordVerifier,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `appAccounts/${accountHash}`);
  }
}

export async function verifyAppAccountLoginInCloud(
  email: string,
  password: string
): Promise<
  | { status: 'ok'; displayName: string }
  | { status: 'not_found' }
  | { status: 'wrong_password' }
  | { status: 'unavailable' }
> {
  const cleanEmail = email.trim().toLowerCase();
  const lookup = await checkRegisteredAppAccountInCloud(cleanEmail);
  if (lookup.status === 'unavailable') {
    return { status: 'unavailable' };
  }
  if (lookup.status === 'not_found') {
    return { status: 'not_found' };
  }
  const rec = lookup.record;
  if (!rec.displayName || rec.displayName.trim().length < 3 || isDefaultPlaceholderName(rec.displayName)) {
    return { status: 'not_found' };
  }
  const verifier = await sha256Hex(`bhj_pwd_${cleanEmail}:${password}`);
  if (rec.passwordVerifier !== verifier) {
    return { status: 'wrong_password' };
  }
  return { status: 'ok', displayName: rec.displayName.trim() };
}

function serializeAppStateForCloudSync(state: AppState): string {
  const safeState: AppState = {
    ...state,
    student: {
      ...state.student,
      loggedIn: true,
      studentId: '',
      year: '',
      ward: '',
    },
  };
  let json = JSON.stringify(safeState);
  if (json.length <= 118000) return json;
  const trimmed: AppState = {
    ...safeState,
    moodHistory: safeState.moodHistory.slice(0, 60),
    stressHistory: safeState.stressHistory.slice(0, 40),
    journalEntries: safeState.journalEntries.slice(0, 30),
    favoriteAffirmations: safeState.favoriteAffirmations.slice(0, 40),
    referralRequests: safeState.referralRequests.slice(0, 20),
    testFeedbacks: safeState.testFeedbacks.slice(0, 20),
  };
  json = JSON.stringify(trimmed);
  return json.slice(0, 118000);
}

const BACKUP_SESSION_KEY = 'bhj_acct_backup_ctx_v1';

interface ActiveAccountBackupContext {
  accountHash: string;
  backupKey: string;
}

let inMemoryBackupCtx: ActiveAccountBackupContext | null = null;

async function deriveAccountBackupCredentials(
  email: string,
  password: string
): Promise<ActiveAccountBackupContext> {
  const cleanEmail = email.trim().toLowerCase();
  const [accountHash, passwordVerifier] = await Promise.all([
    sha256Hex(`bhj_acct_${cleanEmail}`),
    sha256Hex(`bhj_pwd_${cleanEmail}:${password}`),
  ]);
  const backupKey = await sha256Hex(`bhj_backup_${accountHash}:${passwordVerifier}`);
  return { accountHash, backupKey };
}

export async function setActiveAccountBackupSession(
  email: string,
  password: string
): Promise<ActiveAccountBackupContext | null> {
  const cleanEmail = email.trim().toLowerCase();
  if (!isUniversityEmail(cleanEmail) || !password) return null;
  const ctx = await deriveAccountBackupCredentials(cleanEmail, password);
  inMemoryBackupCtx = ctx;
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(BACKUP_SESSION_KEY, JSON.stringify(ctx));
    }
  } catch {
    // Ignore storage quota errors
  }
  return ctx;
}

export function clearActiveAccountBackupSession(): void {
  inMemoryBackupCtx = null;
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(BACKUP_SESSION_KEY);
    }
  } catch {
    // Ignore
  }
}

export function getActiveAccountBackupSession(): ActiveAccountBackupContext | null {
  if (inMemoryBackupCtx) return inMemoryBackupCtx;
  try {
    if (typeof window !== 'undefined') {
      const raw = window.localStorage.getItem(BACKUP_SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ActiveAccountBackupContext>;
        if (
          typeof parsed.accountHash === 'string' &&
          /^[a-f0-9]{64}$/.test(parsed.accountHash) &&
          typeof parsed.backupKey === 'string' &&
          /^[a-f0-9]{64}$/.test(parsed.backupKey)
        ) {
          inMemoryBackupCtx = {
            accountHash: parsed.accountHash,
            backupKey: parsed.backupKey,
          };
          return inMemoryBackupCtx;
        }
      }
    }
  } catch {
    // Ignore
  }
  return null;
}

export async function loadAppAccountBackupFromCloud(
  email: string,
  password: string
): Promise<AppState | null> {
  const cleanEmail = email.trim().toLowerCase();
  if (!isUniversityEmail(cleanEmail) || !password) return null;
  const ctx = await setActiveAccountBackupSession(cleanEmail, password);
  if (!ctx) return null;
  return loadAppAccountBackupByContext(ctx);
}

export async function loadActiveAccountBackupFromCloud(
  expectedEmail: string
): Promise<AppState | null> {
  const cleanEmail = expectedEmail.trim().toLowerCase();
  if (!isUniversityEmail(cleanEmail)) return null;
  const ctx = getActiveAccountBackupSession();
  if (!ctx) return null;
  const expectedHash = await sha256Hex(`bhj_acct_${cleanEmail}`);
  if (ctx.accountHash !== expectedHash) return null;
  return loadAppAccountBackupByContext(ctx);
}

async function loadAppAccountBackupByContext(
  ctx: ActiveAccountBackupContext
): Promise<AppState | null> {
  try {
    const snap = await getDoc(doc(db, 'appAccountBackups', ctx.backupKey));
    if (!snap.exists()) return null;
    const d = snap.data();
    const rawJson = String(d.stateJson || '{}');
    const parsed = JSON.parse(rawJson) as Partial<AppState>;
    const restored = mergeWithDefaultState(parsed);
    const displayName = String(d.displayName || '').trim();
    if (displayName.length >= 3 && !isDefaultPlaceholderName(displayName)) {
      restored.student.name = displayName;
    }
    return restored;
  } catch {
    return null;
  }
}

export async function verifyAndLoadAppAccountInCloud(
  email: string,
  password: string
): Promise<
  | { status: 'ok'; displayName: string; backupState: AppState | null }
  | { status: 'not_found' }
  | { status: 'wrong_password' }
  | { status: 'unavailable' }
> {
  const cleanEmail = email.trim().toLowerCase();
  if (!isUniversityEmail(cleanEmail)) return { status: 'not_found' };

  const [accountHash, passwordVerifier] = await Promise.all([
    sha256Hex(`bhj_acct_${cleanEmail}`),
    sha256Hex(`bhj_pwd_${cleanEmail}:${password}`),
  ]);
  const backupKey = await sha256Hex(`bhj_backup_${accountHash}:${passwordVerifier}`);
  const acctPath = `appAccounts/${accountHash}`;

  let accountSnap;
  let backupSnap: Awaited<ReturnType<typeof getDoc>> | null = null;
  try {
    const [aSnap, bSnap] = await Promise.all([
      getDoc(doc(db, 'appAccounts', accountHash)),
      getDoc(doc(db, 'appAccountBackups', backupKey)).catch(() => null),
    ]);
    accountSnap = aSnap;
    backupSnap = bSnap;
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.GET, acctPath);
    }
    return { status: 'unavailable' };
  }

  if (!accountSnap.exists()) {
    return { status: 'not_found' };
  }
  const d = accountSnap.data();
  const displayName = String(d.displayName || '').trim();
  if (displayName.length < 3 || isDefaultPlaceholderName(displayName)) {
    return { status: 'not_found' };
  }
  if (String(d.passwordVerifier || '') !== passwordVerifier) {
    return { status: 'wrong_password' };
  }

  const ctx: ActiveAccountBackupContext = { accountHash, backupKey };
  inMemoryBackupCtx = ctx;
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(BACKUP_SESSION_KEY, JSON.stringify(ctx));
    }
  } catch {
    // Ignore storage quota errors
  }

  let backupState: AppState | null = null;
  if (backupSnap && backupSnap.exists()) {
    try {
      const bd = backupSnap.data() as DocumentData;
      const parsed = JSON.parse(String(bd.stateJson || '{}')) as Partial<AppState>;
      backupState = mergeWithDefaultState(parsed);
      backupState.student.name = displayName;
    } catch {
      backupState = null;
    }
  }

  return { status: 'ok', displayName, backupState };
}

export async function pushAppAccountBackupToCloud(
  state: AppState,
  credentials?: { email: string; password: string }
): Promise<boolean> {
  const cleanEmail = (credentials?.email || state.student.username || '').trim().toLowerCase();
  if (!state.student.loggedIn || !isUniversityEmail(cleanEmail)) {
    return false;
  }

  let ctx: ActiveAccountBackupContext | null = null;
  if (credentials?.password) {
    ctx = await setActiveAccountBackupSession(cleanEmail, credentials.password);
  } else {
    const existingCtx = getActiveAccountBackupSession();
    if (existingCtx) {
      const expectedHash = await sha256Hex(`bhj_acct_${cleanEmail}`);
      if (existingCtx.accountHash === expectedHash) {
        ctx = existingCtx;
      }
    }
  }
  if (!ctx) return false;

  const displayName = clampStr(
    !isDefaultPlaceholderName(state.student.name) ? state.student.name : cleanEmail.split('@')[0],
    40
  );
  if (displayName.length < 3) return false;

  const stateJson = serializeAppStateForCloudSync(state);
  const backupRef = doc(db, 'appAccountBackups', ctx.backupKey);
  try {
    const existingSnap = await getDoc(backupRef).catch(() => null);
    if (existingSnap?.exists()) {
      await updateDoc(backupRef, {
        displayName,
        stateJson,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(backupRef, {
        backupKey: ctx.backupKey,
        accountHash: ctx.accountHash,
        displayName,
        stateJson,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch (err) {
    console.warn('Could not sync cross-device account backup:', err);
    return false;
  }
}

export async function signOutGmailSyncFirebase(): Promise<void> {
  if (!_syncServices) return;
  await fbSignOut(_syncServices.syncAuth).catch(() => {});
}

export async function checkLinkedGmailExistsInCloud(
  gmail: string
): Promise<{ exists: boolean; displayName: string; accountHash: string; googleUid: string }> {
  const cleanGmail = gmail.trim().toLowerCase();
  if (!cleanGmail || (!isGmailAddress(cleanGmail) && !cleanGmail.includes('@'))) {
    return { exists: false, displayName: '', accountHash: '', googleUid: '' };
  }
  const gmailHash = await sha256Hex(`bhj_gmail_${cleanGmail}`);
  try {
    const snap = await getDoc(doc(db, 'appGmailLinks', gmailHash));
    if (!snap.exists()) {
      return { exists: false, displayName: '', accountHash: '', googleUid: '' };
    }
    const d = snap.data();
    return {
      exists: true,
      displayName: String(d.displayName || ''),
      accountHash: String(d.accountHash || ''),
      googleUid: String(d.googleUid || ''),
    };
  } catch {
    return { exists: false, displayName: '', accountHash: '', googleUid: '' };
  }
}

export async function linkAndSyncGmailForAppAccount(
  state: AppState,
  preferredGmailHint?: string
): Promise<{ linkedGmail: string; lastGmailSyncAt: number; syncedState: AppState }> {
  const { syncAuth, syncDb } = getSyncServices();
  const cleanBcnEmail = state.student.username.trim().toLowerCase();
  if (!state.student.loggedIn || !isUniversityEmail(cleanBcnEmail)) {
    throw new Error('REQUIRES_BCN_ACCOUNT');
  }

  const acctLookup = await checkRegisteredAppAccountInCloud(cleanBcnEmail);
  if (acctLookup.status !== 'found') {
    throw new Error('ACCOUNT_NOT_REGISTERED');
  }
  const acctRecord = acctLookup.record;
  const displayName = clampStr(
    (!isDefaultPlaceholderName(state.student.name) ? state.student.name : acctRecord.displayName) ||
      acctRecord.displayName,
    40
  );
  if (displayName.length < 3) {
    throw new Error('USERNAME_REQUIRED');
  }

  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  const cleanHint = (preferredGmailHint || state.student.linkedGmail || '').trim().toLowerCase();
  provider.setCustomParameters({
    prompt: 'select_account',
    ...(cleanHint ? { login_hint: cleanHint } : {}),
  });

  const cred = await signInWithPopup(syncAuth, provider, browserPopupRedirectResolver);
  const googleUser = cred.user;
  const linkedGmail = (googleUser.email || '').trim().toLowerCase();
  if (!linkedGmail || !googleUser.emailVerified) {
    await fbSignOut(syncAuth).catch(() => {});
    throw new Error('GMAIL_NOT_VERIFIED');
  }

  const gmailHash = await sha256Hex(`bhj_gmail_${linkedGmail}`);
  const existingLinkSnap = await getDoc(doc(syncDb, 'appGmailLinks', gmailHash)).catch(() => null);
  if (existingLinkSnap?.exists()) {
    const existingData = existingLinkSnap.data();
    if (String(existingData.accountHash || '') !== acctRecord.accountHash) {
      await fbSignOut(syncAuth).catch(() => {});
      throw new Error('GMAIL_LINKED_TO_OTHER_ACCOUNT');
    }
  }

  const syncTimestamp = Date.now();
  const updatedState: AppState = {
    ...state,
    student: {
      ...state.student,
      loggedIn: true,
      username: cleanBcnEmail,
      name: displayName,
      linkedGmail,
      lastGmailSyncAt: syncTimestamp,
    },
  };
  const stateJson = serializeAppStateForCloudSync(updatedState);

  const linkRef = doc(syncDb, 'appGmailLinks', gmailHash);
  const stateRef = doc(syncDb, 'appSyncedStates', googleUser.uid);

  try {
    if (existingLinkSnap?.exists()) {
      await updateDoc(linkRef, {
        displayName,
        passwordVerifier: acctRecord.passwordVerifier,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(linkRef, {
        gmailHash,
        accountHash: acctRecord.accountHash,
        googleUid: googleUser.uid,
        displayName,
        passwordVerifier: acctRecord.passwordVerifier,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const existingStateSnap = await getDoc(stateRef).catch(() => null);
    if (existingStateSnap?.exists()) {
      await updateDoc(stateRef, {
        displayName,
        stateJson,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(stateRef, {
        syncUid: googleUser.uid,
        accountHash: acctRecord.accountHash,
        displayName,
        stateJson,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `appSyncedStates/${googleUser.uid}`, syncAuth);
  }

  return {
    linkedGmail,
    lastGmailSyncAt: syncTimestamp,
    syncedState: updatedState,
  };
}

export async function pushAppStateToSyncedGmailCloud(state: AppState): Promise<boolean> {
  if (!_syncServices) return false;
  const { syncAuth, syncDb } = _syncServices;
  const googleUser = syncAuth.currentUser;
  const cleanBcnEmail = state.student.username.trim().toLowerCase();
  if (
    !googleUser ||
    !googleUser.emailVerified ||
    !state.student.loggedIn ||
    !isUniversityEmail(cleanBcnEmail)
  ) {
    return false;
  }
  const linkedGmail = (googleUser.email || '').trim().toLowerCase();
  if (
    state.student.linkedGmail &&
    state.student.linkedGmail.trim().toLowerCase() !== linkedGmail
  ) {
    return false;
  }

  const accountHash = await sha256Hex(`bhj_acct_${cleanBcnEmail}`);
  const displayName = clampStr(
    !isDefaultPlaceholderName(state.student.name) ? state.student.name : cleanBcnEmail.split('@')[0],
    40
  );
  if (displayName.length < 3) return false;

  const stateJson = serializeAppStateForCloudSync({
    ...state,
    student: {
      ...state.student,
      linkedGmail,
      lastGmailSyncAt: Date.now(),
    },
  });

  const stateRef = doc(syncDb, 'appSyncedStates', googleUser.uid);
  try {
    const existingSnap = await getDoc(stateRef);
    if (existingSnap.exists()) {
      if (String(existingSnap.data().accountHash || '') !== accountHash) {
        return false;
      }
      await updateDoc(stateRef, {
        displayName,
        stateJson,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(stateRef, {
        syncUid: googleUser.uid,
        accountHash,
        displayName,
        stateJson,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch {
    return false;
  }
}

export async function signInWithLinkedGmailInCloud(
  preferredGmailHint?: string
): Promise<{ state: AppState; gmail: string; displayName: string }> {
  const { syncAuth, syncDb } = getSyncServices();
  const cleanHint = (preferredGmailHint || '').trim().toLowerCase();
  if (cleanHint) {
    const preCheck = await checkLinkedGmailExistsInCloud(cleanHint);
    if (!preCheck.exists) {
      throw new Error('GMAIL_NOT_LINKED');
    }
  }

  let googleUser = syncAuth.currentUser;
  const matchesHint =
    Boolean(cleanHint) &&
    Boolean(googleUser?.email) &&
    googleUser!.email!.trim().toLowerCase() === cleanHint &&
    Boolean(googleUser?.emailVerified);

  if (!googleUser || !googleUser.emailVerified || (cleanHint && !matchesHint)) {
    const provider = new GoogleAuthProvider();
    provider.addScope('email');
    provider.addScope('profile');
    provider.setCustomParameters({
      prompt: 'select_account',
      ...(cleanHint ? { login_hint: cleanHint } : {}),
    });
    const cred = await signInWithPopup(syncAuth, provider, browserPopupRedirectResolver);
    googleUser = cred.user;
  }

  const gmail = (googleUser.email || '').trim().toLowerCase();
  if (!gmail || !googleUser.emailVerified) {
    await fbSignOut(syncAuth).catch(() => {});
    throw new Error('GMAIL_NOT_VERIFIED');
  }
  if (cleanHint && gmail !== cleanHint) {
    await fbSignOut(syncAuth).catch(() => {});
    throw new Error('GMAIL_MISMATCH');
  }

  const gmailHash = await sha256Hex(`bhj_gmail_${gmail}`);
  const linkSnap = await getDoc(doc(syncDb, 'appGmailLinks', gmailHash));
  if (!linkSnap.exists()) {
    await fbSignOut(syncAuth).catch(() => {});
    throw new Error('GMAIL_NOT_LINKED');
  }
  const linkData = linkSnap.data();
  const displayName = String(linkData.displayName || '').trim();
  if (displayName.length < 3 || isDefaultPlaceholderName(displayName)) {
    await fbSignOut(syncAuth).catch(() => {});
    throw new Error('GMAIL_NOT_LINKED');
  }

  const stateSnap = await getDoc(doc(syncDb, 'appSyncedStates', googleUser.uid));
  if (!stateSnap.exists()) {
    await fbSignOut(syncAuth).catch(() => {});
    throw new Error('SYNC_STATE_NOT_FOUND');
  }

  const stateData = stateSnap.data();
  let parsedPartial: Partial<AppState> | null = null;
  try {
    parsedPartial = JSON.parse(String(stateData.stateJson || '{}')) as Partial<AppState>;
  } catch {
    parsedPartial = null;
  }
  const restored = mergeWithDefaultState(parsedPartial);
  if (!restored.student.username || !isUniversityEmail(restored.student.username)) {
    await fbSignOut(syncAuth).catch(() => {});
    throw new Error('GMAIL_NOT_LINKED');
  }

  restored.student = {
    ...restored.student,
    loggedIn: true,
    name: displayName || restored.student.name,
    studentId: '',
    year: '',
    ward: '',
    linkedGmail: gmail,
    lastGmailSyncAt: Date.now(),
  };

  return {
    state: restored,
    gmail,
    displayName: restored.student.name,
  };
}

export async function recordAnonStatsEventToCloud(input: AnonStatsEventInput): Promise<void> {
  try {
    const cleanAnonId = sanitizeDocId(input.anonId).slice(0, 64);
    if (cleanAnonId.length < 4) return;
    const eventId = `ev_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await setDoc(doc(db, 'anonStatsEvents', eventId), {
      anonId: cleanAnonId,
      eventType: input.eventType,
      dateKey: clampStr(input.dateKey, 16),
      weekKey: clampStr(input.weekKey, 16),
      monthKey: clampStr(input.monthKey, 12),
      timeTh: clampStr(input.timeTh, 16),
      pagePath: clampStr(input.pagePath || '', 120),
      deviceType: clampStr(input.deviceType || '', 40),
      browserType: clampStr(input.browserType || '', 40),
      activityCategory: clampStr(input.activityCategory || '', 60),
      activityName: clampStr(input.activityName || '', 120),
      gameKey: clampStr(input.gameKey || '', 60),
      gameName: clampStr(input.gameName || '', 120),
      gameCategory: clampStr(input.gameCategory || '', 60),
      syncedToSheets: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Telemetry should never interrupt user flow
  }
}

export async function listRecentAnonStatsEvents(maxRows = 500): Promise<AnonStatsEventRecord[]> {
  const capped = Math.min(1000, Math.max(1, maxRows));
  const mapEventsFromDb = async (targetDb: Firestore): Promise<AnonStatsEventRecord[]> => {
    try {
      const q = query(collection(targetDb, 'anonStatsEvents'), limit(capped));
      const snap = await getDocs(q);
      return snap.docs.map((d) => {
        const data = d.data();
        const ts = data.createdAt as Timestamp | undefined;
        return {
          id: d.id,
          anonId: String(data.anonId || ''),
          eventType: (data.eventType as 'visit' | 'activity' | 'game') || 'visit',
          dateKey: String(data.dateKey || ''),
          weekKey: String(data.weekKey || ''),
          monthKey: String(data.monthKey || ''),
          timeTh: String(data.timeTh || ''),
          pagePath: String(data.pagePath || ''),
          deviceType: String(data.deviceType || ''),
          browserType: String(data.browserType || ''),
          activityCategory: String(data.activityCategory || ''),
          activityName: String(data.activityName || ''),
          gameKey: String(data.gameKey || ''),
          gameName: String(data.gameName || ''),
          gameCategory: String(data.gameCategory || ''),
          syncedToSheets: Boolean(data.syncedToSheets),
          createdAtMs: ts?.toMillis ? ts.toMillis() : 0,
        };
      });
    } catch (err) {
      console.warn('Could not list anonStatsEvents:', err);
      return [];
    }
  };

  const { adminDb, adminDefaultFallbackDb } = getAdminServices();
  const [primaryEvents, fallbackEvents] = await Promise.all([
    mapEventsFromDb(adminDb),
    adminDefaultFallbackDb ? mapEventsFromDb(adminDefaultFallbackDb) : Promise.resolve([]),
  ]);

  const seenIds = new Set<string>();
  const combined: AnonStatsEventRecord[] = [];
  for (const ev of [...primaryEvents, ...fallbackEvents]) {
    if (!seenIds.has(ev.id)) {
      seenIds.add(ev.id);
      combined.push(ev);
    }
  }
  return combined.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0)).slice(0, capped);
}

export async function markAnonStatsEventsSynced(eventIds: string[]): Promise<void> {
  const { adminDb } = getAdminServices();
  const uniqueIds = Array.from(new Set(eventIds)).slice(0, 100);
  await Promise.all(
    uniqueIds.map((id) =>
      updateDoc(doc(adminDb, 'anonStatsEvents', sanitizeDocId(id)), {
        syncedToSheets: true,
      }).catch(() => {})
    )
  );
}

export interface BackofficeUserRecord {
  uid: string;
  email: string;
  name: string;
  authProvider: string;
  pdpaAccepted: boolean;
  pdpaAcceptedAt: number;
  pdpaVersion: string;
  deviceType: string;
  browserType: string;
  userAgentSummary: string;
  points: number;
  healingActivities: number;
  userNeeds: string[];
  lastStressTier: string;
  dailyPreTestDateKey: string;
  latestMoodLabel: string;
  latestMoodScore: number;
  latestMoodAt: number;
  moodCount: number;
  moodAvgScore: number;
  preStressScore: number;
  preStressTier: string;
  preStressAt: number;
  postStressScore: number;
  postStressTier: string;
  postStressAt: number;
  stressDiff: number;
  a2PreTotal: number;
  a2PostTotal: number;
  a3Total: number;
  researchTotal: number;
  mindQuestCompletedGames: number[];
  mindQuestUnlockedStage: number;
  mindQuestPuthoCycles: number;
  mindQuestScore: number;
  challenge21CompletedCount: number;
  challenge21SkippedCount: number;
  weeklyQuestWeeks: number[];
  unlockedCert: boolean;
  preferredMethod: string;
  preferredMethodNote: string;
  lastActiveAt: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface BackofficeMoodLogRecord {
  id: string;
  uid: string;
  userEmail: string;
  userName: string;
  authProvider: string;
  moodKey: string;
  emoji: string;
  label: string;
  score: number;
  tags: string[];
  note: string;
  timestamp: number;
}

export interface BackofficeStressLogRecord {
  id: string;
  uid: string;
  userEmail: string;
  userName: string;
  authProvider: string;
  phase: 'pre' | 'post';
  score: number;
  safety: number;
  tier: string;
  answers: number[];
  needs: string[];
  timestamp: number;
}

export interface BackofficeAssessmentRecord {
  id: string;
  uid: string;
  userEmail: string;
  userName: string;
  authProvider: string;
  kind: string;
  total: number;
  average: number;
  extraScore?: number;
  tierLabel?: string;
  answers: number[];
  needs: string[];
  timestamp: number;
}

export interface BackofficeFeedbackRecord {
  id: string;
  uid: string;
  userEmail: string;
  userName: string;
  type: 'uat_feedback' | 'referral';
  roleOrChannel: string;
  scoreOrUrgency: string;
  issueType: string;
  commentOrNote: string;
  deviceInfo: string;
  timestamp: number;
}

export interface FirebaseBackofficeSnapshot {
  fetchedAt: number;
  users: BackofficeUserRecord[];
  moodLogs: BackofficeMoodLogRecord[];
  stressLogs: BackofficeStressLogRecord[];
  assessments: BackofficeAssessmentRecord[];
  feedbacks: BackofficeFeedbackRecord[];
  anonEvents: AnonStatsEventRecord[];
}

function tsToMillis(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'object' && val !== null && 'toMillis' in val && typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return 0;
}

export async function fetchAllFirebaseBackofficeData(): Promise<FirebaseBackofficeSnapshot> {
  const { adminAuth, adminDb, adminDefaultFallbackDb } = getAdminServices();
  if (!adminAuth.currentUser) {
    throw new Error('กรุณาเข้าสู่ระบบผู้ดูแลก่อนดึงข้อมูลจาก Firebase ค่ะ');
  }
  const authorized = await checkIsAuthorizedAdmin(adminAuth.currentUser);
  if (!authorized) {
    throw new Error('บัญชีนี้ยังไม่อยู่ในรายชื่อผู้มีสิทธิ์เข้าถึงข้อมูลสถิติในระบบ Firebase ค่ะ');
  }

  const loadUsersFromDb = async (targetDb: Firestore) => {
    const q = query(collection(targetDb, 'users'), limit(250));
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => ({ docSnap, sourceDb: targetDb }));
  };

  type UserEntryItem = { docSnap: QueryDocumentSnapshot<DocumentData>; sourceDb: Firestore };
  const combinedUserEntries: UserEntryItem[] = [];
  let primaryErr: unknown = null;
  let primaryDocs: UserEntryItem[] = [];
  let fallbackDocs: UserEntryItem[] = [];

  try {
    primaryDocs = await loadUsersFromDb(adminDb);
  } catch (err) {
    primaryErr = err;
  }

  if (adminDefaultFallbackDb) {
    try {
      fallbackDocs = await loadUsersFromDb(adminDefaultFallbackDb);
    } catch {
      // Fallback DB may not exist or have different rules
    }
  }

  if (primaryErr && fallbackDocs.length === 0) {
    handleFirestoreError(primaryErr, OperationType.LIST, 'users', adminAuth);
  }

  const seenUids = new Set<string>();
  for (const item of [...primaryDocs, ...fallbackDocs]) {
    if (!seenUids.has(item.docSnap.id)) {
      seenUids.add(item.docSnap.id);
      combinedUserEntries.push(item);
    }
  }

  const users: BackofficeUserRecord[] = [];
  const moodLogs: BackofficeMoodLogRecord[] = [];
  const stressLogs: BackofficeStressLogRecord[] = [];
  const assessments: BackofficeAssessmentRecord[] = [];
  const feedbacks: BackofficeFeedbackRecord[] = [];

  const BATCH_SIZE = 12;

  for (let i = 0; i < combinedUserEntries.length; i += BATCH_SIZE) {
    const batch = combinedUserEntries.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async ({ docSnap: userDoc, sourceDb }) => {
        const uid = userDoc.id;
        const p = userDoc.data();
        const userEmail = String(p.email || '');
        const userName = String(p.name || userEmail.split('@')[0] || 'ไม่ระบุชื่อ');
        const authProvider = String(p.authProvider || 'email');

        const [moodsSnap, daysSnap, refSnap, assessSnap, sLogsSnap, fbSnap] = await Promise.all([
          getDocs(query(collection(sourceDb, 'users', uid, 'moods'), limit(60))).catch(() => null),
          getDocs(query(collection(sourceDb, 'users', uid, 'challengeDays'), limit(21))).catch(() => null),
          getDocs(query(collection(sourceDb, 'users', uid, 'referrals'), limit(20))).catch(() => null),
          getDocs(query(collection(sourceDb, 'users', uid, 'assessments'), limit(12))).catch(() => null),
          getDocs(query(collection(sourceDb, 'users', uid, 'stressLogs'), limit(40))).catch(() => null),
          getDocs(query(collection(sourceDb, 'users', uid, 'testFeedbacks'), limit(30))).catch(() => null),
        ]);

        const userMoods: BackofficeMoodLogRecord[] = (moodsSnap?.docs || [])
          .map((d) => {
            const m = d.data();
            return {
              id: `${uid}_${d.id}`,
              uid,
              userEmail,
              userName,
              authProvider,
              moodKey: String(m.moodKey || ''),
              emoji: String(m.emoji || '😊'),
              label: String(m.label || ''),
              score: Number(m.score || 0),
              tags: Array.isArray(m.tags) ? m.tags.map(String) : [],
              note: String(m.note || ''),
              timestamp: Number(m.timestamp || tsToMillis(m.createdAt)),
            };
          })
          .sort((a, b) => b.timestamp - a.timestamp);
        moodLogs.push(...userMoods);

        let completedDays = 0;
        let skippedDays = 0;
        (daysSnap?.docs || []).forEach((d) => {
          const st = String(d.data()?.status || '');
          if (st === 'completed') completedDays += 1;
          else if (st === 'skipped') skippedDays += 1;
        });

        let a2PreTotal = Number(p.a2PreTotal || 0);
        let a2PostTotal = Number(p.a2PostTotal || 0);
        let a3Total = Number(p.a3Total || 0);
        let researchTotal = Number(p.researchTotal || 0);
        let assessPreScore = typeof p.preStressScore === 'number' ? p.preStressScore : -1;
        let assessPreTier = String(p.preStressTier || '');
        let assessPreAt = Number(p.preStressAt || 0);
        let assessPostScore = typeof p.postStressScore === 'number' ? p.postStressScore : -1;
        let assessPostTier = String(p.postStressTier || '');
        let assessPostAt = Number(p.postStressAt || 0);

        (assessSnap?.docs || []).forEach((d) => {
          const a = d.data();
          const kind = String(a.kind || d.id);
          const total = Number(a.total || 0);
          const ts = Number(a.timestamp || tsToMillis(a.updatedAt));
          assessments.push({
            id: `${uid}_${d.id}`,
            uid,
            userEmail,
            userName,
            authProvider,
            kind,
            total,
            average: Number(a.average || 0),
            extraScore: a.extraScore !== undefined ? Number(a.extraScore) : undefined,
            tierLabel: a.tierLabel ? String(a.tierLabel) : undefined,
            answers: Array.isArray(a.answers) ? a.answers.map(Number) : [],
            needs: Array.isArray(a.needs) ? a.needs.map(String) : [],
            timestamp: ts,
          });
          if (kind === 'stress_pre' && assessPreScore < 0) {
            assessPreScore = total;
            assessPreTier = classifyStressTier(total, Number(a.extraScore || 0));
            assessPreAt = ts;
          } else if (kind === 'stress_screen' && assessPreScore < 0) {
            assessPreScore = total;
            assessPreTier = classifyStressTier(total, Number(a.extraScore || 0));
            assessPreAt = ts;
          } else if (kind === 'stress_post' && assessPostScore < 0) {
            assessPostScore = total;
            assessPostTier = classifyStressTier(total, Number(a.extraScore || 0));
            assessPostAt = ts;
          } else if (kind === 'a2_pre' && !a2PreTotal) a2PreTotal = total;
          else if (kind === 'a2_post' && !a2PostTotal) a2PostTotal = total;
          else if (kind === 'a3_post' && !a3Total) a3Total = total;
          else if (kind === 'research_5' && !researchTotal) researchTotal = total;
        });

        (sLogsSnap?.docs || []).forEach((d) => {
          const s = d.data();
          const phase = s.phase === 'post' ? 'post' : 'pre';
          const score = Number(s.score || 0);
          const safety = Number(s.safety || 0);
          const ts = Number(s.timestamp || tsToMillis(s.createdAt));
          stressLogs.push({
            id: `${uid}_${d.id}`,
            uid,
            userEmail,
            userName,
            authProvider,
            phase,
            score,
            safety,
            tier: String(s.tier || classifyStressTier(score, safety)),
            answers: Array.isArray(s.answers) ? s.answers.map(Number) : [],
            needs: Array.isArray(s.needs) ? s.needs.map(String) : [],
            timestamp: ts,
          });
          if (phase === 'pre' && (assessPreScore < 0 || ts > assessPreAt)) {
            assessPreScore = score;
            assessPreTier = String(s.tier || classifyStressTier(score, safety));
            assessPreAt = ts;
          }
          if (phase === 'post' && (assessPostScore < 0 || ts > assessPostAt)) {
            assessPostScore = score;
            assessPostTier = String(s.tier || classifyStressTier(score, safety));
            assessPostAt = ts;
          }
        });

        (fbSnap?.docs || []).forEach((d) => {
          const fb = d.data();
          feedbacks.push({
            id: `${uid}_${d.id}`,
            uid,
            userEmail,
            userName,
            type: 'uat_feedback',
            roleOrChannel: String(fb.testerRole || 'ผู้ทดลองใช้งาน'),
            scoreOrUrgency: `${Number(fb.usabilityScore || 0)}/5`,
            issueType: String(fb.issueType || 'no_issue'),
            commentOrNote: String(fb.comment || ''),
            deviceInfo: String(fb.deviceInfo || ''),
            timestamp: Number(fb.timestamp || tsToMillis(fb.createdAt)),
          });
        });

        (refSnap?.docs || []).forEach((d) => {
          const rf = d.data();
          feedbacks.push({
            id: `${uid}_${d.id}`,
            uid,
            userEmail,
            userName,
            type: 'referral',
            roleOrChannel: String(rf.channel || ''),
            scoreOrUrgency: String(rf.urgency || ''),
            issueType: 'ขอปรึกษา/ส่งต่อ',
            commentOrNote: String(rf.note || ''),
            deviceInfo: String(p.userAgentSummary || ''),
            timestamp: Number(rf.timestamp || tsToMillis(rf.createdAt)),
          });
        });

        const moodCount = Math.max(Number(p.moodCount || 0), userMoods.length);
        const latestMood = userMoods[0];
        const computedMoodAvg =
          userMoods.length > 0
            ? Number((userMoods.reduce((acc, m) => acc + m.score, 0) / userMoods.length).toFixed(2))
            : Number(p.moodAvgScore || 0);

        const computedStressDiff =
          assessPreScore >= 0 && assessPostScore >= 0 ? assessPreScore - assessPostScore : 0;

        users.push({
          uid,
          email: userEmail,
          name: userName,
          authProvider,
          pdpaAccepted: Boolean(p.pdpaAccepted),
          pdpaAcceptedAt: Number(p.pdpaAcceptedAt || 0),
          pdpaVersion: String(p.pdpaVersion || '1.0'),
          deviceType: String(p.deviceType || ''),
          browserType: String(p.browserType || ''),
          userAgentSummary: String(p.userAgentSummary || ''),
          points: Number(p.points || 0),
          healingActivities: Number(p.healingActivities || 0),
          userNeeds: Array.isArray(p.userNeeds) ? p.userNeeds.map(String) : [],
          lastStressTier: String(p.lastStressTier || assessPostTier || assessPreTier || ''),
          dailyPreTestDateKey: String(p.dailyPreTestDateKey || ''),
          latestMoodLabel: latestMood?.label || String(p.latestMoodLabel || ''),
          latestMoodScore: latestMood?.score ?? Number(p.latestMoodScore || 0),
          latestMoodAt: latestMood?.timestamp ?? Number(p.latestMoodAt || 0),
          moodCount,
          moodAvgScore: computedMoodAvg,
          preStressScore: assessPreScore,
          preStressTier: assessPreTier,
          preStressAt: assessPreAt,
          postStressScore: assessPostScore,
          postStressTier: assessPostTier,
          postStressAt: assessPostAt,
          stressDiff: computedStressDiff,
          a2PreTotal,
          a2PostTotal,
          a3Total,
          researchTotal,
          mindQuestCompletedGames: Array.isArray(p.mindQuestCompletedGames)
            ? p.mindQuestCompletedGames.map(Number)
            : [],
          mindQuestUnlockedStage: Number(p.mindQuestUnlockedStage || 1),
          mindQuestPuthoCycles: Number(p.mindQuestPuthoCycles || 0),
          mindQuestScore: Number(p.mindQuestScore || 0),
          challenge21CompletedCount: completedDays,
          challenge21SkippedCount: skippedDays,
          weeklyQuestWeeks: normalizeWeeklyQuestWeeks(p.weeklyQuestWeeks),
          unlockedCert: Boolean(p.unlockedCert),
          preferredMethod: String(p.preferredMethod || ''),
          preferredMethodNote: String(p.preferredMethodNote || ''),
          lastActiveAt: Number(p.lastActiveAt || tsToMillis(p.updatedAt)),
          createdAtMs: tsToMillis(p.createdAt),
          updatedAtMs: tsToMillis(p.updatedAt),
        });
      })
    );
  }

  const loadAppUserStatsFromDb = async (targetDb: Firestore) => {
    try {
      const q = query(collection(targetDb, 'appUserStats'), limit(500));
      const snap = await getDocs(q);
      return snap.docs;
    } catch (err) {
      console.warn('Could not list appUserStats:', err);
      return [];
    }
  };

  const [primaryStatsDocs, fallbackStatsDocs] = await Promise.all([
    loadAppUserStatsFromDb(adminDb),
    adminDefaultFallbackDb ? loadAppUserStatsFromDb(adminDefaultFallbackDb) : Promise.resolve([]),
  ]);

  const seenStatIds = new Set<string>();
  const allStatDocs: QueryDocumentSnapshot<DocumentData>[] = [];
  for (const d of [...primaryStatsDocs, ...fallbackStatsDocs]) {
    if (!seenStatIds.has(d.id)) {
      seenStatIds.add(d.id);
      allStatDocs.push(d);
    }
  }

  const usersByEmail = new Set(
    users.map((u) => u.email.trim().toLowerCase()).filter(Boolean)
  );
  const existingMoodKeys = new Set(
    moodLogs.map((m) => `${m.userEmail.trim().toLowerCase()}::${m.timestamp}`)
  );
  const existingStressKeys = new Set(
    stressLogs.map((s) => `${s.userEmail.trim().toLowerCase()}::${s.phase}::${s.timestamp}`)
  );
  const existingFeedbackKeys = new Set(
    feedbacks.map((f) => `${f.userEmail.trim().toLowerCase()}::${f.timestamp}`)
  );

  const latestStatByEmail = new Map<
    string,
    { data: DocumentData; createdAtMs: number; activeMs: number }
  >();
  const earliestCreatedByEmail = new Map<string, number>();

  for (const d of allStatDocs) {
    const s = d.data();
    const email = String(s.email || '').trim().toLowerCase();
    if (!email) continue;
    const uid = String(s.userKey || sanitizeDocId(`u_${email}`));
    const userName = String(s.name || email.split('@')[0] || 'ไม่ระบุชื่อ');
    const createdAtMs = tsToMillis(s.createdAt) || Number(s.lastActiveAt || 0);
    const activeMs = Number(s.lastActiveAt || createdAtMs || 0);

    const prevEarliest = earliestCreatedByEmail.get(email) || 0;
    if (createdAtMs > 0 && (prevEarliest === 0 || createdAtMs < prevEarliest)) {
      earliestCreatedByEmail.set(email, createdAtMs);
    }

    const prevLatest = latestStatByEmail.get(email);
    if (!prevLatest || activeMs >= prevLatest.activeMs) {
      latestStatByEmail.set(email, { data: s, createdAtMs, activeMs });
    }

    const evKind = String(s.eventKind || '');
    if (evKind === 'mood' && Number(s.latestMoodAt || 0) > 0) {
      const mTs = Number(s.latestMoodAt);
      const mKey = `${email}::${mTs}`;
      if (!existingMoodKeys.has(mKey)) {
        existingMoodKeys.add(mKey);
        moodLogs.push({
          id: `stat_${d.id}`,
          uid,
          userEmail: email,
          userName,
          authProvider: 'email',
          moodKey: String(s.latestMoodKey || ''),
          emoji: String(s.latestMoodEmoji || '😊'),
          label: String(s.latestMoodLabel || ''),
          score: Number(s.latestMoodScore || 0),
          tags: [],
          note: String(s.latestMoodNote || ''),
          timestamp: mTs,
        });
      }
    } else if (evKind === 'stress_pre' && Number(s.preStressScore ?? -1) >= 0) {
      const sTs = Number(s.preStressAt || activeMs);
      const sKey = `${email}::pre::${sTs}`;
      if (!existingStressKeys.has(sKey)) {
        existingStressKeys.add(sKey);
        const score = Number(s.preStressScore);
        const safety = Number(s.preStressSafety || 0);
        stressLogs.push({
          id: `stat_${d.id}`,
          uid,
          userEmail: email,
          userName,
          authProvider: 'email',
          phase: 'pre',
          score,
          safety,
          tier: String(s.preStressTier || classifyStressTier(score, safety)),
          answers: [],
          needs: Array.isArray(s.userNeeds) ? s.userNeeds.map(String) : [],
          timestamp: sTs,
        });
      }
    } else if (evKind === 'stress_post' && Number(s.postStressScore ?? -1) >= 0) {
      const sTs = Number(s.postStressAt || activeMs);
      const sKey = `${email}::post::${sTs}`;
      if (!existingStressKeys.has(sKey)) {
        existingStressKeys.add(sKey);
        const score = Number(s.postStressScore);
        const safety = Number(s.postStressSafety || 0);
        stressLogs.push({
          id: `stat_${d.id}`,
          uid,
          userEmail: email,
          userName,
          authProvider: 'email',
          phase: 'post',
          score,
          safety,
          tier: String(s.postStressTier || classifyStressTier(score, safety)),
          answers: [],
          needs: Array.isArray(s.userNeeds) ? s.userNeeds.map(String) : [],
          timestamp: sTs,
        });
      }
    } else if (
      evKind === 'feedback' &&
      (String(s.latestFeedbackRole || '') || String(s.latestFeedbackComment || ''))
    ) {
      const fTs = activeMs;
      const fKey = `${email}::${fTs}`;
      if (!existingFeedbackKeys.has(fKey)) {
        existingFeedbackKeys.add(fKey);
        feedbacks.push({
          id: `stat_${d.id}`,
          uid,
          userEmail: email,
          userName,
          type: 'uat_feedback',
          roleOrChannel: String(s.latestFeedbackRole || 'ผู้ทดลองใช้งาน'),
          scoreOrUrgency: `${Number(s.latestFeedbackScore || 0)}/5`,
          issueType: String(s.latestFeedbackIssue || 'no_issue'),
          commentOrNote: String(s.latestFeedbackComment || ''),
          deviceInfo: String(s.userAgentSummary || ''),
          timestamp: fTs,
        });
      }
    }
  }

  latestStatByEmail.forEach(({ data: s, createdAtMs, activeMs }, email) => {
    if (usersByEmail.has(email)) return;
    usersByEmail.add(email);
    const uid = String(s.userKey || sanitizeDocId(`u_${email}`));
    const preScore = typeof s.preStressScore === 'number' ? s.preStressScore : -1;
    const postScore = typeof s.postStressScore === 'number' ? s.postStressScore : -1;
    const diff = preScore >= 0 && postScore >= 0 ? preScore - postScore : Number(s.stressDiff || 0);

    users.push({
      uid,
      email,
      name: String(s.name || email.split('@')[0] || 'ไม่ระบุชื่อ'),
      authProvider: 'email',
      pdpaAccepted: Boolean(s.pdpaAccepted),
      pdpaAcceptedAt: Number(s.pdpaAcceptedAt || 0),
      pdpaVersion: String(s.pdpaVersion || '1.0'),
      deviceType: String(s.deviceType || ''),
      browserType: String(s.browserType || ''),
      userAgentSummary: String(s.userAgentSummary || ''),
      points: Number(s.points || 0),
      healingActivities: Number(s.healingActivities || 0),
      userNeeds: Array.isArray(s.userNeeds) ? s.userNeeds.map(String) : [],
      lastStressTier: String(s.lastStressTier || s.postStressTier || s.preStressTier || ''),
      dailyPreTestDateKey: String(s.dailyPreTestDateKey || ''),
      latestMoodLabel: String(s.latestMoodLabel || ''),
      latestMoodScore: Number(s.latestMoodScore || 0),
      latestMoodAt: Number(s.latestMoodAt || 0),
      moodCount: Number(s.moodCount || 0),
      moodAvgScore: Number(s.moodAvgScore || 0),
      preStressScore: preScore,
      preStressTier: String(s.preStressTier || ''),
      preStressAt: Number(s.preStressAt || 0),
      postStressScore: postScore,
      postStressTier: String(s.postStressTier || ''),
      postStressAt: Number(s.postStressAt || 0),
      stressDiff: diff,
      a2PreTotal: Number(s.a2PreTotal || 0),
      a2PostTotal: Number(s.a2PostTotal || 0),
      a3Total: Number(s.a3Total || 0),
      researchTotal: Number(s.researchTotal || 0),
      mindQuestCompletedGames: Array.isArray(s.mindQuestCompletedGames)
        ? s.mindQuestCompletedGames.map(Number)
        : [],
      mindQuestUnlockedStage: Number(s.mindQuestUnlockedStage || 1),
      mindQuestPuthoCycles: Number(s.mindQuestPuthoCycles || 0),
      mindQuestScore: Number(s.mindQuestScore || 0),
      challenge21CompletedCount: Number(s.challenge21CompletedCount || 0),
      challenge21SkippedCount: Number(s.challenge21SkippedCount || 0),
      weeklyQuestWeeks: normalizeWeeklyQuestWeeks(s.weeklyQuestWeeks),
      unlockedCert: Boolean(s.unlockedCert),
      preferredMethod: String(s.preferredMethod || ''),
      preferredMethodNote: '',
      lastActiveAt: activeMs,
      createdAtMs: earliestCreatedByEmail.get(email) || createdAtMs,
      updatedAtMs: createdAtMs || activeMs,
    });
  });

  const anonEvents = await listRecentAnonStatsEvents(500);

  return {
    fetchedAt: Date.now(),
    users: users.sort((a, b) => (b.lastActiveAt || b.updatedAtMs) - (a.lastActiveAt || a.updatedAtMs)),
    moodLogs: moodLogs.sort((a, b) => b.timestamp - a.timestamp),
    stressLogs: stressLogs.sort((a, b) => b.timestamp - a.timestamp),
    assessments: assessments.sort((a, b) => b.timestamp - a.timestamp),
    feedbacks: feedbacks.sort((a, b) => b.timestamp - a.timestamp),
    anonEvents,
  };
}

export type { Timestamp };
