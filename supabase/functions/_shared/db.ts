/**
 * PostgREST gömülü ilişki yardımcıları.
 *
 * `select("*, characters(slug)")` gibi bir sorguda supabase-js tip tanımı
 * gömülü ilişkiyi HER ZAMAN dizi olarak yazar; oysa to-one bir yabancı
 * anahtarda çalışma zamanında tek nesne döner. İkisini de karşılayan tek
 * bir yerimiz olsun ki her çağrı noktasında ayrı `as never` yazmayalım.
 */
export function one<T>(relation: T | T[] | null | undefined): T | null {
  if (relation == null) return null;
  return Array.isArray(relation) ? (relation[0] ?? null) : relation;
}

/** Zorunlu ilişki: yoksa içerik/şema hatasıdır, sessizce geçilmez. */
export function requireOne<T>(
  relation: T | T[] | null | undefined,
  what: string,
): T {
  const value = one(relation);
  if (value == null) throw new Error(`MISSING_RELATION: ${what}`);
  return value;
}
