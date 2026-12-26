# Security Specification — Vibegame by Dat Firestore

## 1. Data Invariants
- Every `/users/{userId}` document belongs exclusively to `request.auth.uid == userId` with verified email (`request.auth.token.email_verified == true`).
- Email addresses are private PII and readable only by the owning user.
- Every `/users/{userId}/progress/{gameId}` document belongs exclusively to its parent `/users/{userId}` owner and matches `incoming().userId == userId` and `incoming().gameId == gameId`.
- `/admins/{userId}` is read-only for its own verified owner and cannot be self-created or modified from the client.
- `/games/{gameId}` contains only non-PII public catalog metadata; create/update/delete require a verified admin (`datnguyen7223@gmail.com` with `email_verified == true` or membership in `/admins/{uid}`).
- `/games/{gameId}/chunks/{chunkId}` requires the parent game document to exist, restricts writes strictly to verified admins, and caps each chunk string at 300,000 characters.
- `/games/{gameId}/comments/{commentId}` requires the parent game document to exist, requires a verified signed-in user to create with `userId == request.auth.uid`, forbids updates, and limits deletion to the author or a verified admin.
- Document IDs must match `^[a-zA-Z0-9_\-]+$` and stay within 128 characters.
- Immutable fields (`uid`, `userId`, `id`, `gameId`, `createdAt`) cannot change on update.
- All server timestamps (`createdAt`, `updatedAt`, `lastPlayedAt`) must equal `request.time`.
- Shadow/extra keys outside the strict schema allowlist are rejected on both create and update.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. Unauthenticated read of `/users/u1` -> DENY.
2. Unauthenticated write to `/users/u1/progress/g1` -> DENY.
3. Authenticated user `u2` reading `/users/u1` (PII leak attempt) -> DENY.
4. Authenticated user `u2` listing `/users/u1/progress` -> DENY.
5. Unverified email (`email_verified: false`) matching admin email writing `/games/g1` -> DENY.
6. Non-admin authenticated user creating or deleting `/games/g1` -> DENY.
7. Non-admin authenticated user writing `/games/g1/chunks/0` -> DENY.
8. Client self-creating `/admins/{uid}` -> DENY.
9. Shadow field injection (`extraAdminFlag: true`) on `/games/g1` create/update -> DENY.
10. Poisoned URL (`javascript:alert(1)`) in `coverUrl` or `externalDownloadUrl` -> DENY.
11. Spoofed comment author (`userId: 'other-uid'`) on `/games/g1/comments/c1` -> DENY.
12. Oversized chunk string (`data.size() > 300000`) or invalid document ID -> DENY.
