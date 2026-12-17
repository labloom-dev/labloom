import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { bibTeXCandidates } from "./bibtex";

const path = workerData as string;
parentPort!.postMessage(bibTeXCandidates(readFileSync(path, "utf8"), basename(path)));