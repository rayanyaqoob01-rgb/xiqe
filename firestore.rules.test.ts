/**
 * Security Rules Verification Suite (Dirty Dozen Adversarial Payloads)
 * Designed for Firebase Rules Unit Testing (@firebase/rules-unit-testing) against Firestore Emulator.
 */
export const DIRTY_DOZEN_CASES = [
  {
    name: '1. Self-privilege escalation on /users/{uid} create with role=admin',
    path: '/users/attacker',
    operation: 'create',
    payload: { uid: 'attacker', role: 'admin', status: 'active', ageVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '2. Shadow update on /profiles/{uid} injecting vipTier=svip',
    path: '/profiles/attacker',
    operation: 'update',
    payload: { vipTier: 'svip' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '3. PII read of /users/victim by non-owner',
    path: '/users/victim',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '4. Admin table injection on /admins/attacker',
    path: '/admins/attacker',
    operation: 'create',
    payload: { uid: 'attacker', email: 'attacker@example.com' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '5. Unverified email spoof trying admin action',
    path: '/adminSettings/global',
    operation: 'update',
    auth: { uid: 'spoof', email: 'rayanyaqoob01@gmail.com', email_verified: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '6. Direct coin wallet inflation on /coinWallets/attacker',
    path: '/coinWallets/attacker',
    operation: 'update',
    payload: { coins: 9999999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '7. Gift price tampering on /giftTransactions/tx1',
    path: '/giftTransactions/tx1',
    operation: 'create',
    payload: { giftId: 'confetti_cannon', unitPrice: 1, quantity: 1, totalCoins: 1 },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '8. Oversized or invalid document ID on /liveRooms/{id}',
    path: '/liveRooms/' + 'a'.repeat(200),
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '9. Non-host ending someone else live room',
    path: '/liveRooms/room_victim',
    operation: 'update',
    payload: { status: 'ended' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10. Commenting inside an ended live room',
    path: '/liveRooms/room_ended/comments/c1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11. Unscoped list query on /messages without participantIds filter',
    path: '/messages',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12. Client-forged timestamp on /reports/r1',
    path: '/reports/r1',
    operation: 'create',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
] as const;
