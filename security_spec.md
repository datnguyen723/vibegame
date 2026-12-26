# Security Specification — vibegame Firestore

## 1. Data Invariants
- Every `/users/{userId}` document belongs exclusively to `request.auth.uid == userId` with verified email (`request.auth.token.email_verified == true`).
- Email addresses are private PII and readable only by the owning user.
- Every `/users/{userId}/progress/{gameId}` document belongs exclusively to its parent `/users/{userId}` owner and matches `incoming().userId == userId` and `incoming().gameId == gameId`.
- Document IDs must match `^[a-zA-Z0-9_\-]+$` and stay within 128 characters.
- `uid`, `userId`, `gameId`, and `createdAt` are immutable after creation.
- Timestamps (`createdAt`, `updatedAt`, `lastPlayedAt`) must equal `request.time`.
- Shadow/extra keys outside the strict schema allowlist are rejected on both create and update.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. Unauthenticated read of `/users/u1` -> DENY.
2. Unauthenticated write to `/users/u1/progress/g1` -> DENY.
3. Authenticated user `u2` reading `/users/u1` (PII leak attempt) -> DENY.
4. Authenticated user `u2` listing `/users/u1/progress` -> DENY.
5. Unverified email (`email_verified: false`) creating `/users/u1` -> DENY.
6. Spoofed `uid` (`uid: 'u2'` inside `/users/u1`) -> DENY.
7. Shadow field injection (`isAdmin: true`) on `/users/u1` create -> DENY.
8. Shadow field injection (`bonus: 999`) on `/users/u1/progress/g1` update -> DENY.
9. Immutable field mutation (`userId` or `createdAt` changed) on progress update -> DENY.
10. Invalid client-forged timestamp (`updatedAt` != `request.time`) -> DENY.
11. Poisoned oversized string (`checkpoint` > 4000 chars or `note` > 200 chars) -> DENY.
12. Invalid document ID containing special characters or > 128 chars -> DENY.
