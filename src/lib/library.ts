import { createLocalStore } from "./localStore";
import { SORT_OPTIONS, type SortOption } from "./catalogSearch";

export type LibraryStatus = "want" | "playing" | "completed" | "abandoned";

export const STATUS_LABELS: Record<LibraryStatus, string> = {
  want: "Backlog",
  playing: "Playing",
  completed: "Completed",
  abandoned: "Dropped",
};

export const STATUS_OPTIONS: { value: LibraryStatus; label: string }[] = (
  Object.entries(STATUS_LABELS) as [LibraryStatus, string][]
).map(([value, label]) => ({ value, label }));

export type LibraryEntry = {
  id: string;
  title: string;
  console: string | null;
  developer: string | null;
  publisher: string | null;
  releaseYear: number | null;
  releaseMonth: number | null;
  status: LibraryStatus;
  userRating: number | null;
  notes: string;
  addedAt: string;
  updatedAt: string;
  // Set the moment status becomes "completed", cleared the moment it stops
  // being "completed" - so it's specifically "when did this become
  // completed", not "when was this entry last touched at all" (that's
  // already what updatedAt means). Null for anything never completed, and
  // for entries saved before this field existed - there's no way to
  // recover that date for those, so null (sorts to the end, see
  // sortByDateCompleted) is the honest answer rather than a guess.
  completedAt: string | null;
};

export type LibraryEntryInput = Pick<
  LibraryEntry,
  "id" | "title" | "console" | "developer" | "publisher" | "releaseYear" | "releaseMonth"
>;

const store = createLocalStore<LibraryEntry>(
  "retroexplore:library:v1",
  "retroexplore:library:change",
  // Entries saved before `console` was tracked on the Library don't have it -
  // every base title at the time was Game Boy, so that's a safe backfill.
  // Entries saved before `releaseMonth` existed just don't have it - null
  // (year-only) is the correct read for those regardless.
  (entry) => ({
    ...entry,
    console: entry.console ?? "Game Boy",
    releaseMonth: entry.releaseMonth ?? null,
    completedAt: entry.completedAt ?? null,
  })
);

export function getLibrary(): LibraryEntry[] {
  return store.readAll();
}

export function subscribeToLibrary(callback: () => void): () => void {
  return store.subscribe(callback);
}

export function replaceLibrary(entries: LibraryEntry[]): void {
  store.writeAll(entries);
}

export function isInLibrary(id: string): boolean {
  return store.readAll().some((entry) => entry.id === id);
}

export function addToLibrary(game: LibraryEntryInput, status: LibraryStatus = "want"): void {
  const entries = store.readAll();
  if (entries.some((entry) => entry.id === game.id)) return;
  const now = new Date().toISOString();
  store.writeAll([
    ...entries,
    {
      ...game,
      status,
      userRating: null,
      notes: "",
      addedAt: now,
      updatedAt: now,
      completedAt: status === "completed" ? now : null,
    },
  ]);
}

export function removeFromLibrary(id: string): void {
  store.writeAll(store.readAll().filter((entry) => entry.id !== id));
}

export function updateEntry(
  id: string,
  patch: Partial<Pick<LibraryEntry, "status" | "userRating" | "notes">>
): void {
  const entries = store.readAll();
  const index = entries.findIndex((entry) => entry.id === id);
  if (index === -1) return;
  const next = [...entries];
  const current = next[index];

  // Only touches completedAt on an actual status change - not on a rating
  // or notes edit, and not on re-saving the status it already had - so it
  // stays "the moment this became completed", not "the last time this
  // entry's status field happened to be written".
  let completedAt = current.completedAt;
  if (patch.status && patch.status !== current.status) {
    completedAt = patch.status === "completed" ? new Date().toISOString() : null;
  }

  next[index] = { ...current, ...patch, completedAt, updatedAt: new Date().toISOString() };
  store.writeAll(next);
}

// The Library adds sort dimensions the base catalog doesn't have (your own
// rating, when you added it), layered on top of the shared search/console/sort
// core rather than forking it. Both are Library-only - the base catalog has
// no "added" or "rating" concept, since those are about your relationship to
// the game, not the game itself.
export type LibrarySortOption =
  | SortOption
  | "rating"
  | "-rating"
  | "addedAt"
  | "-addedAt"
  | "completedAt"
  | "-completedAt";

export const LIBRARY_SORT_OPTIONS: { value: LibrarySortOption; label: string }[] = [
  ...SORT_OPTIONS,
  { value: "-rating", label: "My rating (high to low)" },
  { value: "rating", label: "My rating (low to high)" },
  { value: "-addedAt", label: "Added to Lib (recent to old)" },
  { value: "addedAt", label: "Added to Lib (old to recent)" },
  { value: "-completedAt", label: "Date completed (recent to old)" },
  { value: "completedAt", label: "Date completed (old to recent)" },
];

const VALID_LIBRARY_SORTS: LibrarySortOption[] = LIBRARY_SORT_OPTIONS.map((option) => option.value);

export function parseLibrarySortParam(value: string | null): LibrarySortOption {
  return VALID_LIBRARY_SORTS.includes(value as LibrarySortOption) ? (value as LibrarySortOption) : "title";
}

export function isRatingSort(sort: LibrarySortOption): sort is "rating" | "-rating" {
  return sort === "rating" || sort === "-rating";
}

export function sortByRating<T extends { userRating: number | null }>(entries: T[], sort: LibrarySortOption): T[] {
  return [...entries].sort((a, b) => {
    const diff = (a.userRating ?? 0) - (b.userRating ?? 0);
    return sort === "rating" ? diff : -diff;
  });
}

export function isDateAddedSort(sort: LibrarySortOption): sort is "addedAt" | "-addedAt" {
  return sort === "addedAt" || sort === "-addedAt";
}

export function sortByDateAdded<T extends { addedAt: string }>(entries: T[], sort: LibrarySortOption): T[] {
  return [...entries].sort((a, b) => {
    const diff = a.addedAt.localeCompare(b.addedAt);
    return sort === "addedAt" ? diff : -diff;
  });
}

export function isDateCompletedSort(sort: LibrarySortOption): sort is "completedAt" | "-completedAt" {
  return sort === "completedAt" || sort === "-completedAt";
}

// Never-completed (or completed before this field existed) entries sort to
// the end regardless of direction - same "missing sorts last either way"
// rule the release-date and time-to-beat sorts already use elsewhere.
export function sortByDateCompleted<T extends { completedAt: string | null }>(
  entries: T[],
  sort: LibrarySortOption
): T[] {
  return [...entries].sort((a, b) => {
    if (a.completedAt === null && b.completedAt === null) return 0;
    if (a.completedAt === null) return 1;
    if (b.completedAt === null) return -1;
    const diff = a.completedAt.localeCompare(b.completedAt);
    return sort === "completedAt" ? diff : -diff;
  });
}
