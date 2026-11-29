import { type CollectionEntry, getCollection } from 'astro:content';

// Relatos de un libro ya ordenados por `order` (numérico). La parte pura no muta lo que recibe.
type StoryLike = { data: { book: { id: string }; order: number } };

export const sortStoriesOfBook = <T extends StoryLike>(
  entries: readonly T[],
  bookId: string,
): T[] =>
  entries
    .filter((entry) => entry.data.book.id === bookId)
    .sort((a, b) => a.data.order - b.data.order);

export const getStoriesByBook = async (bookId: string): Promise<CollectionEntry<'stories'>[]> =>
  sortStoriesOfBook(await getCollection('stories'), bookId);
