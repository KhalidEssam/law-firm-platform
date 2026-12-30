import app from './.open-next/worker.js';
export * from './.open-next/worker.js';

import { stagingWorker } from './staging-policy.mjs';
export default stagingWorker(app);
