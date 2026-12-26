import { useQuery } from '@tanstack/react-query';
import { MapPin, Plus } from '@/components/icons';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import { FillButton } from '@/components/Buttons';
import { FormField, FormGroup } from '@/components/Form';
import { ListGroup, ListRow } from '@/components/List';
import { SearchField } from '@/components/SearchField';
import { Sheet } from '@/components/Sheet';
import { searchGyms, useGymCities } from '@/features/social/api';
import { canonicalCity, normalizeCity, suggestCities } from '@/lib/cities';
import type { Gym } from '@/lib/types';
import { colors, type } from '@/theme/tokens';

export type GymChoice = Gym | { name: string; city: string };

/** Searchable sheet of gyms with "Add new gym" (name + city). */
export function GymPicker({
  visible,
  onClose,
  onPick,
  title = 'Home gym',
  hint = 'The place you train at most.',
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (g: GymChoice) => void;
  title?: string;
  hint?: string;
}) {
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [cityFocused, setCityFocused] = useState(false);
  const knownCities = useGymCities(visible && adding);
  const citySuggestions = useMemo(() => {
    const list = suggestCities(city, knownCities.data ?? []);
    // Hide the list once the typed text is exactly a suggestion.
    return list.length === 1 && normalizeCity(list[0]) === normalizeCity(city) ? [] : list;
  }, [city, knownCities.data]);
  const gyms = useQuery({
    queryKey: ['gyms', q],
    queryFn: () => searchGyms(q),
    enabled: visible,
  });

  // Someone may have added it already: a second one would split its members in two.
  const typed = name.trim();
  const same = useQuery({
    queryKey: ['gyms', typed],
    queryFn: () => searchGyms(typed),
    enabled: visible && adding && typed.length >= 3,
  });
  const twins = adding && typed.length >= 3 ? (same.data ?? []).slice(0, 3) : [];

  const close = () => {
    setAdding(false);
    onClose();
  };

  if (adding) {
    return (
      <Sheet
        visible={visible}
        onClose={() => setAdding(false)}
        title="New gym"
        doneLabel="Add"
        doneDisabled={name.trim().length < 2}
        onDone={() => {
          onPick({ name: typed, city: canonicalCity(city, knownCities.data) });
          setAdding(false);
          setName('');
          setCity('');
          onClose();
        }}
      >
        <FormGroup>
          <FormField
            label="Name"
            value={name}
            onChangeText={setName}
            placeholder="Gym name"
            autoFocus
          />
          <FormField
            label="City"
            value={city}
            onChangeText={setCity}
            placeholder="Start typing, e.g. Brno"
            onFocus={() => setCityFocused(true)}
            onBlur={() => setTimeout(() => setCityFocused(false), 150)}
            autoComplete="off"
            autoCorrect={false}
          />
        </FormGroup>
        {cityFocused && citySuggestions.length > 0 ? (
          <ListGroup>
            {citySuggestions.map((c) => (
              <ListRow
                key={c}
                height={46}
                chevron={false}
                left={<MapPin size={16} color={colors.text2} strokeWidth={2} />}
                title={<Text style={[type.body, { fontSize: 16 }]}>{c}</Text>}
                accessibilityLabel={`Use ${c}`}
                onPress={() => {
                  setCity(c);
                  setCityFocused(false);
                }}
              />
            ))}
          </ListGroup>
        ) : null}
        {twins.length > 0 ? (
          <View style={{ gap: 8 }}>
            <Text style={[type.caption, { paddingHorizontal: 4 }]}>
              Already in Colosseum. Is it one of these?
            </Text>
            <ListGroup>
              {twins.map((g) => (
                <ListRow
                  key={g.id}
                  height={56}
                  chevron={false}
                  title={g.name}
                  subtitle={g.city ?? undefined}
                  accessibilityLabel={`Use ${g.name}${g.city ? ` in ${g.city}` : ''}`}
                  onPress={() => {
                    onPick(g);
                    setName('');
                    setCity('');
                    close();
                  }}
                />
              ))}
            </ListGroup>
          </View>
        ) : null}
      </Sheet>
    );
  }

  return (
    <Sheet visible={visible} onClose={close} title={title}>
      <Text style={type.caption}>{hint}</Text>
      <SearchField placeholder="Search gyms" value={q} onChangeText={setQ} />
      {gyms.isLoading ? (
        <ActivityIndicator color={colors.text2} />
      ) : gyms.data && gyms.data.length > 0 ? (
        <ListGroup>
          {gyms.data.map((g) => (
            <ListRow
              key={g.id}
              title={g.name}
              subtitle={g.city ?? undefined}
              height={56}
              chevron={false}
              onPress={() => {
                onPick(g);
                close();
              }}
            />
          ))}
        </ListGroup>
      ) : (
        <View style={{ paddingVertical: 8 }}>
          <Text style={[type.caption, { textAlign: 'center' }]}>
            {gyms.isError ? 'Could not load gyms. Are you online?' : 'No gyms found.'}
          </Text>
        </View>
      )}
      <FillButton
        label="Add new gym"
        icon={Plus}
        onPress={() => {
          setName(q);
          setAdding(true);
        }}
      />
    </Sheet>
  );
}
