# Security Specification — Buddy Heal Jai Firestore Rules

## 1. Data Invariants
1. Every document in `/users/{userId}` and its subcollections (`moods`, `challengeDays`, `journals`, `affirmations`, `referrals`, `assessments`, `stressLogs`, `testFeedbacks`) belongs strictly to the authenticated owner (`request.auth.uid == userId && (request.auth.token.email_verified == true || request.auth.token.firebase.sign_in_provider == 'password')`). Cross-user reads, list scraping of `/users`, and PII exports are strictly denied (`PERMISSION_DENIED`).
2. Every subcollection write requires the parent `/users/{userId}` document to exist (Master Gate).
3. All `ownerId` fields are immutable on update and must equal `request.auth.uid`.
4. All `createdAt` / `updatedAt` timestamps must match `request.time`.
5. All string lengths, array sizes, and numeric ranges are bounded to prevent resource exhaustion and schema poisoning, aligning with PDPA data minimization and user deletion rights.
6. `/analyticsConfig/public` stores only non-secret public Google Apps Script Web App URL and Google Sheet reference (`appsScriptUrl`, `spreadsheetId`, `spreadsheetUrl`, `spreadsheetTitle`). Reading `public` is allowed for anonymous telemetry delivery; creating, updating, or deleting is strictly restricted to verified admins (`15032549molly@gmail.com` or allowlisted `/adminEmails`).
7. `/adminEmails/{emailDocId}` is manageable exclusively by verified admins (`email_verified == true`) to allow adding or removing additional admin accounts later.
8. `/anonStatsEvents/{eventId}` allows strictly bounded non-PII telemetry event creation (`visit`, `activity`, `game` with random `anonId` only, `syncedToSheets == false`, `createdAt == request.time`) and public aggregate reads (`get`, `list` filtered by `eventType in ['visit', 'activity', 'game']`) for the shareable analytics backoffice, while `update` (`syncedToSheets` only) and `delete` remain restricted strictly to verified admins (`isAdmin()`).

## 2. Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read or list query on `/users` or `/users/{uid}` or `/adminEmails`.
2. Cross-user read or list on `/users/{otherUid}/journals/{jid}` or `/users/{otherUid}/stressLogs/{lid}` even by an admin.
3. Unverified email spoofing (`email: "15032549molly@gmail.com", email_verified: false`) attempting write on `/analyticsConfig/public` or `/adminEmails/{id}` or reading `/anonStatsEvents`.
4. Shadow field injection (`isAdmin: true`, `email: "victim@bcn.ac.th"`) on `/users/{uid}`, `/analyticsConfig/public`, or `/anonStatsEvents/{id}` create/update.
5. Identity spoofing (`ownerId: "victim_uid"`) inside `/users/{attackerUid}/moods/{mid}`.
6. Oversized document ID (`1500` chars) on `/users/{uid}/moods/{longId}`, `/adminEmails/{longId}`, or `/anonStatsEvents/{longId}`.
7. Non-Apps-Script URL injection (`https://evil.example.com/steal`) into `/analyticsConfig/public.appsScriptUrl`.
8. Unbounded array (`tags` with 50 items or `userNeeds` with 20 items) on `MoodEntry` / `UserProfile`.
9. Client-forged `createdAt` or `updatedAt` timestamp not equal to `request.time`.
10. Immutable `createdAt` or `ownerId` modification on `/users/{uid}` update.
11. Negative or absurd `points` (`-50` or `99999999`) or `usabilityScore` (`10`) on `UserProfile` / `TestFeedbackEntry`.
12. Regular student (`@bcn.ac.th`) attempting to list `/adminEmails`, list `/anonStatsEvents`, or write to `/analyticsConfig/public`.
