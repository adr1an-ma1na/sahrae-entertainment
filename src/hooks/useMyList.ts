import { useState, useEffect } from 'react';
import { MediaItem } from '../services/tmdb';
import { useAuth } from './useAuth';
import { adoptOrphans } from '../services/orphanLists';

/**
 * "My List" stored on-device, scoped to the signed-in user + active profile
 * (falls back to a shared local scope when nobody is signed in).
 *
 * One list, however many screens show it (QA, 2026-12-10): each screen holding the
 * hook used to keep its own copy and write it back whole, so adding a title from the
 * Home banner after adding one from a film's page saved only the second, and the
 * My List page said "empty" with a title in it. Now every change reads the saved
 * list, changes it, saves it and tells every screen to read it again.
 */

function scopeKey(uid?: string, profileId?: string): string {
  if (uid && profileId) return `${uid}_${profileId}`;
  if (uid) return uid;
  return 'local';
}
const storageKey = (scope: string) => `sahrae_my_list_${scope}`;
export const MY_LIST_EVENT = 'sahrae:mylist';

function readList(key: string): MediaItem[] {
  try {
    const l = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(l) ? l : [];
  } catch { return []; }
}

export function useMyList() {
  const [myList, setMyList] = useState<MediaItem[]>([]);
  const { user, activeProfile, profiles } = useAuth();
  const onlyProfile = profiles.length <= 1;
  const key = storageKey(scopeKey(user?.uid, activeProfile?.id));

  useEffect(() => {
    const load = () => {
      // As Continue Watching: a one-profile account's list under an older profile id
      // (only for a list never saved here; see orphanLists).
      if (onlyProfile && user?.uid && activeProfile?.id) {
        try { setMyList(adoptOrphans(localStorage, 'sahrae_my_list_', user.uid, key) as MediaItem[]); return; } catch { /* storage unavailable */ }
      }
      setMyList(readList(key));
    };
    load();
    // Another screen changed the list, or the account sync merged titles in (services/cloudSync.ts).
    window.addEventListener(MY_LIST_EVENT, load);
    return () => window.removeEventListener(MY_LIST_EVENT, load);
  }, [key, user?.uid, activeProfile?.id, onlyProfile]);

  const toggleMyList = (item: MediaItem) => {
    const now = readList(key);
    const updated = now.some((p) => p.id === item.id)
      ? now.filter((p) => p.id !== item.id)
      : [{
          id: item.id,
          title: item.title,
          name: item.name,
          overview: item.overview || '',
          poster_path: item.poster_path,
          backdrop_path: item.backdrop_path,
          media_type: item.media_type || (item.name ? 'tv' : 'movie'),
          release_date: item.release_date,
          first_air_date: item.first_air_date,
          addedAt: new Date().toISOString(),
        } as unknown as MediaItem, ...now];
    try {
      localStorage.setItem(key, JSON.stringify(updated));
    } catch (e) {
      console.error('Failed to save my list', e);
    }
    setMyList(updated);
    window.dispatchEvent(new Event(MY_LIST_EVENT));
  };

  const isInMyList = (id: number) => myList.some((p) => p.id === id);

  return { myList, toggleMyList, isInMyList };
}
