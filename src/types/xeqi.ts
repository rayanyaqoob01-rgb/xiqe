import type { Timestamp } from 'firebase/firestore';

export type NavTab = 'home' | 'party' | 'store' | 'inbox' | 'me';

export type VipTier = 'none' | 'silver' | 'gold' | 'royal' | 'svip';

export type GiftCategory =
  | 'Popular'
  | 'Romance'
  | 'Luxury'
  | 'Royal'
  | 'Animals'
  | 'Vehicles'
  | 'Culture'
  | 'Universe'
  | 'Premium';

export type ThemeCategory = 'Free' | 'Gradient' | 'Royal' | 'Neon' | 'Space' | 'Luxury';

export const BLUEPRINT_LIMITS = {
  USERNAME_MIN: 2,
  USERNAME_MAX: 32,
  BIO_MAX: 240,
  ROOM_TITLE_MIN: 2,
  ROOM_TITLE_MAX: 80,
  COMMENT_MAX: 300,
  DM_MAX: 1000,
  REPORT_REASON_MAX: 80,
  REPORT_DETAILS_MAX: 500,
  CHANNEL_REGEX: /^[a-zA-Z0-9_-]{3,64}$/,
} as const;

export interface PrivacySettings {
  showOnlineStatus: boolean;
  allowDMs: boolean;
  allowRoomInvites: boolean;
}

export interface UserPrivate {
  uid: string;
  email?: string;
  phone?: string;
  role: 'user' | 'moderator' | 'admin';
  status: 'active' | 'suspended' | 'banned';
  ageVerified: boolean;
  privacySettings: PrivacySettings;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface UserProfile {
  uid: string;
  xeqiId: string;
  username: string;
  bio?: string;
  avatarUrl?: string;
  coverUrl?: string;
  country?: string;
  countryCode?: string;
  level: number;
  xp: number;
  vipTier: VipTier;
  activeFrameId?: string;
  activeEntryEffectId?: string;
  followersCount: number;
  followingCount: number;
  likesCount: number;
  isOnline: boolean;
  lastActiveAt?: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface BlockedUser {
  blockerId: string;
  blockedUserId: string;
  blockedUsername?: string;
  createdAt: Timestamp;
}

export interface LiveRoom {
  id: string;
  hostId: string;
  hostName: string;
  hostAvatar?: string;
  hostLevel?: number;
  hostVipTier?: VipTier;
  title: string;
  category: string;
  country: string;
  countryCode: string;
  channelName: string;
  themeId: string;
  coverUrl?: string;
  status: 'live' | 'ended';
  viewerCount: number;
  likesCount: number;
  giftTotalCoins: number;
  lastGiftTxId?: string;
  startedAt: Timestamp;
  endedAt?: Timestamp;
  updatedAt: Timestamp;
}

export interface RoomComment {
  id: string;
  roomId: string;
  userId: string;
  username: string;
  userAvatar?: string;
  userLevel?: number;
  vipTier?: VipTier;
  type: 'chat' | 'gift' | 'join' | 'system';
  text: string;
  giftId?: string;
  giftName?: string;
  giftQuantity?: number;
  createdAt: Timestamp;
}

export interface RoomParticipant {
  userId: string;
  roomId: string;
  username: string;
  avatarUrl?: string;
  role: 'host' | 'owner' | 'speaker' | 'audience' | 'listener';
  joinedAt: Timestamp;
  lastSeenAt: Timestamp;
}

export interface PartyRoom {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerAvatar?: string;
  name: string;
  category: string;
  country: string;
  countryCode: string;
  channelName: string;
  themeId: string;
  status: 'active' | 'ended';
  memberCount: number;
  maxSeats: number;
  micMode: 'open' | 'request' | 'host_only';
  createdAt: Timestamp;
  endedAt?: Timestamp;
  updatedAt: Timestamp;
}

export interface PartySeat {
  seatIndex: number;
  roomId: string;
  occupantId: string;
  occupantName?: string;
  occupantAvatar?: string;
  isMuted: boolean;
  isLocked: boolean;
  micGranted: boolean;
  updatedAt: Timestamp;
}

export interface DirectMessage {
  id: string;
  senderId: string;
  receiverId: string;
  participantIds: string[];
  senderName: string;
  senderAvatar?: string;
  text: string;
  read: boolean;
  createdAt: Timestamp;
}

export interface AppNotification {
  id: string;
  userId: string;
  actorId: string;
  actorName?: string;
  actorAvatar?: string;
  type: 'system' | 'activity' | 'follow' | 'gift' | 'live_invite' | 'party_invite';
  title: string;
  body: string;
  targetRoomId?: string;
  targetRoomType?: 'live' | 'party';
  read: boolean;
  createdAt: Timestamp;
}

export interface GiftItem {
  id: string;
  name: string;
  category: GiftCategory;
  price: number;
  animationType: 'normal' | 'fullscreen';
  iconKey: string;
  imageUrl?: string;
  isActive: boolean;
  sortOrder: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface GiftTransaction {
  id: string;
  senderId: string;
  senderName?: string;
  receiverId: string;
  receiverName?: string;
  roomId: string;
  roomType: 'live' | 'party' | 'profile';
  giftId: string;
  giftName: string;
  unitPrice: number;
  quantity: number;
  totalCoins: number;
  receiverEarnedCoins: number;
  createdAt: Timestamp;
}

export interface CoinWallet {
  userId: string;
  coins: number;
  earnedDiamonds: number;
  totalSpent: number;
  totalPurchased: number;
  lastTxId?: string;
  updatedAt: Timestamp;
}

export interface CoinTransaction {
  id: string;
  userId: string;
  type: 'gift_sent' | 'gift_received' | 'purchase' | 'vip_purchase' | 'store_purchase' | 'admin_adjustment';
  amount: number;
  balanceAfter: number;
  referenceId: string;
  description: string;
  createdAt: Timestamp;
}

export interface VipMembership {
  userId: string;
  tier: VipTier;
  planId: string;
  status: 'active' | 'expired' | 'cancelled';
  planTxId?: string;
  startedAt?: Timestamp;
  expiresAt?: Timestamp;
  updatedAt: Timestamp;
}

export interface RoomTheme {
  id: string;
  name: string;
  category: ThemeCategory;
  target: 'live' | 'party' | 'both';
  isPremium: boolean;
  coinPrice: number;
  previewColors: string[];
  animationStyle: string;
  isActive: boolean;
}

export interface ModerationReport {
  id: string;
  reporterId: string;
  targetUserId?: string;
  targetRoomId?: string;
  targetType: 'user' | 'liveRoom' | 'partyRoom' | 'message';
  reason: string;
  details?: string;
  status: 'pending' | 'reviewing' | 'resolved' | 'dismissed';
  resolutionNote?: string;
  reviewedBy?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface UserInventoryItem {
  id: string;
  userId: string;
  itemType: 'frame' | 'entry' | 'theme';
  itemId: string;
  itemName: string;
  txId: string;
  purchasedAt: Timestamp;
}

export interface CoinPackage {
  id: string;
  coins: number;
  bonusCoins: number;
  priceUsdCents: number;
  displayPrice: string;
  discountLabel?: string;
  isPopular?: boolean;
}

export interface VipPlanConfig {
  id: string;
  tier: Exclude<VipTier, 'none'>;
  name: string;
  durationDays: number;
  coinPrice: number;
  displayPrice: string;
  badgeLabel: string;
  benefits: string[];
}

export interface StoreCosmeticItem {
  id: string;
  itemType: 'frame' | 'entry';
  name: string;
  coinPrice: number;
  accentGradient: string;
  description: string;
}
