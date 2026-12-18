import { createOperations, ongoing, type Operation, type OperationHandle, type OperationKind } from "../../../shared/operations";

export const operations = $state<{ local: Operation[]; remote: Operation[] }>({ local: [], remote: [] });
const local = createOperations(rows => {
    operations.local = rows;
});
let revision = 0;

export function queueOperation(kind: OperationKind, name: string, pageId?: string): OperationHandle {
    return local.queueOperation(kind, name, pageId);
}

export function activeOperation(row: Operation): boolean {
    return ongoing(row.status);
}

export async function readOperations(): Promise<void> {
    const request = revision;
    const list = await window.api.operations.list();
    if (request === revision) operations.remote = list;
}

export function listenOperations(): () => void {
    return window.api.operations.onChange(rows => {
        revision++;
        operations.remote = rows;
    });
}

export function resetOperations(): void {
    revision++;
    local.reset();
    operations.remote = [];
}

export async function clearFinishedOperations(): Promise<void> {
    local.clearFinished();
    await window.api.operations.clearFinished();
}

export async function cancelOperation(id: string): Promise<void> {
    if (operations.local.some(row => row.id === id)) local.cancel(id);
    else await window.api.operations.cancel(id);
}