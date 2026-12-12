/**
 * Capacitor bridge for the Catch Up app with a graceful web / SSR fallback.
 *
 * Every native SDK is loaded with a dynamic `import()` inside an async function
 * so that Node prerendering and plain browsers never evaluate plugin code.
 * On the web each capability is a no-op (or a localStorage fallback for
 * preferences) and all failures are swallowed.
 */

/** Notification id reserved for the repeating daily study reminder. */
const DAILY_REMINDER_ID = 101;

/** Notification id reserved for the one-shot SRS nudge. */
const SRS_NUDGE_ID = 102;

/** Haptic feedback styles used across the UI. */
export type HapticStyle =
  | "selection"
  | "impactLight"
  | "impactMedium"
  | "notificationSuccess"
  | "notificationWarning";

/** Detect a real Capacitor runtime. Never throws. */
async function onNativePlatform(): Promise<boolean> {
  try {
    const { Capacitor } = await import("@capacitor/core");
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** True when running inside a Capacitor native shell. Safe during SSR. */
export async function isNative(): Promise<boolean> {
  return onNativePlatform();
}

/**
 * Trigger lightweight haptic feedback. No-op in a browser or when the
 * Haptics plugin is unavailable. Capacitor 8 renamed `selection()` to
 * `selectionChanged()`, so both shapes are handled.
 */
export async function haptic(style: HapticStyle): Promise<void> {
  try {
    if (!(await onNativePlatform())) return;
    const { Haptics, ImpactStyle, NotificationType } = await import("@capacitor/haptics");

    switch (style) {
      case "selection": {
        const compatible = Haptics as typeof Haptics & { selection?: () => Promise<void> };
        if (typeof compatible.selection === "function") {
          await compatible.selection();
        } else {
          await Haptics.selectionChanged();
        }
        break;
      }
      case "impactLight":
        await Haptics.impact({ style: ImpactStyle.Light });
        break;
      case "impactMedium":
        await Haptics.impact({ style: ImpactStyle.Medium });
        break;
      case "notificationSuccess":
        await Haptics.notification({ type: NotificationType.Success });
        break;
      case "notificationWarning":
        await Haptics.notification({ type: NotificationType.Warning });
        break;
    }
  } catch (error) {
    console.warn("[catchup/native] haptic failed", error);
  }
}

/**
 * Replace the daily "Catch Up" reminder: cancel id 101, then — when enabled —
 * schedule it at the next occurrence of the given "HH:mm" time, repeating
 * daily. Returns true only when a notification was actually scheduled.
 */
export async function scheduleDailyReminder(time: string, enabled: boolean): Promise<boolean> {
  try {
    if (!(await onNativePlatform())) return false;
    const { LocalNotifications } = await import("@capacitor/local-notifications");

    await LocalNotifications.cancel({ notifications: [{ id: DAILY_REMINDER_ID }] });
    if (!enabled) return false;

    const [hoursRaw, minutesRaw] = time.split(":");
    const hours = Number(hoursRaw);
    const minutes = Number(minutesRaw);
    if (
      !Number.isInteger(hours) ||
      !Number.isInteger(minutes) ||
      hours < 0 ||
      hours > 23 ||
      minutes < 0 ||
      minutes > 59
    ) {
      return false;
    }

    const now = new Date();
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes, 0, 0);
    if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);

    await LocalNotifications.schedule({
      notifications: [
        {
          id: DAILY_REMINDER_ID,
          title: "Catch Up",
          body: "Your system design deck is ready.",
          schedule: { at, repeats: true },
        },
      ],
    });
    return true;
  } catch (error) {
    console.warn("[catchup/native] daily reminder failed", error);
    return false;
  }
}

/** Fire a one-shot id 102 nudge when reviews are waiting. No-op on web. */
export async function scheduleSrsNudge(dueCount: number): Promise<boolean> {
  if (dueCount <= 0) return false;
  try {
    if (!(await onNativePlatform())) return false;
    const { LocalNotifications } = await import("@capacitor/local-notifications");

    await LocalNotifications.cancel({ notifications: [{ id: SRS_NUDGE_ID }] });
    await LocalNotifications.schedule({
      notifications: [
        {
          id: SRS_NUDGE_ID,
          title: "Catch Up",
          body: `You have ${dueCount} system design concept${dueCount === 1 ? "" : "s"} ready to review.`,
          schedule: { at: new Date(Date.now() + 1_000) },
        },
      ],
    });
    return true;
  } catch (error) {
    console.warn("[catchup/native] SRS nudge failed", error);
    return false;
  }
}

/** Match the status bar to the active theme. No-op outside native. */
export async function configureStatusBar(dark: boolean): Promise<void> {
  try {
    if (!(await onNativePlatform())) return;
    const { StatusBar, Style } = await import("@capacitor/status-bar");

    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light });
    await StatusBar.setBackgroundColor({ color: dark ? "#0B1020" : "#FFFFFF" });
    await StatusBar.setOverlaysWebView({ overlay: true });
  } catch (error) {
    console.warn("[catchup/native] status bar configuration failed", error);
  }
}

/** Hide the native launch splash screen. No-op outside native. */
export async function hideSplash(): Promise<void> {
  try {
    if (!(await onNativePlatform())) return;
    const { SplashScreen } = await import("@capacitor/splash-screen");
    await SplashScreen.hide();
  } catch (error) {
    console.warn("[catchup/native] splash screen hide failed", error);
  }
}

/** Read a preference from native storage, or localStorage in a browser. */
export async function getPref(key: string): Promise<string | null> {
  try {
    if (await onNativePlatform()) {
      const { Preferences } = await import("@capacitor/preferences");
      const { value } = await Preferences.get({ key });
      return value ?? null;
    }
  } catch {
    // Fall through to the web fallback below.
  }

  if (typeof window !== "undefined") {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  return null;
}

/** Write a preference to native storage, or localStorage in a browser. */
export async function setPref(key: string, value: string): Promise<void> {
  try {
    if (await onNativePlatform()) {
      const { Preferences } = await import("@capacitor/preferences");
      await Preferences.set({ key, value });
      return;
    }
  } catch {
    // Fall through to the web fallback below.
  }

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Storage may be blocked (private mode / quota); degrade silently.
    }
  }
}
