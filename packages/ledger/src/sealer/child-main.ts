// The entry of a child sealer, started by startSealerChild with child_process.fork and run
// by plain node (type stripping). Never imported by a test.
import { runSealerChild } from './child-run.ts';

runSealerChild();
