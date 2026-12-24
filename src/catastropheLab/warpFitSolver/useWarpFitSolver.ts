import { useCallback, useEffect, useRef, useState } from 'react';
import {
  solveWarpToSdf,
  type SolveWarpResult,
  type SolverProgressEvent,
} from './solverEngine';
import type {
  WarpSolverWorkerRequest,
  WarpSolverWorkerResponse,
} from './solverWorker';
import type { SolvedCandidate, SolverConstraints, WarpPin } from './types';

export interface UseWarpFitSolverReturn {
  isSolving: boolean;
  isInterim: boolean;
  progress: SolverProgressEvent | null;
  candidates: SolvedCandidate[];
  lastRunMeta: { evaluations: number; elapsedMs: number } | null;
  error: string | null;
  runSolve: (pins: readonly WarpPin[], constraints: SolverConstraints) => void;
  cancelSolve: () => void;
  clearResults: () => void;
  updateCandidateAt: (index: number, nextCandidate: SolvedCandidate) => void;
}

export function useWarpFitSolver(): UseWarpFitSolverReturn {
  const [isSolving, setIsSolving] = useState(false);
  const [isInterim, setIsInterim] = useState(false);
  const [progress, setProgress] = useState<SolverProgressEvent | null>(null);
  const [candidates, setCandidates] = useState<SolvedCandidate[]>([]);
  const [lastRunMeta, setLastRunMeta] = useState<{
    evaluations: number;
    elapsedMs: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const workerBusyRef = useRef<boolean>(false);
  const activeJobIdRef = useRef<number>(0);

  const terminateWorker = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    workerBusyRef.current = false;
  }, []);

  const ensureIdleWorker = useCallback((): Worker | null => {
    if (typeof Worker === 'undefined') return null;
    // If an older solve is still running inside the worker, terminate immediately so we never queue stale work
    if (workerBusyRef.current) {
      terminateWorker();
    }
    if (!workerRef.current) {
      try {
        const worker = new Worker(
          new URL('./solverWorker.ts', import.meta.url),
          { type: 'module' }
        );
        worker.onmessage = (event: MessageEvent<WarpSolverWorkerResponse>) => {
          const data = event.data;
          if (!data || data.jobId !== activeJobIdRef.current) return;

          if (data.type === 'progress') {
            setProgress(data.progress);
            return;
          }

          if (data.type === 'interim') {
            setCandidates(data.candidates);
            setIsInterim(true);
            return;
          }

          if (data.type === 'done') {
            workerBusyRef.current = false;
            const res: SolveWarpResult = data.result;
            setCandidates(res.candidates);
            setIsInterim(false);
            setLastRunMeta({
              evaluations: res.evaluations,
              elapsedMs: res.elapsedMs,
            });
            setIsSolving(false);
            setProgress(null);
            return;
          }

          if (data.type === 'error') {
            workerBusyRef.current = false;
            setError(data.message);
            setIsInterim(false);
            setIsSolving(false);
            setProgress(null);
          }
        };

        worker.onerror = (evt) => {
          workerBusyRef.current = false;
          setError(evt.message || 'Solver worker failed unexpectedly.');
          setIsInterim(false);
          setIsSolving(false);
          setProgress(null);
          terminateWorker();
        };

        workerRef.current = worker;
      } catch {
        return null;
      }
    }
    return workerRef.current;
  }, [terminateWorker]);

  const cancelSolve = useCallback(() => {
    activeJobIdRef.current += 1;
    if (workerBusyRef.current) {
      terminateWorker();
    }
    setIsSolving(false);
    setIsInterim(false);
    setProgress(null);
  }, [terminateWorker]);

  const clearResults = useCallback(() => {
    cancelSolve();
    setCandidates([]);
    setLastRunMeta(null);
    setError(null);
  }, [cancelSolve]);

  const updateCandidateAt = useCallback(
    (index: number, nextCandidate: SolvedCandidate) => {
      setCandidates((prev) => {
        if (index < 0 || index >= prev.length) return prev;
        const copy = prev.slice();
        copy[index] = nextCandidate;
        return copy;
      });
    },
    []
  );

  const runSolve = useCallback(
    (pins: readonly WarpPin[], constraints: SolverConstraints) => {
      const jobId = activeJobIdRef.current + 1;
      activeJobIdRef.current = jobId;

      setIsSolving(true);
      setIsInterim(false);
      setError(null);
      setProgress({
        stage: 'heuristic',
        percent: 2,
        detail: 'Initializing Warp-to-SDF Verlet solver…',
      });

      const clonedPins: WarpPin[] = pins.map((p) => ({
        id: p.id,
        startXY: [p.startXY[0], p.startXY[1]],
        targetXY: [p.targetXY[0], p.targetXY[1]],
        expectThroat: p.expectThroat,
        weight: p.weight,
      }));

      // Prefer warm reusable off-thread Web Worker; fall back gracefully if unavailable
      const worker = ensureIdleWorker();
      if (worker) {
        workerBusyRef.current = true;
        const req: WarpSolverWorkerRequest = {
          type: 'solve',
          jobId,
          pins: clonedPins,
          constraints,
        };
        worker.postMessage(req);
        return;
      }

      window.setTimeout(() => {
        if (jobId !== activeJobIdRef.current) return;
        void (async () => {
        try {
          const polyIds = constraints.candidateSdfIds
            .map((id) => Number(id))
            .filter((id) => Number.isInteger(id) && id >= 64);
          if (polyIds.length > 0) {
            const { ensurePolyhedraForShapes, loadPolyhedronIndex } = await import(
              '../../utils/polyhedra/polyhedronLibrary.ts'
            );
            await loadPolyhedronIndex();
            await ensurePolyhedraForShapes(polyIds);
          }
          const res = solveWarpToSdf(clonedPins, constraints, {
            onProgress: (p) => {
              if (jobId === activeJobIdRef.current) setProgress(p);
            },
            onInterimCandidates: (interimCands) => {
              if (jobId === activeJobIdRef.current) {
                setCandidates(interimCands);
                setIsInterim(true);
              }
            },
          });
          if (jobId !== activeJobIdRef.current) return;
          setCandidates(res.candidates);
          setIsInterim(false);
          setLastRunMeta({
            evaluations: res.evaluations,
            elapsedMs: res.elapsedMs,
          });
          setIsSolving(false);
          setProgress(null);
        } catch (err) {
          if (jobId !== activeJobIdRef.current) return;
          setError(err instanceof Error ? err.message : 'Solver failed.');
          setIsInterim(false);
          setIsSolving(false);
          setProgress(null);
        }
        })();
      }, 0);
    },
    [ensureIdleWorker]
  );

  // Clean up any running worker on unmount
  useEffect(() => terminateWorker, [terminateWorker]);

  return {
    isSolving,
    isInterim,
    progress,
    candidates,
    lastRunMeta,
    error,
    runSolve,
    cancelSolve,
    clearResults,
    updateCandidateAt,
  };
}
