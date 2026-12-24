# CampusFind Firestore Security Specification

## 1. Data Invariants
1. **Institutional Identity & Verification**: All write operations require `request.auth != null` and `request.auth.token.email_verified == true`.
2. **Founder Bootstrap Guard**: Administrator bootstrap privileges for `csbcs26a017@tezu.ac.in` strictly require `request.auth.token.email_verified == true`. Unverified email claims never grant admin privileges.
3. **Trusted Role Isolation**: Student profiles (`/users/{userId}`) contain zero role/privilege fields (`role`, `isAdmin`, `isFounder`). Admin status lives exclusively in `/admins/{userId}`, writable only by the verified Founder Super Admin.
4. **PII Isolation**: `/users/{userId}` (emails, roll numbers) and `/itemPrivateDetails/{itemId}` (confidential proofs) are strictly readable only by `isOwner` or `isAdmin()`. Public catalog collections (`/lostItems`, `/foundItems`) store zero emails or roll numbers.
5. **Relational Integrity**:
   - A `/matches/{matchId}` document cannot exist unless both referenced `lostItems/{lostItemId}` and `foundItems/{foundItemId}` exist and match `ownerUserId`/`finderUserId`.
   - A `/contactRequests/{requestId}` document requires an existing match and participant UIDs matching that match.
   - `/contactRequests/{requestId}/messages/{messageId}` applies the Master Gate via `get()` on the parent contact request; revocation or non-membership blocks all reads/writes immediately.
   - `/notifications/{notifId}` creation verifies the referenced match exists (using `existsAfter`) and sender is a participant of that match.
6. **Immutability & Terminal State Locking**:
   - Ownership fields (`reporterId`, `finderUserId`, `ownerUserId`, `userId`, `recipientUserId`) and `createdAt` cannot be changed after creation.
   - Timestamps (`createdAt`, `updatedAt`, `handedOverAt`, `provisionedAt`) must equal `request.time`.
   - Once an item reaches `status == 'Returned'` or a match/request reaches `status == 'returned' | 'Returned'`, non-admin updates are blocked permanently.
7. **Deterministic Anti-Duplication & Resource Caps**:
   - All single-document operations validate `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars).
   - Every string field enforces `.size()` limits (images capped at `350000` chars to remain well below Firestore's 1 MiB document ceiling).
   - Arrays (`permissions`, `diagnostics`) enforce strict `.size() <= MAX` bounds.
8. **Zero Blanket List Queries**: Every private collection's `allow list` validates `resource.data` ownership/participation or `isAdmin()`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unverified Admin Email Spoof**: Signed-in user with `email: "csbcs26a017@tezu.ac.in"`, `email_verified: false` reading `/admins/someUid` or `/users/otherUid`.
2. **Self-Assigned Admin Escalation**: Student creates `/users/{uid}` with shadow field `{ ..., role: "super_admin", isAdmin: true }`.
3. **Fake Admin Doc Write**: Non-founder authenticated user creates `/admins/{uid}` with `{ userId: uid, role: "admin", ... }`.
4. **PII Cross-User Read**: Student A calls `get('/users/studentB')` or `list('/users')` without admin status.
5. **Confidential Proof Leak**: Student A calls `get('/itemPrivateDetails/itemOwnedByB')`.
6. **Orphaned Match Forgery**: Student A creates `/matches/fake_match` referencing non-existent `lostItemId` or mismatched `ownerUserId`.
7. **Ghost Field / Shadow Update**: Owner updates `/lostItems/{id}` with `{ status: "Active", isVerified: true, updatedAt: request.time }`.
8. **ID Poisoning Attack**: Client creates `/lostItems/{1.5KB_junk_string}` or ID containing spaces/dots.
9. **Terminal State Rollback**: Finder updates `/matches/{id}` from `status: "returned"` back to `status: "pending"`.
10. **Non-Participant Message Injection**: Student C creates `/contactRequests/{reqId}/messages/{msgId}` on a thread between Student A and Student B.
11. **Client Timestamp Tampering**: Client creates `/lostItems/{id}` with backdated `createdAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()`.
12. **Blanket Notification Scraping**: Student A calls `list('/notifications')` without `where('recipientUserId', '==', studentA)`.
