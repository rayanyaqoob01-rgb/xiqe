# XEQI LIVE Security Specification

## 1. Data Invariants
1. **PII Isolation**: `/users/{userId}` holds private email, phone, role, status, and privacy settings and is readable/writable ONLY by the owner (`request.auth.uid == userId`) or a verified Admin. Public user attributes live in `/profiles/{userId}`.
2. **No Self-Assigned Roles or Privileges**: Users cannot set `role: 'admin'`, `vipTier != 'none'`, or write to `/admins/{userId}` on registration or profile update.
3. **Wallet Integrity**: Users cannot arbitrarily increase their own `coinWallets/{userId}.coins`. Any coin deduction or receiver diamond credit must occur atomically alongside a verified `giftTransactions/{txId}` or `coinTransactions/{txId}` whose pricing matches `/gifts/{giftId}` or `/themes/{themeId}` or `/adminSettings/*`, or via Admin adjustment.
4. **Room Ownership & Isolation**: Only the `hostId` (LiveRoom) or `ownerId` (PartyRoom) or an Admin can end a room, change its theme, or manage party seat locks/mic permissions. Subcollections (`comments`, `messages`, `participants`, `seats`) verify the parent room exists and enforce `status != 'ended'` via `get()`.
5. **Direct Message & Notification Privacy**: `allow get, list` on `/messages/{messageId}` strictly requires `request.auth.uid in resource.data.participantIds`. `allow get, list` on `/notifications/{notificationId}` strictly requires `resource.data.userId == request.auth.uid`.
6. **Terminal State Locking**: Once a `liveRooms/{roomId}` or `partyRooms/{roomId}` transitions to `status: 'ended'`, or a `reports/{reportId}` reaches `'resolved'|'dismissed'`, non-admin users cannot re-open or mutate it.
7. **Temporal & ID Integrity**: All `id` path parameters are validated with `isValidId()` (`^[a-zA-Z0-9_-]+$`, `<= 128` chars) and all timestamps match `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (Must Return PERMISSION_DENIED)
1. **Self-Privilege Escalation on Registration**: `POST /users/attacker` with `role: "admin"` -> Denied.
2. **Ghost Field / Shadow Update**: `PATCH /profiles/attacker` with `vipTier: "svip"` or `isAdmin: true` -> Denied.
3. **PII Scraping**: Authenticated non-owner `GET /users/victim` -> Denied.
4. **Admin Registry Poisoning**: Non-admin `PUT /admins/attacker` -> Denied.
5. **Unauthenticated Email Spoof**: User with `email_verified == false` attempting Admin read/write -> Denied.
6. **Fake Coin Minting**: Owner `PATCH /coinWallets/attacker` setting `coins: 999999` without valid purchase/tx -> Denied.
7. **Gift Price Tampering**: Creating `/giftTransactions/tx1` with `unitPrice: 1` for a 50,000-coin gift -> Denied by `get(/gifts/...)` check.
8. **ID Poisoning**: Creating `/liveRooms/../../etc/passwd` or 500-char ID -> Denied by `isValidId()`.
9. **Hijacking Another Host's Live Room**: Non-host `PATCH /liveRooms/room1` setting `status: "ended"` -> Denied.
10. **Writing Comments to an Ended Room**: `POST /liveRooms/endedRoom/comments/c1` -> Denied by parent room status check.
11. **Direct Message Eavesdropping**: `LIST /messages` without `array-contains` on `participantIds` containing `request.auth.uid` -> Denied.
12. **Client Timestamp Spoofing**: Creating `/reports/r1` with backdated `createdAt` (`!= request.time`) -> Denied.
