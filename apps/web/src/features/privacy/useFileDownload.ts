"use client";
// One download button: one request at a time, the outcome as state for a status line. The file is handed to the
// browser only after the whole answer arrived and passed its check; a refusal or a broken stream saves nothing.
import { useCallback, useEffect, useRef, useState } from "react";
import { DownloadUnsupportedError, IncompleteFileError, saveFile } from "./download";
import { classifyExportFailure, type ExportFailure } from "./outcome";

export interface PreparedFile {
  blob: Blob;
  fileName: string;
}

export type DownloadState =
  | { status: "idle" }
  | { status: "busy" }
  | { status: "started" }
  | { status: "failed"; failure: ExportFailure };

export interface FileDownload {
  state: DownloadState;
  /** Starts the download; a second call while one runs does nothing. */
  start(): Promise<void>;
}

export function failureOf(error: unknown): ExportFailure {
  if (error instanceof DownloadUnsupportedError) return { kind: "unsupported" };
  if (error instanceof IncompleteFileError) return { kind: "incomplete" };
  return classifyExportFailure(error);
}

/** Duck-typed: the Blob of a fetch answer may come from another realm than the page's Blob constructor. */
export function asBlob(value: unknown): Blob {
  if (value && typeof value === "object" && typeof (value as Blob).size === "number" && typeof (value as Blob).slice === "function") {
    return value as Blob;
  }
  throw new IncompleteFileError();
}

export function useFileDownload(prepare: () => Promise<PreparedFile>): FileDownload {
  const [state, setState] = useState<DownloadState>({ status: "idle" });
  const inFlight = useRef(false);
  const prepareRef = useRef(prepare);
  useEffect(() => {
    prepareRef.current = prepare;
  });

  const start = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setState({ status: "busy" });
    try {
      const file = await prepareRef.current();
      saveFile(file.blob, file.fileName);
      setState({ status: "started" });
    } catch (error) {
      setState({ status: "failed", failure: failureOf(error) });
    } finally {
      inFlight.current = false;
    }
  }, []);

  return { state, start };
}
