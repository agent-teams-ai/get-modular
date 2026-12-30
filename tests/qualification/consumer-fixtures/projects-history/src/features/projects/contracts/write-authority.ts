/** Owned by the session: revoke and commit share this same ordered boundary. */
export type ProjectWriteAuthority = Readonly<{
  canWrite: (projectId: string) => boolean;
  commit: <T>(projectId: string, signal: AbortSignal, action: () => Promise<T>) => Promise<
    { readonly kind: "forbidden" } | { readonly kind: "authorized"; readonly value: T }
  >;
}>;
