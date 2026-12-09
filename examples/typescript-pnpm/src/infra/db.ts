// I/O lives at the edges. Only this layer talks to the database.
export interface Db {
  insert(table: unknown, row: unknown): Promise<void>;
}
