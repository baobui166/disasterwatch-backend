// Whether a write was refused by the named unique index (MongoDB error 11000).
export const isDuplicateKey = (error: unknown, indexName: string): boolean =>
  typeof error === "object" &&
  error !== null &&
  (error as { code?: unknown }).code === 11000 &&
  String((error as { message?: unknown }).message).includes(indexName);
