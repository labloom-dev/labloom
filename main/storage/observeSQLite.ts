import { type Database } from "better-sqlite3";

export function observeSQLite(database: Database, failure: (error: unknown) => unknown, stopWrite: () => void): void {
    function watch<Args extends unknown[], Result>(action: (...args: Args) => Result, writing = false): (...args: Args) => Result {
        return (...args) => {
            if (writing) stopWrite();
            try {
                return action(...args);
            }
            catch (error) {
                throw failure(error);
            }
        };
    }
    const native = Object.getPrototypeOf(database) as Database;
    database.prepare = watch((sql: string) => {
        const statement = native.prepare.call(database, sql);
        const prototype = Object.getPrototypeOf(statement) as typeof statement;
        const writing = !statement.readonly;
        statement.run = watch((...args) => prototype.run.apply(statement, args), writing);
        statement.get = watch((...args) => prototype.get.apply(statement, args), writing);
        statement.all = watch((...args) => prototype.all.apply(statement, args), writing);
        return statement;
    }) as Database["prepare"];
    database.exec = watch((sql: string) => native.exec.call(database, sql), true) as Database["exec"];
}