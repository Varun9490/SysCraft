"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { isNative } from "@/lib/catchup/native";

/**
 * In the Capacitor APK the static site opens at "/". Send native users
 * straight into the Catch Up deck while leaving the marketing site untouched
 * on the web.
 */
export function NativeEntry() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    void isNative().then((native) => {
      if (!cancelled && native && pathname === "/") router.replace("/catchup.html");
    });
    return () => {
      cancelled = true;
    };
  }, [pathname, router]);

  return null;
}
