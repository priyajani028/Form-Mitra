/** Types for the password hasher, so the tests can import it. */
export function hashPassword(password: string, salt?: Buffer): Promise<string>;
