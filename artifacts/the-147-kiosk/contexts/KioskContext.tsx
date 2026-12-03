/**
 * KioskContext for the standalone Kiosk app.
 *
 * Unlike the main app's KioskContext (which has enable/disable toggle),
 * this one is always-on. The kiosk app IS the kiosk — no PIN, no toggle.
 * It just manages attract screen visibility and the idle timer.
 */
import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useCallback,
  useRef,
  ReactNode,
} from "react";
import { trackKioskEvent } from "@/lib/analytics";

// 35 seconds idle, then the existing 10-second Continue warning: 45 total.
const IDLE_TIMEOUT_MS = 45_000;
const IDLE_WARNING_MS = 10_000;

interface KioskContextValue {
  attractVisible: boolean;
  idlePromptVisible: boolean;
  idleSecondsRemaining: number;
  dismissAttract: () => void;
  showAttract: () => void;
  resetIdle: () => void;
  endIdleSession: () => void;
  setOnIdle: (fn: (() => void) | null) => void;
  /** True while a payment is submitting, recovering or unresolved. Blocks idle reset, session end and attract. */
  paymentLocked: boolean;
  setPaymentLocked: (locked: boolean) => void;
}

const KioskContext = createContext<KioskContextValue | null>(null);

export function KioskProvider({ children }: { children: ReactNode }) {
  const [attractVisible, setAttractVisible] = useState(true);
  const [idlePromptVisible, setIdlePromptVisible] = useState(false);
  const [idleSecondsRemaining, setIdleSecondsRemaining] = useState(IDLE_WARNING_MS / 1000);
  // Locked from first render until the payment provider finishes restoring storage.
  const [paymentLocked, setPaymentLockedState] = useState(true);
  const paymentLockedRef = useRef(true);
  const onIdleRef = useRef<(() => void) | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const warningTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    if (warningTimerRef.current) clearTimeout(warningTimerRef.current);
    if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
    idleTimerRef.current = null;
    warningTimerRef.current = null;
    countdownTimerRef.current = null;
  }, []);

  const finishIdleSession = useCallback((reason: "timeout" | "start_over") => {
    if (paymentLockedRef.current) { clearIdleTimer(); setIdlePromptVisible(false); return; }
    trackKioskEvent("kiosk_idle_session_ended", { reason });
    clearIdleTimer();
    setIdlePromptVisible(false);
    try {
      onIdleRef.current?.();
    } catch {}
    setAttractVisible(true);
  }, [clearIdleTimer]);

  const endIdleSession = useCallback(() => finishIdleSession("start_over"), [finishIdleSession]);

  const armIdleTimer = useCallback(() => {
    clearIdleTimer();
    setIdlePromptVisible(false);
    setIdleSecondsRemaining(IDLE_WARNING_MS / 1000);
    if (attractVisible || paymentLocked) return;
    idleTimerRef.current = setTimeout(() => {
      trackKioskEvent("kiosk_idle_warning_shown");
      setIdlePromptVisible(true);
      setIdleSecondsRemaining(IDLE_WARNING_MS / 1000);
      countdownTimerRef.current = setInterval(() => {
        setIdleSecondsRemaining((seconds) => Math.max(0, seconds - 1));
      }, 1_000);
      warningTimerRef.current = setTimeout(() => finishIdleSession("timeout"), IDLE_WARNING_MS);
    }, IDLE_TIMEOUT_MS - IDLE_WARNING_MS);
  }, [attractVisible, paymentLocked, clearIdleTimer, finishIdleSession]);

  useEffect(() => {
    armIdleTimer();
    return () => clearIdleTimer();
  }, [armIdleTimer, clearIdleTimer]);

  const resetIdle = useCallback(() => {
    if (idlePromptVisible) trackKioskEvent("kiosk_idle_continued");
    armIdleTimer();
  }, [armIdleTimer, idlePromptVisible]);

  const dismissAttract = useCallback(() => {
    trackKioskEvent("kiosk_session_started");
    setAttractVisible(false);
  }, []);

  const showAttract = useCallback(() => {
    if (paymentLockedRef.current) return;
    setAttractVisible(true);
    setIdlePromptVisible(false);
    clearIdleTimer();
  }, [clearIdleTimer]);

  const setOnIdle = useCallback((fn: (() => void) | null) => {
    onIdleRef.current = fn;
  }, []);

  const setPaymentLocked = useCallback((locked: boolean) => {
    paymentLockedRef.current = locked;
    setPaymentLockedState(locked);
  }, []);

  const value = useMemo<KioskContextValue>(
    () => ({
      attractVisible,
      idlePromptVisible,
      idleSecondsRemaining,
      dismissAttract,
      showAttract,
      resetIdle,
      endIdleSession,
      setOnIdle,
      paymentLocked,
      setPaymentLocked,
    }),
    [attractVisible, idlePromptVisible, idleSecondsRemaining, dismissAttract, showAttract, resetIdle, endIdleSession, setOnIdle, paymentLocked, setPaymentLocked]
  );

  return <KioskContext.Provider value={value}>{children}</KioskContext.Provider>;
}

export function useKiosk() {
  const ctx = useContext(KioskContext);
  if (!ctx) throw new Error("useKiosk must be used within a KioskProvider");
  return ctx;
}
