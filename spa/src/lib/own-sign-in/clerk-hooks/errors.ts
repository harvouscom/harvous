/** Stands in for `@clerk/clerk-react/errors`. Nothing here ever throws one of Clerk's errors. */
export const isClerkAPIResponseError = (_error: unknown): boolean => false;
