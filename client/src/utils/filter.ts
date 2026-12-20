export function matchesFilter(name: string, query: string): boolean {
  return name.toLocaleLowerCase('en-US').includes(query.toLocaleLowerCase('en-US'));
}
