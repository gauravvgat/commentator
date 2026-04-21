declare module 'bun:sqlite' {
  interface Statement {
    run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint };
    get<T = unknown>(...params: unknown[]): T | null;
    all<T = unknown>(...params: unknown[]): T[];
  }

  export class Database {
    constructor(filename?: string, options?: {
      create?: boolean;
      readonly?: boolean;
      strict?: boolean;
      safeIntegers?: boolean;
    });

    exec(sql: string): void;
    prepare(sql: string): Statement;
    close(): void;
  }
}
