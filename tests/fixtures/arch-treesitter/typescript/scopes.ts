export function outer(): number {
  function inner(): number {
    const local = 1;
    return local;
  }
  const value = inner();
  return value;
}
