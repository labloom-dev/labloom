import { createOperations, type Operation } from "../shared/operations";

const listeners = new Set<(rows: Operation[]) => void>();
const operations = createOperations(rows => {
    for (const listener of listeners) listener(rows);
});
export const { queueOperation, reset, list, clearFinished, cancel } = operations;
export function subscribe(listener: (rows: Operation[]) => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}