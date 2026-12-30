// Public AWS Price List Bulk API, eu-central-1, USD, on demand. No account or credits.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { profile, profileNames } from './profiles.mjs';

const sources = {
  AmazonECS: '20261210175500',
  AmazonVPC: '20261214171413',
  AmazonRDS: '20261218175724',
  AWSSecretsManager: '20261210175428',
  AWSELB: '20261210175411',
  AmazonECR: '20261210175457',
  AmazonCloudWatch: '20261217171758',
};
// Prices can be verified against the pinned regional files without any AWS session.
const prices = {
  armCpu: ['AmazonECS', '9DKFRNBC4PAQNE7S', 0.03725],
  armMemory: ['AmazonECS', 'N789HAYSJQFYU9GM', 0.00409],
  micro: ['AmazonRDS', '6NCF44T6CKVRT8R8', 0.037],
  singleMicro: ['AmazonRDS', 'Q2VA4XH2YFYXPGX4', 0.019],
  singleStorage: ['AmazonRDS', 'JN8MTUNBMV3GFTFY', 0.137],
  cpu: ['AmazonECS', 'CVZB3RCF48N5AH4A', 0.04656],
  memory: ['AmazonECS', 'X7HM34A7GZK89N7Y', 0.00511],
  db: ['AmazonRDS', 'FUFQ92X3CPTNDE4G', 0.074],
  storage: ['AmazonRDS', '6TQECZDJQGPDX8VF', 0.274],
  extraBackup: ['AmazonRDS', 'RJSY3XPCSNGJU4KK', 0.103],
  endpoint: ['AmazonVPC', 'DZS88SBJ6FBS328N', 0.012],
  traffic: ['AmazonVPC', 'A9KSHYEX6TSFRHTW', 0.01],
  ipv4: ['AmazonVPC', 'P6D6UQPC87KFKK3N', 0.005],
  alb: ['AWSELB', 'UZQQFKE5Z4MCF9D5', 0.027],
  lcu: ['AWSELB', '9H4URPBEA563JK89', 0.008],
  secret: ['AWSSecretsManager', 'N7A3USAT9EUMXNZ4', 0.4],
  requests: ['AWSSecretsManager', 'PCHWRK792Y74NHFN', 0.000005],
  images: ['AmazonECR', 'KPPKF422KZMGD8DQ', 0.1],
  alarm: ['AmazonCloudWatch', 'VJ934U28PCG8EKRA', 0.1],
  logs: ['AmazonCloudWatch', 'XAE7GPNAZR6AWCQK', 0.63],
  archive: ['AmazonCloudWatch', '4V9YKJHUP3C55Q2R', 0.0324],
};
export function verify(directory) {
  for (const [service, version] of Object.entries(sources)) {
    const data = JSON.parse(
      readFileSync(join(directory, service + '.json'), 'utf8'),
    );
    assert.equal(data.version, version);
    for (const [name, [code, sku, price]] of Object.entries(prices)) {
      if (service !== code) continue;
      const a = data.products[sku].attributes;
      assert.ok(a.usagetype.startsWith('EUC1-'));
      if (['db', 'micro', 'singleMicro'].includes(name)) {
        assert.equal(
          a.instanceType,
          name === 'db' ? 'db.t4g.small' : 'db.t4g.micro',
        );
        assert.equal(a.databaseEngine, 'PostgreSQL');
        assert.equal(
          a.deploymentOption,
          name === 'singleMicro' ? 'Single-AZ' : 'Multi-AZ',
        );
      }
      const dimensions = Object.values(data.terms.OnDemand[sku])[0]
        .priceDimensions;
      const rate = Object.values(dimensions).find(
        (d) => Number(d.beginRange) === 0,
      );
      assert.equal(Number(rate.pricePerUnit.USD), price, name);
    }
  }
}
export function estimate(phase = 'health', hours = 730, name = 'original') {
  const capacity = profile(name);
  assert.ok(['foundation', 'health'].includes(phase));
  assert.ok(Number.isInteger(hours) && hours > 0 && hours <= 744);
  const keys = {
    db: capacity.multiAZ
      ? capacity.dbSize === 'micro'
        ? 'micro'
        : 'db'
      : 'singleMicro',
    storage: capacity.multiAZ ? 'storage' : 'singleStorage',
    ...(capacity.architecture === 'ARM64'
      ? { cpu: 'armCpu', memory: 'armMemory' }
      : {}),
  };
  const active = phase === 'health' ? 1 : 0;
  const units = {
    db: hours,
    storage: capacity.storage,
    endpoint: capacity.publicTasks ? 0 : 4 * capacity.zones * hours,
    secret: 2,
    alarm: 3 + active,
    cpu: ((active * capacity.tasks * capacity.cpu) / 1024) * hours,
    memory: ((active * capacity.tasks * capacity.memory) / 1024) * hours,
    alb: active * hours,
    ipv4:
      active *
      (capacity.zones + (capacity.publicTasks ? capacity.tasks : 0)) *
      hours,
    lcu: active * 0.1 * hours,
    traffic: capacity.publicTasks ? 0 : active * 5,
    images: active * 2,
    logs: active * 5,
    archive: active * 2,
    requests: active * 1000,
    extraBackup: active * 10,
  };
  let total = 0;
  const items = Object.entries(units).map(([name, qty]) => {
    const [service, sku, rate] = prices[keys[name] ?? name];
    const micro = Math.round(qty * rate * 1000000);
    total += micro;
    return { name, qty, rate, usd: micro / 1000000, sku, service };
  });
  return {
    phase,
    profile: name,
    hours,
    items,
    monthlyUSD: (total / 1e6).toFixed(2),
    annualUSD: ((total * 12) / 1e6).toFixed(2),
  };
}
if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  if (process.argv[2]) verify(process.argv[2]);
  for (const [code, version] of Object.entries(sources))
    console.log(
      'https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/' +
        code +
        '/' +
        version +
        '/eu-central-1/index.json',
    );
  console.table(
    profileNames.map((profile) => ({
      profile,
      foundation: estimate('foundation', 730, profile).monthlyUSD,
      monthly: estimate('health', 730, profile).monthlyUSD,
      yearly: estimate('health', 730, profile).annualUSD,
    })),
  );
  for (const phase of ['foundation', 'health']) {
    const { items, monthlyUSD, annualUSD } = estimate(phase);
    if (phase === 'health') console.table(items);
    console.log(phase, monthlyUSD, 'USD/month', annualUSD, 'USD/year');
  }
}
