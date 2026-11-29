/** The local database route tests use. Refuses anything that is not on this machine. */
export function testDbUrl(): string {
  const url =
    process.env.TEST_DB_URL ?? "postgres://postgres@localhost:54329/sfs_test";
  const host = new URL(url).hostname;
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
    throw new Error(
      `Route tests only run against a local database; TEST_DB_URL points at "${host}".`,
    );
  }
  return url;
}
