/** Types for the commit guard, so the tests can import its pure checks. */
export const SECRET_NAME: RegExp;
export function secretValues(envText: string): Set<string>;
export function problemsIn(f: string, text: string, localValues: Set<string>): string[];
export function isEntry(entry: string | undefined, self?: string): boolean;
