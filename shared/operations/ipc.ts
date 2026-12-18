import { type Channels } from "../ipc/contract";
import { type Operation } from "../operations";

export type WorkspaceSpace = { database: number; attachments: number; bytes: number; missing: number; linkedPapers: number };
export type OperationsAPI = {
    list(): Promise<Operation[]>;
    onChange(callback: (rows: Operation[]) => void): () => void;
    clearFinished(): Promise<void>;
    cancel(id: string): Promise<void>;
    space(): Promise<WorkspaceSpace>;
};
export const operationsChannels = {
    list: "operations:list",
    clearFinished: "operations:clear-finished",
    cancel: "operations:cancel",
    space: "operations:space"
} as const satisfies Channels<OperationsAPI>;
export const operationsChanged = "operations:changed";