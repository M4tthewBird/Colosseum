import { useEffect, useState } from 'react';

const readClock = () => Date.now();

/** Current time in ms, ticking every second while `active`. */
export function useNow(active = true, intervalMs = 1000): number {
  const [now, setNow] = useState(readClock);
  // Switched on after a pause, the last tick can be minutes old: a rest of 3:00 would first read
  // 12:40. Catch up before anything is drawn.
  const [ticking, setTicking] = useState(active);
  if (ticking !== active) {
    setTicking(active);
    if (active) setNow(readClock());
  }
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(readClock()), intervalMs);
    return () => clearInterval(id);
  }, [active, intervalMs]);
  return now;
}
