# Security Specification — Buddy Heal Jai Firestore Rules

## 1. Data Invariants
1. Every document in `/users/{userId}` and its subcollections (`moods`, `challengeDays`, `journals`, `affirmations`, `referrals`, `assessments`, `stressLogs`, `testFeedbacks`) belongs strictly to the authenticated owner (`request.auth.uid == userId && (request.auth.token.email_verified == true || request.auth.token.firebase.sign_in_provider == 'password')`). Regular users cannot read or list other users' profiles or subcollections (`PERMISSION_DENIED`).
2. Verified admins (`isAdmin()`, requiring `request.auth.token.email_verified == true` and an allowlisted admin email or `/adminEmails/{emailDocId}`) have read/list access to `/users/{userId}` and aggregate analytics subcollections (`moods`, `challengeDays`, `assessments`, `stressLogs`, `referrals`, `testFeedbacks`) for the Firebase-to-Google-Sheets backoffice, while private `journals` and `affirmations` remain strictly owner-only (`isOwner(userId)`).
3. Every subcollection write requires the parent `/users/{userId}` document to exist (Master Gate).
4. All `ownerId` fields are immutable on update and must equal `request.auth.uid`.
5. All `createdAt` / `updatedAt` timestamps must match `request.time`.
6. All string lengths, array sizes, and numeric ranges are bounded to prevent resource exhaustion and schema poisoning, aligning with PDPA data minimization and user deletion rights.
7. `/analyticsConfig/public` stores only non-secret Google Sheet reference (`appsScriptUrl`, `spreadsheetId`, `spreadsheetUrl`, `spreadsheetTitle`). Reading `public` is allowed for analytics routing; creating, updating, or deleting is strictly restricted to verified admins (`isAdmin()`).
8. `/adminEmails/{emailDocId}` is manageable exclusively by verified admins (`email_verified == true`) to allow adding or removing additional admin accounts.
9. `/anonStatsEvents/{eventId}` allows strictly bounded non-PII telemetry event creation (`visit`, `activity`, `game` with random `anonId` only, `syncedToSheets == false`, `createdAt == request.time`) and admin/eventType-guarded reads, while `update` (`syncedToSheets` only) and `delete` remain restricted strictly to verified admins (`isAdmin()`).

## 2. Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read or list query on `/users` or `/users/{uid}` or `/adminEmails`.
2. Regular student (`@bcn.ac.th`) or cross-user attempting to read `/users/{otherUid}` or list `/users`.
3. Even a verified admin attempting to read private `/users/{otherUid}/journals/{jid}` or `/users/{otherUid}/affirmations/{aid}`.
4. Unverified email spoofing (`email: "manuschaitawalai@gmail.com", email_verified: false`) attempting read/write on `/users`, `/analyticsConfig/public`, or `/adminEmails/{id}`.
5. Shadow field injection (`isAdmin: true`, `email: "victim@bcn.ac.th"`) on `/users/{uid}`, `/analyticsConfig/public`, or `/anonStatsEvents/{id}` create/update.
6. Identity spoofing (`ownerId: "victim_uid"`) inside `/users/{attackerUid}/moods/{mid}`.
7. Oversized document ID (`1500` chars) on `/users/{uid}/moods/{longId}`, `/adminEmails/{longId}`, or `/anonStatsEvents/{longId}`.
8. Non-Google-Sheets URL injection (`https://evil.example.com/steal`) into `/analyticsConfig/public.spreadsheetUrl`.
9. Unbounded array (`tags` with 50 items or `userNeeds` with 20 items) on `MoodEntry` / `UserProfile`.
10. Client-forged `createdAt` or `updatedAt` timestamp not equal to `request.time`.
11. Immutable `createdAt` or `ownerId` modification on `/users/{uid}` update.
12. Negative or out-of-range `points` (`-50` or `99999999`) or `usabilityScore` (`10`) on `UserProfile` / `TestFeedbackEntry`.
