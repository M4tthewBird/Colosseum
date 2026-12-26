/**
 * Rings when rest is over, wherever in the app you are: a workout can be minimized while you rest.
 * Mounted once. The workout screen only shows the countdown.
 */
import { usePathname } from 'expo-router';
import { useEffect, useRef } from 'react';

import { toast } from '@/stores/ui';
import { useWorkout } from '@/stores/workout';
import { restAlert } from './actions';

/** Rest that ended longer ago than this (the phone was locked, the app closed) ends in silence. */
const LATE_MS = 60000;

export function RestAlarm() {
  const restEndsAt = useWorkout((s) => s.restEndsAt);
  const pathname = usePathname();
  const path = useRef(pathname);
  useEffect(() => {
    path.current = pathname;
  }, [pathname]);

  useEffect(() => {
    if (!restEndsAt) return;
    const timer = setTimeout(
      () => {
        const w = useWorkout.getState();
        if (w.restEndsAt !== restEndsAt) return;
        w.stopRest();
        if (Date.now() - restEndsAt > LATE_MS) return;
        restAlert();
        // Elsewhere in the app the bar that flashes is not in sight, and iPhones do not vibrate.
        if (!path.current.includes('/workout/')) toast('Rest is over. Next set!', true);
      },
      Math.max(0, restEndsAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [restEndsAt]);
  return null;
}
