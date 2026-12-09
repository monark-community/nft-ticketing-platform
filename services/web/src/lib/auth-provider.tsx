"use client";

import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { useAccount, useAccountEffect, useDisconnect, useSignMessage } from "wagmi";
import { apiClient, ApiError } from "@/lib/api";
import {
  isSessionForWallet,
  isSessionMessage,
  msUntilSessionEnds,
  oneSignInAtATime,
  sameProfile,
  SESSION_CHANNEL,
  type SessionMessage,
} from "@/lib/auth-session";

export interface UserProfile {
  wallet_address: string;
  role: "USER" | "ORGANIZER" | "SCANNER" | "ADMIN";
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  nickname: string | null;
  created_at?: string;
  profile_complete: boolean;
  session_expires_at?: string | null; // when this sign-in ends (#478)
}

export interface AuthContextValue {
  address: string | undefined;
  isConnected: boolean;
  user: UserProfile | null;
  role: UserProfile["role"] | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  authError: string | null;
  /** The connected wallet's session has been looked up (sign-up then asks to sign when there is none) */
  sessionChecked: boolean;
  signIn: () => Promise<UserProfile | null>;
  loadProfile: () => Promise<UserProfile | null>;
  logout: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

// setTimeout's longest wait; a session longer than that (25 days) is re-checked when it fires
const MAX_TIMER_MS = 2 ** 31 - 1;

function isUserRejection(error: unknown): boolean {
  const e = error as { name?: string; code?: number; cause?: unknown } | null;
  if (!e) return false;
  if (e.name === "UserRejectedRequestError" || e.code === 4001) return true;
  return e.cause ? isUserRejection(e.cause) : false;
}

// Two states make "signed in": the wallet connected in MetaMask, and the API session (a cookie from
// signing the message, shared by every tab). They are kept in step (#478):
// - a sign-in or sign-out in one tab reaches the others, and one sign-in runs at a time, so a single
//   signature signs in every tab;
// - the sign-in ends on time (the API says when), and coming back to a tab checks it again;
// - only the person's own action asks for a signature: connecting a wallet, switching accounts in
//   the tab in front, Sign in, or the sign-up page. A reload or a tab in the background never does;
// - disconnecting, locking or switching accounts in MetaMask ends the sign-in.
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { address, isConnected, isReconnecting } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const { disconnect } = useDisconnect();

  const [user, setUserState] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  // The wallet whose session has been looked up since it connected
  const [checkedFor, setCheckedFor] = useState<string | null>(null);

  // Sign-in in progress and its wallet, shared so concurrent callers don't request a second nonce
  const signInRef = useRef<{ wallet: string; promise: Promise<UserProfile | null> } | null>(null);
  // The wallet this tab is about (lowercase), once wagmi has connected it
  const walletRef = useRef<string | null>(null);
  // The person opened the Connect window since the last connection. Only their own connect asks for a
  // signature: wagmi can report a reload's reconnect as "connecting" too, when it starts before the
  // remembered wallet is read back from storage, so its status can't tell the two apart
  const connectAskedRef = useRef(false);
  const { connectModalOpen } = useConnectModal();
  const channelRef = useRef<BroadcastChannel | null>(null);

  // A profile read again that hasn't changed keeps its object, so pages don't run their effects again
  const setUser = useCallback((next: UserProfile | null) => {
    setUserState((current) => (sameProfile(current, next) ? current : next));
  }, []);

  const tellOtherTabs = useCallback((message: SessionMessage) => {
    try {
      channelRef.current?.postMessage(message);
    } catch {
      // The channel closed with the page
    }
  }, []);

  // The cookie's profile, or null when there is no session or it has ended. Throws when the API
  // can't answer, which says nothing about the session.
  const lookupSession = useCallback(async (): Promise<UserProfile | null> => {
    try {
      return await apiClient<UserProfile>("/api/users/me");
    } catch (error) {
      if (error instanceof ApiError && error.status < 500) return null;
      throw error;
    }
  }, []);
  const readSession = useCallback(() => lookupSession().catch(() => null), [lookupSession]);

  const loadProfile = useCallback(async (): Promise<UserProfile | null> => {
    const profile = await readSession();
    setUser(profile);
    return profile;
  }, [readSession, setUser]);

  // Ends the API session and tells the other tabs. Ending it twice is harmless.
  const endSession = useCallback(async () => {
    try {
      await apiClient("/api/auth/logout", { method: "POST" });
    } catch (err) {
      console.error("Logout request failed: ", err);
    }
    tellOtherTabs({ type: "signed-out" });
  }, [tellOtherTabs]);

  const signIn = useCallback((): Promise<UserProfile | null> => {
    if (!address) {
      setAuthError("Wallet address is not available.");
      return Promise.resolve(null);
    }

    const wallet = address.toLowerCase();
    // The same wallet's sign-in is shared; a switch in MetaMask meanwhile starts its own
    if (signInRef.current?.wallet === wallet) return signInRef.current.promise;
    const stillThisWallet = () => walletRef.current === null || walletRef.current === wallet;

    const run = async (): Promise<UserProfile | null> => {
      setAuthError(null);
      setIsLoading(true);
      try {
        return await oneSignInAtATime(async () => {
          if (!stillThisWallet()) return null; // switched away while waiting for the other tab
          // A session for this wallet already (made by another tab while this one waited): use it
          const existing = await readSession();
          if (isSessionForWallet(existing, wallet)) {
            setUser(existing);
            return existing;
          }

          const { nonce } = await apiClient<{ nonce: string }>(`/api/auth/nonce?wallet=${wallet}`);
          const message = `Sign this message to authenticate with NFTokenPass.\n\nNonce: ${nonce}`;
          const signature = await signMessageAsync({ message });

          await apiClient("/api/auth/verify", {
            method: "POST",
            data: { wallet, signature },
          });

          const profile = await loadProfile();
          tellOtherTabs({ type: "signed-in", wallet });
          return profile;
        });
      } catch (error) {
        // A sign-in for a wallet MetaMask has since switched away from says nothing about this one
        if (stillThisWallet()) {
          if (isUserRejection(error)) {
            setAuthError("Signature request was rejected.");
          } else {
            setAuthError(error instanceof Error ? error.message : "An error occurred during sign-in.");
          }
          setUser(null);
        }
        return null;
      } finally {
        if (signInRef.current?.promise === promise) {
          signInRef.current = null;
          setIsLoading(false);
        }
      }
    };

    const promise = run();
    signInRef.current = { wallet, promise };
    return promise;
  }, [address, signMessageAsync, readSession, loadProfile, setUser, tellOtherTabs]);

  // MetaMask disconnecting the site or locking ends the sign-in
  const onDisconnect = useCallback(() => {
    void endSession();
  }, [endSession]);
  useAccountEffect({ onDisconnect });

  useEffect(() => {
    if (connectModalOpen) connectAskedRef.current = true;
  }, [connectModalOpen]);

  // On connect, reload or account switch: use the session if it is this wallet's
  useEffect(() => {
    if (!isConnected || !address) {
      walletRef.current = null;
      setUser(null);
      setAuthError(null);
      setCheckedFor(null);
      return;
    }

    // After a refresh, wagmi gives the remembered wallet's address while it is still reconnecting
    // it, before the wallet can sign: a sign-in started now fails without reaching it (#382)
    if (isReconnecting) return;

    const wallet = address.toLowerCase();
    if (walletRef.current === wallet) return;
    const switched = walletRef.current !== null;
    walletRef.current = wallet;
    // Connected by the person through the Connect window, not put back by wagmi after a reload
    const justConnected = !switched && connectAskedRef.current;
    connectAskedRef.current = false;
    // MetaMask switches the account in every tab at once: only the tab in front acts on it
    const inFront = document.visibilityState === "visible";

    setUser(null);
    setAuthError(null);
    setCheckedFor(null);

    void (async () => {
      // A switch ends the previous wallet's sign-in, so switching back asks to sign again
      if (switched && inFront) await endSession();
      let profile: UserProfile | null = null;
      if (!switched) {
        try {
          profile = await lookupSession();
        } catch {
          // The API is down: say so, with Sign in to try again, rather than look signed out
          if (walletRef.current !== wallet) return;
          setAuthError("The API couldn't be reached.");
          setCheckedFor(wallet);
          return;
        }
      }
      if (walletRef.current !== wallet) return; // switched again meanwhile
      if (isSessionForWallet(profile, wallet)) setUser(profile);
      else if (justConnected || (switched && inFront)) void signIn();
      setCheckedFor(wallet);
    })();
  }, [isConnected, isReconnecting, address, signIn, lookupSession, endSession, setUser]);

  // Coming back to a tab: the session may have ended, or been made or ended in another tab
  useEffect(() => {
    function recheck() {
      const wallet = walletRef.current;
      if (document.visibilityState !== "visible" || !wallet || signInRef.current) return;
      // An API that can't answer leaves things as they are
      void lookupSession().then(async (profile) => {
        if (walletRef.current !== wallet || signInRef.current) return;
        // Left by a wallet MetaMask no longer shows (it switched while no tab was in front)
        if (profile && !isSessionForWallet(profile, wallet)) await endSession();
        setUser(isSessionForWallet(profile, wallet) ? profile : null);
      }, () => {});
    }
    document.addEventListener("visibilitychange", recheck);
    return () => document.removeEventListener("visibilitychange", recheck);
  }, [lookupSession, endSession, setUser]);

  // The other tabs' news: a sign-in for this wallet uses the same cookie; a sign-out ended it
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(SESSION_CHANNEL);
    channelRef.current = channel;
    channel.onmessage = ({ data }: MessageEvent) => {
      if (!isSessionMessage(data)) return;
      if (data.type === "signed-out") {
        setUser(null);
        return;
      }
      const wallet = walletRef.current;
      if (!wallet || data.wallet !== wallet || signInRef.current) return;
      void readSession().then((profile) => {
        if (walletRef.current !== wallet || !isSessionForWallet(profile, wallet)) return;
        setUser(profile);
        setAuthError(null);
      });
    };
    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, [readSession, setUser]);

  // The sign-in ends when the API says, with nothing shown as signed in after that
  useEffect(() => {
    const left = msUntilSessionEnds(user);
    if (left === null) return;
    const timer = setTimeout(() => {
      if (msUntilSessionEnds(user) === 0) setUser(null);
    }, Math.min(left, MAX_TIMER_MS));
    return () => clearTimeout(timer);
  }, [user, setUser]);

  useEffect(() => {
    const handleSessionExpired = () => setUser(null);
    window.addEventListener("auth:session-expired", handleSessionExpired);
    return () => window.removeEventListener("auth:session-expired", handleSessionExpired);
  }, [setUser]);

  // Signing out ends the session even when nobody is signed in (connected only), then disconnects
  const logout = useCallback(async () => {
    await endSession();
    setUser(null);
    setAuthError(null);
    disconnect();
  }, [endSession, setUser, disconnect]);

  // Right after a switch, `user` can still hold the previous wallet's profile for a render
  // (pages' effects run before this provider's reset), so only share it while it matches
  const currentUser = isSessionForWallet(user, address) ? user : null;
  const sessionChecked = checkedFor !== null && checkedFor === address?.toLowerCase();

  const value = useMemo<AuthContextValue>(
    () => ({
      address,
      isConnected,
      user: currentUser,
      role: currentUser?.role ?? null,
      isAuthenticated: Boolean(currentUser),
      isLoading,
      authError,
      sessionChecked,
      signIn,
      loadProfile,
      logout,
    }),
    [address, isConnected, currentUser, isLoading, authError, sessionChecked, signIn, loadProfile, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
