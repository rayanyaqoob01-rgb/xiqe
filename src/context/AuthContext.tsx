import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ConfirmationResult,
  createUserWithEmailAndPassword,
  deleteUser,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  RecaptchaVerifier,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import { collection, deleteDoc, doc, limit, onSnapshot, query, serverTimestamp, updateDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { ensureUserDocuments, recordLoginHistory, updateProfileInfo } from '../lib/firestoreService';
import type {
  BlockedUser,
  CoinWallet,
  PointWallet,
  UserInventoryItem,
  UserPrivate,
  UserProfile,
  VipMembership,
} from '../types/xeqi';

export const EXCLUSIVE_SUPER_ADMIN_EMAIL = 'rayanyaqoob01@gmail.com';

interface AuthContextValue {
  firebaseUser: User | null;
  authReady: boolean;
  isVerified: boolean;
  isAdmin: boolean;
  userPrivate: UserPrivate | null;
  profile: UserProfile | null;
  wallet: CoinWallet | null;
  pointWallet: PointWallet | null;
  vip: VipMembership | null;
  blockedUsers: BlockedUser[];
  followingIds: string[];
  inventory: UserInventoryItem[];
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (params: {
    email: string;
    password: string;
    username: string;
    country: string;
    countryCode: string;
  }) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshVerificationState: () => Promise<boolean>;
  sendPasswordReset: (email: string) => Promise<void>;
  startPhoneSignIn: (phoneNumber: string, recaptchaContainerId: string) => Promise<ConfirmationResult>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userPrivate, setUserPrivate] = useState<UserPrivate | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [wallet, setWallet] = useState<CoinWallet | null>(null);
  const [pointWallet, setPointWallet] = useState<PointWallet | null>(null);
  const [vip, setVip] = useState<VipMembership | null>(null);
  const [blockedUsers, setBlockedUsers] = useState<BlockedUser[]>([]);
  const [followingIds, setFollowingIds] = useState<string[]>([]);
  const [inventory, setInventory] = useState<UserInventoryItem[]>([]);
  const loggedSessionUidRef = useRef<string | null>(null);

  useEffect(() => {
    void getRedirectResult(auth)
      .then(async (res) => {
        if (res?.user) {
          await ensureUserDocuments(res.user);
        }
      })
      .catch((err) => {
        console.error('Google redirect sign-in error:', err);
      });

    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthReady(false);
      setFirebaseUser(user);
      if (user) {
        try {
          await ensureUserDocuments(user);
          if (loggedSessionUidRef.current !== user.uid) {
            loggedSessionUidRef.current = user.uid;
            void recordLoginHistory(user);
          }
        } catch (err) {
          console.error('Failed to initialize user documents:', err);
        }
      } else {
        loggedSessionUidRef.current = null;
        setUserPrivate(null);
        setProfile(null);
        setWallet(null);
        setPointWallet(null);
        setVip(null);
        setBlockedUsers([]);
        setFollowingIds([]);
        setInventory([]);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const uid = firebaseUser?.uid || null;

  useEffect(() => {
    if (!authReady || !uid) return;

    const unsubUser = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        setUserPrivate(snap.exists() ? (snap.data() as UserPrivate) : null);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`)
    );

    const unsubProfile = onSnapshot(
      doc(db, 'profiles', uid),
      (snap) => {
        setProfile(snap.exists() ? (snap.data() as UserProfile) : null);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `profiles/${uid}`)
    );

    const unsubWallet = onSnapshot(
      doc(db, 'coinWallets', uid),
      (snap) => {
        setWallet(snap.exists() ? (snap.data() as CoinWallet) : null);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `coinWallets/${uid}`)
    );

    const unsubPointWallet = onSnapshot(
      doc(db, 'pointWallets', uid),
      (snap) => {
        setPointWallet(snap.exists() ? (snap.data() as PointWallet) : null);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `pointWallets/${uid}`)
    );

    const unsubVip = onSnapshot(
      doc(db, 'vipMemberships', uid),
      (snap) => {
        setVip(snap.exists() ? (snap.data() as VipMembership) : null);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `vipMemberships/${uid}`)
    );

    const unsubBlocked = onSnapshot(
      query(collection(db, 'users', uid, 'blocked'), limit(100)),
      (snap) => {
        setBlockedUsers(snap.docs.map((d) => d.data() as BlockedUser));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/blocked`)
    );

    const unsubFollowing = onSnapshot(
      query(collection(db, 'profiles', uid, 'following'), limit(200)),
      (snap) => {
        setFollowingIds(snap.docs.map((d) => d.id));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `profiles/${uid}/following`)
    );

    const unsubInventory = onSnapshot(
      query(collection(db, 'userInventory', uid, 'items'), limit(100)),
      (snap) => {
        setInventory(snap.docs.map((d) => d.data() as UserInventoryItem));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `userInventory/${uid}/items`)
    );

    return () => {
      unsubUser();
      unsubProfile();
      unsubWallet();
      unsubPointWallet();
      unsubVip();
      unsubBlocked();
      unsubFollowing();
      unsubInventory();
    };
  }, [authReady, uid]);

  const isVerified = useMemo(() => {
    if (!firebaseUser) return false;
    return Boolean(firebaseUser.emailVerified || firebaseUser.phoneNumber);
  }, [firebaseUser]);

  // Exclusive Super Admin Gate: ONLY verified rayanyaqoob01@gmail.com
  const isAdmin = useMemo(() => {
    if (!firebaseUser || !firebaseUser.emailVerified || !firebaseUser.email) return false;
    return firebaseUser.email.trim().toLowerCase() === EXCLUSIVE_SUPER_ADMIN_EMAIL;
  }, [firebaseUser]);

  const loginWithGoogle = async () => {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      const cred = await signInWithPopup(auth, provider);
      await ensureUserDocuments(cred.user);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code || '')
          : '';
      if (code === 'auth/popup-blocked') {
        await signInWithRedirect(auth, provider);
        return;
      }
      throw err;
    }
  };

  const loginWithEmail = async (email: string, password: string) => {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    await ensureUserDocuments(cred.user);
  };

  const registerWithEmail = async (params: {
    email: string;
    password: string;
    username: string;
    country: string;
    countryCode: string;
  }) => {
    const cred = await createUserWithEmailAndPassword(auth, params.email.trim(), params.password);
    await updateProfile(cred.user, { displayName: params.username.trim() });
    await ensureUserDocuments(cred.user, {
      username: params.username.trim(),
      country: params.country,
      countryCode: params.countryCode,
    });
    await updateProfileInfo(cred.user.uid, {
      username: params.username.trim(),
      country: params.country,
      countryCode: params.countryCode,
    });
    await sendEmailVerification(cred.user);
  };

  const resendVerificationEmail = async () => {
    if (!auth.currentUser) throw new Error('Not signed in.');
    await sendEmailVerification(auth.currentUser);
  };

  const refreshVerificationState = async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await reload(auth.currentUser);
    await auth.currentUser.getIdToken(true);
    const refreshed = auth.currentUser;
    setFirebaseUser(refreshed ? ({ ...refreshed } as User) : null);
    return Boolean(refreshed?.emailVerified || refreshed?.phoneNumber);
  };

  const sendPasswordReset = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  const startPhoneSignIn = async (phoneNumber: string, recaptchaContainerId: string) => {
    const verifier = new RecaptchaVerifier(auth, recaptchaContainerId, { size: 'invisible' });
    return signInWithPhoneNumber(auth, phoneNumber.trim(), verifier);
  };

  const logout = async () => {
    if (auth.currentUser) {
      try {
        await updateDoc(doc(db, 'profiles', auth.currentUser.uid), {
          isOnline: false,
          lastActiveAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Ignore offline update errors during logout
      }
    }
    await signOut(auth);
  };

  const deleteAccount = async () => {
    const current = auth.currentUser;
    if (!current) throw new Error('No active user session.');
    const targetUid = current.uid;
    await Promise.allSettled([
      deleteDoc(doc(db, 'profiles', targetUid)),
      deleteDoc(doc(db, 'users', targetUid)),
    ]);
    await deleteUser(current);
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        authReady,
        isVerified,
        isAdmin,
        userPrivate,
        profile,
        wallet,
        pointWallet,
        vip,
        blockedUsers,
        followingIds,
        inventory,
        loginWithGoogle,
        loginWithEmail,
        registerWithEmail,
        resendVerificationEmail,
        refreshVerificationState,
        sendPasswordReset,
        startPhoneSignIn,
        logout,
        deleteAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
