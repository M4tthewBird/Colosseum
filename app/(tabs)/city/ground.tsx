/**
 * City → a training ground (ludus or tribe) or your house, as a grid you build on.
 * `place` opens it with that piece already picked (a "Build" elsewhere lands here).
 * Without an `id` (a bare link) it opens your own ludus or your home gym's tribe; without one, the
 * place where you get it.
 */
import { Redirect, useLocalSearchParams } from 'expo-router';

import { useMyLudus } from '@/features/game/api';
import { PaintedGround } from '@/features/game/city/PaintedGround';
import { useData } from '@/stores/data';

export default function Ground() {
  const { kind, id, place } = useLocalSearchParams<{
    kind?: string;
    id?: string;
    place?: string;
  }>();
  const k = kind === 'gym' || kind === 'home' ? kind : 'ludus';
  const ludus = useMyLudus().data;
  const homeGym = useData((s) => s.profile?.home_gym_id ?? null);
  const own = k === 'ludus' ? (ludus?.id ?? null) : k === 'gym' ? homeGym : null;
  if (!id && k === 'ludus' && ludus === null) return <Redirect href="/city/ludus" />;
  if (!id && k === 'gym' && !homeGym) return <Redirect href="/city/colosseum" />;
  return (
    <PaintedGround kind={k} id={k === 'home' ? null : (id ?? own)} initialPlace={place ?? null} />
  );
}
