// Only named combinations are valid. The original private, multi-zone stack is the default.
const base = { tasks: 2, memory: 1024, storage: 30, maxStorage: 100, zones: 2 };
function define(architecture, dbSize, publicTasks = false, multiAZ = true) {
  return Object.freeze({
    ...base,
    architecture,
    dbSize,
    publicTasks,
    multiAZ,
    cpu: architecture === 'ARM64' ? 256 : 512,
    db: 'db.t4g.' + dbSize,
    platform: architecture === 'ARM64' ? 'linux/arm64' : 'linux/amd64',
  });
}
const profiles = Object.freeze({
  original: define('X86_64', 'small'),
  private: define('ARM64', 'micro'),
  balanced: define('ARM64', 'small', true),
  lean: define('ARM64', 'micro', true),
  budget: define('ARM64', 'micro', true, false),
});
export const profileNames = Object.freeze(Object.keys(profiles));
export function profile(name = 'original') {
  if (typeof name !== 'string' || !Object.hasOwn(profiles, name))
    throw new Error('Unknown infrastructure profile');
  return profiles[name];
}
