// Step 1g2 (§6.4.5, G12): the worker's start refuses an exit ladder that cannot reach the
// natural before the time exit's close: exit_max_min at or above the skeleton's
// time_exit_minutes_before_close (30) stops it CONFIG_REFUSED, as does a parameter file it
// cannot read.
import { codeOf, type GranivanError } from '@granivan/core';
import type { WorkerCycleConfig } from '@granivan/runtime';
import { SKELETON_PARAMETERS_FILE } from '../../../../tests/helpers/cycle.ts';
import { exitLadderFitsTheTimeExit } from './worker-extension.ts';

const config = (exitMaxMinutes: number, parametersFile = SKELETON_PARAMETERS_FILE): WorkerCycleConfig =>
  ({ parametersFile, exits: { exitStepSeconds: 30, exitMaxMinutes } }) as unknown as WorkerCycleConfig;

function refused(f: () => void): GranivanError | null {
  try {
    f();
    return null;
  } catch (err) {
    return err as GranivanError;
  }
}

test('exit_max_min below the 30 minutes passes; at or above them the start is refused', () => {
  expect(refused(() => exitLadderFitsTheTimeExit(config(10)))).toBeNull();
  expect(refused(() => exitLadderFitsTheTimeExit(config(29)))).toBeNull();
  for (const m of [30, 31, 60]) expect(codeOf(refused(() => exitLadderFitsTheTimeExit(config(m))))).toBe('CONFIG_REFUSED');
});

test('a parameter file it cannot read refuses the start', () => {
  expect(codeOf(refused(() => exitLadderFitsTheTimeExit(config(10, SKELETON_PARAMETERS_FILE.replace('spy_skeleton.json', 'absent.json')))))).toBe('CONFIG_REFUSED');
});
