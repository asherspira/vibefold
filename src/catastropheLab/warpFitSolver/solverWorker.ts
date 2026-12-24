import {
  solveWarpToSdf,
  type SolveWarpResult,
  type SolverProgressEvent,
} from './solverEngine.ts';
import type { SolvedCandidate, SolverConstraints, WarpPin } from './types.ts';
import {
  ensurePolyhedraForShapes,
  loadPolyhedronIndex,
} from '../../utils/polyhedra/polyhedronLibrary.ts';
import { parseShapeId } from './evaluator.ts';

export interface WarpSolverWorkerRequest {
  type: 'solve';
  jobId: number;
  pins: WarpPin[];
  constraints: SolverConstraints;
}

export type WarpSolverWorkerResponse =
  | {
      type: 'progress';
      jobId: number;
      progress: SolverProgressEvent;
    }
  | {
      type: 'interim';
      jobId: number;
      candidates: SolvedCandidate[];
    }
  | {
      type: 'done';
      jobId: number;
      result: SolveWarpResult;
    }
  | {
      type: 'error';
      jobId: number;
      message: string;
    };

self.onmessage = async (event: MessageEvent<WarpSolverWorkerRequest>) => {
  const msg = event.data;
  if (!msg || msg.type !== 'solve') return;

  try {
    const polyIds = msg.constraints.candidateSdfIds
      .map((id) => parseShapeId(id))
      .filter((id) => id >= 64);
    if (polyIds.length > 0) {
      await loadPolyhedronIndex();
      await ensurePolyhedraForShapes(polyIds);
    }
    const result = solveWarpToSdf(msg.pins, msg.constraints, {
      onProgress: (progress) => {
        const out: WarpSolverWorkerResponse = {
          type: 'progress',
          jobId: msg.jobId,
          progress,
        };
        self.postMessage(out);
      },
      onInterimCandidates: (candidates) => {
        const interim: WarpSolverWorkerResponse = {
          type: 'interim',
          jobId: msg.jobId,
          candidates,
        };
        self.postMessage(interim);
      },
    });

    const done: WarpSolverWorkerResponse = {
      type: 'done',
      jobId: msg.jobId,
      result,
    };
    self.postMessage(done);
  } catch (err) {
    const errMsg: WarpSolverWorkerResponse = {
      type: 'error',
      jobId: msg.jobId,
      message: err instanceof Error ? err.message : 'Solver encountered an unexpected error.',
    };
    self.postMessage(errMsg);
  }
};
