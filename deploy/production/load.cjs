// Executed in a third, native Docker container on the internal benchmark network.
const assert = require('node:assert/strict');
const starts = process.argv.slice(3).map(Number);
const request = async (i, path = '/infra/ready') => {
  const response = await fetch(
    'http://app' + (i % starts.length) + ':3000' + path,
    { signal: AbortSignal.timeout(6000), redirect: 'manual' },
  );
  assert.equal(response.status, path === '/infra/ready' ? 200 : 404);
  await response.text();
};
async function main() {
  const startup = process.argv[2] === 'startup';
  const observedReadyMs = startup
    ? await Promise.all(
        starts.map(async (start, i) => {
          for (let k = 0; k < 360; k++) {
            try {
              await request(i);
              return Date.now() - start;
            } catch {
              await new Promise((r) => setTimeout(r, 250));
            }
          }
          throw Error('Health startup timeout');
        }),
      )
    : null;
  if (startup)
    for (let i = 0; i < starts.length; i++)
      await request(i, '/sessions/current');
  const run = async (n) => {
    const samples = [];
    const start = performance.now();
    await Promise.all(
      Array.from({ length: 8 }, async (_, i) => {
        for (let j = 0; j < n; j++) {
          const at = performance.now();
          await request(i);
          samples.push(performance.now() - at);
        }
      }),
    );
    const rate = (1000 * samples.length) / (performance.now() - start);
    samples.sort((a, b) => a - b);
    return {
      requests: samples.length,
      requestsPerSecond: +rate.toFixed(1),
      p95Ms: +samples[Math.ceil(samples.length * 0.95) - 1].toFixed(1),
    };
  };
  if (startup) await run(5);
  console.log(JSON.stringify(startup ? { observedReadyMs } : await run(50)));
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
