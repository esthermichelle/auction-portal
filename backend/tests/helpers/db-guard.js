export async function assertTestDatabase(
  client,
  nodeEnv = process.env.NODE_ENV,
) {
  if (nodeEnv !== 'test') {
    throw new Error(
      `Refusing to run test database operations when NODE_ENV="${nodeEnv ?? ''}" (must be "test").`,
    );
  }

  const { rows } = await client.query('SELECT current_database() AS db_name');
  const dbName = rows[0]?.db_name;

  if (typeof dbName !== 'string' || !dbName.endsWith('_test')) {
    throw new Error(
      `Refusing to touch database "${dbName ?? 'unknown'}": test operations require a database name ending in "_test".`,
    );
  }

  return dbName;
}
