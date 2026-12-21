const normalize = (s: string) => s.toLocaleLowerCase('en-US');

export function filterByName<T>(items: readonly T[], query: string, name: (item: T) => string): T[] {
  const q = normalize(query);
  const prefix: T[] = [];
  const inside: T[] = [];
  for (const item of items) {
    const index = normalize(name(item)).indexOf(q);
    if (index === 0) prefix.push(item);
    else if (index > 0) inside.push(item);
  }
  return [...prefix, ...inside];
}
