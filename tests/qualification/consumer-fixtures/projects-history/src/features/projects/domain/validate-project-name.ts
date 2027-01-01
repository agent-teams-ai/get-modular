export function validateProjectName(value: string): string | null {
  const name = value.trim();
  return name.length === 0 ? null : name;
}
