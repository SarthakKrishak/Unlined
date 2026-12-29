// Icons by name. General icons come from Lucide and logos from Simple Icons, both loaded only when used.
// Cloud services get a coloured tile with a matching symbol, drawn here rather than taken from the vendors.
import { luma, onLook, readable, type Theme } from './colors.ts';
import { rectPath } from './shapes.ts';

export interface Layer { d: string; fill?: string; stroke?: string; sw?: number; m?: [number, number, number]; p?: Path2D }

let line: Record<string, [string, string]> | null = null;
let brands: Record<string, [string, string]> | null = null;
const shards = new Map<string, Record<string, string> | null>();
const waiting = new Map<string, Promise<void>>();
let onReady: () => void = () => {};
export function whenIconsLoad(fn: () => void) { onReady = fn; }

function fetchOnce(key: string, url: string, keep: (j: any) => void): Promise<void> {
  let p = waiting.get(key);
  if (!p) {
    p = fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(url)))).then((j) => { keep(j); art.clear(); onReady(); })
      .catch(() => { setTimeout(() => waiting.delete(key), 3000); });
    waiting.set(key, p);
  }
  return p;
}
const loadLine = () => fetchOnce('line', '/icons/line.json', (j) => { line = j; });
const loadBrands = () => fetchOnce('brands', '/icons/brands.json', (j) => { brands = j; });
const shardOf = (slug: string) => (/^[a-z]/.test(slug) ? slug[0] : '0');
const loadShard = (k: string) => fetchOnce(`b-${k}`, `/icons/brand-${k}.json`, (j) => { shards.set(k, j); });
export const loadIcons = () => Promise.all([loadLine(), loadBrands()]).then(() => {});

const ALIAS: Record<string, string> = {
  person: 'user', people: 'users', gear: 'settings', cog: 'settings', email: 'mail', phone: 'smartphone', mobile: 'smartphone', web: 'globe', internet: 'globe', browser: 'app-window',
  db: 'database', cache: 'zap', queue: 'list-ordered', api: 'webhook', lb: 'split', computer: 'monitor', desktop: 'monitor', warning: 'octagon-exclamation-point', error: 'circle-x', success: 'circle-check',
  check: 'check', checkmark: 'circle-check', edit: 'pencil', delete: 'trash', trash: 'trash', money: 'banknote', cart: 'shopping-cart', chart: 'chart-column', time: 'clock', location: 'map-pin',
  document: 'file-text', doc: 'file-text', home: 'house', stop: 'octagon-x', question: 'circle-question-mark', help: 'circle-question-mark', info: 'info', firewall: 'brick-wall', ai: 'sparkles', robot: 'bot', table: 'table', function: 'square-function',
  postgres: 'postgresql', pg: 'postgresql', k8s: 'kubernetes', js: 'javascript', ts: 'typescript', node: 'nodedotjs', nodejs: 'nodedotjs', nextjs: 'nextdotjs', next: 'nextdotjs', vue: 'vuedotjs', nuxt: 'nuxt',
  golang: 'go', mongo: 'mongodb', kafka: 'apachekafka', spark: 'apachespark', airflow: 'apacheairflow', cassandra: 'apachecassandra', elastic: 'elasticsearch', rabbit: 'rabbitmq', tailwind: 'tailwindcss',
  aws: 'cloud', gcp: 'googlecloud', gdocs: 'googledocs', gmail: 'gmail', csharp: 'dotnet', cpp: 'cplusplus', express: 'express', rails: 'rubyonrails', spring: 'spring', auth0: 'auth0', claude: 'claude', chrome: 'googlechrome',
};

// category -> tile colour, then service -> [symbol, category]
const CAT: Record<string, string> = { compute: '#C9601A', storage: '#4C7F22', data: '#3C55C4', net: '#7440C2', app: '#C13578', security: '#C0332B', ml: '#0D8372', ops: '#9C5A0C', analytics: '#5B4BC4', dev: '#2C6A9E' };
const S = (cat: string, glyph: string, names: string) => names.split(' ').map((n) => [n, [glyph, cat]] as const);
const CLOUD: Record<string, readonly [string, string]> = Object.fromEntries([
  ...S('compute', 'cpu', 'ec2 compute-engine virtual-machines vm lightsail batch'), ...S('compute', 'square-function', 'lambda cloud-functions functions function-apps'),
  ...S('compute', 'container', 'ecs fargate cloud-run container-instances container-apps app-runner'), ...S('compute', 'ship-wheel', 'eks google-kubernetes-engine gke kubernetes-services aks'),
  ...S('compute', 'package', 'ecr artifact-registry container-registry container-registries'), ...S('compute', 'chevrons-up-down', 'auto-scaling ec2-auto-scaling vm-scale-sets instance-groups'), ...S('compute', 'layers', 'elastic-beanstalk app-engine app-services app-service'),
  ...S('storage', 'archive', 's3 simple-storage-service cloud-storage storage-accounts blob-storage blob'), ...S('storage', 'hard-drive', 'ebs elastic-block-store persistent-disk disks managed-disks'), ...S('storage', 'folder-tree', 'efs fsx filestore azure-files files'), ...S('storage', 'snowflake', 'glacier s3-glacier'), ...S('storage', 'life-buoy', 'backup'),
  ...S('data', 'database', 'rds aurora cloud-sql sql-database sql cloud-spanner spanner postgresql mysql database'), ...S('data', 'table-2', 'dynamodb firestore cosmos-db cosmosdb bigtable cloud-bigtable'), ...S('data', 'zap', 'elasticache memorystore cache-redis redis-cache memorydb'), ...S('data', 'waypoints', 'neptune'), ...S('data', 'file-braces', 'documentdb'),
  ...S('net', 'globe', 'cloudfront cloud-cdn cdn front-doors front-door'), ...S('net', 'signpost', 'route-53 route53 cloud-dns dns dns-zones traffic-manager'), ...S('net', 'split', 'elb alb nlb elastic-load-balancing cloud-load-balancing load-balancers load-balancer application-gateway application-gateways'),
  ...S('net', 'network', 'vpc virtual-private-cloud virtual-networks vnet transit-gateway privatelink subnet'), ...S('net', 'door-open', 'internet-gateway nat-gateway cloud-nat nat'), ...S('net', 'cable', 'direct-connect cloud-vpn vpn site-to-site-vpn expressroute cloud-interconnect'),
  ...S('app', 'webhook', 'api-gateway cloud-endpoints apigee api-management api-management-services'), ...S('app', 'list-ordered', 'sqs simple-queue-service cloud-tasks service-bus queue-storage mq'), ...S('app', 'megaphone', 'sns simple-notification-service pubsub pub-sub event-grid notification-hubs'),
  ...S('app', 'radio', 'eventbridge eventarc event-hubs'), ...S('app', 'workflow', 'step-functions workflows logic-apps'), ...S('app', 'mail', 'ses simple-email-service'), ...S('app', 'share-2', 'appsync'), ...S('app', 'smartphone', 'amplify firebase'),
  ...S('security', 'user-lock', 'iam identity-and-access-management active-directory entra-id cloud-identity'), ...S('security', 'users', 'cognito identity-platform active-directory-b2c'), ...S('security', 'key-round', 'kms key-management-service key-vaults key-vault cloud-key-management secrets-manager secret-manager'),
  ...S('security', 'brick-wall-shield', 'waf cloud-armor firewall firewalls network-firewall'), ...S('security', 'shield-check', 'shield guardduty inspector security-hub security-command-center defender sentinel'), ...S('security', 'badge-check', 'certificate-manager acm'),
  ...S('ml', 'brain', 'sagemaker vertex-ai machine-learning'), ...S('ml', 'sparkles', 'bedrock openai cognitive-services gemini'), ...S('ml', 'scan-eye', 'rekognition vision-api textract'), ...S('ml', 'message-circle', 'lex dialogflow bot-services'),
  ...S('ops', 'activity', 'cloudwatch cloud-monitoring monitor application-insights'), ...S('ops', 'footprints', 'cloudtrail x-ray cloud-trace cloud-audit-logs'), ...S('ops', 'layout-template', 'cloudformation cdk resource-manager'), ...S('ops', 'scroll-text', 'cloud-logging log-analytics'), ...S('ops', 'sliders-horizontal', 'systems-manager config'),
  ...S('analytics', 'waves-horizontal', 'kinesis kinesis-data-streams kinesis-firehose dataflow stream-analytics msk'), ...S('analytics', 'chart-column', 'redshift bigquery synapse-analytics quicksight looker power-bi'), ...S('analytics', 'search', 'opensearch opensearch-service athena ai-search cognitive-search'), ...S('analytics', 'pipette', 'glue data-factories data-factory dataproc emr databricks data-fusion'),
  ...S('dev', 'git-branch', 'codecommit cloud-source-repositories repos'), ...S('dev', 'hammer', 'codebuild cloud-build'), ...S('dev', 'rocket', 'codedeploy codepipeline cloud-deploy pipelines devops'),
]);

export type Found = { kind: 'line'; name: string } | { kind: 'brand'; name: string } | { kind: 'cloud'; glyph: string; cat: string };
export function findIcon(raw: string): Found | null {
  const name = raw.toLowerCase().trim();
  const c = /^(aws|amazon|gcp|google-cloud|azure|k8s)-(.+)$/.exec(name);
  if (c && c[1] !== 'k8s') {
    const s = CLOUD[c[2]] ?? CLOUD[c[2].replace(/^(amazon|aws|azure|google|cloud)-/, '')] ?? CLOUD[c[2] + 's'];
    return { kind: 'cloud', glyph: s?.[0] ?? 'cloud', cat: s?.[1] ?? 'dev' };
  }
  const logo = /^(?:logo|brand)-(.+)$/.exec(name)?.[1].replace(/[^a-z0-9]/g, '');
  if (logo && brands?.[logo]) return { kind: 'brand', name: logo };
  const a = ALIAS[name] ?? name;
  if (line?.[a]) return { kind: 'line', name: a };
  const slug = a.replace(/[^a-z0-9]/g, '');
  if (brands?.[slug]) return { kind: 'brand', name: slug };
  if (line?.[a.replace(/[ _]/g, '-')]) return { kind: 'line', name: a.replace(/[ _]/g, '-') };
  return null;
}

const art = new Map<string, Layer[]>();
onLook(() => art.clear());
/** The drawing for an icon in a 24 by 24 box, or null while it loads. */
export function iconArt(name: string, color: string, theme: Theme): Layer[] | null {
  const key = `${name}|${color}|${theme}`;
  const hit = art.get(key);
  if (hit) return hit;
  if (typeof fetch === 'undefined') return null;
  if (!line || !brands) { void loadIcons(); return null; }
  const f = findIcon(name);
  let out: Layer[];
  if (!f) out = [{ d: line['box'][0], stroke: color }];
  else if (f.kind === 'line') out = [{ d: line[f.name][0], stroke: color }];
  else if (f.kind === 'cloud') out = [{ d: rectPath(0, 0, 24, 24, 5), fill: CAT[f.cat] }, { d: (line[f.glyph] ?? line['cloud'])[0], stroke: '#ffffff', sw: 2.1, m: [4.2, 4.2, 0.65] }];
  else {
    const s = shards.get(shardOf(f.name));
    if (!s) { void loadShard(shardOf(f.name)); return null; }
    const hex = '#' + brands[f.name][1];
    out = [{ d: s[f.name], fill: luma(hex) > 0.85 && theme === 'light' ? '#171717' : readable(hex, theme, 2.2) }];
  }
  art.set(key, out);
  return out;
}
/** Waits until every named icon can be drawn. Used before exporting. */
export async function iconsReady(names: Iterable<string>) {
  await loadIcons();
  await Promise.all([...names].map((n) => { const f = findIcon(n); return f?.kind === 'brand' ? loadShard(shardOf(f.name)) : null; }));
}

export interface IconHit { name: string; title: string; group: 'General' | 'Logos' | 'Cloud' }
const cloudNames = Object.keys(CLOUD);
export function searchIcons(q: string, limit = 120): IconHit[] {
  if (!line || !brands) { void loadIcons(); return []; }
  const s = q.toLowerCase().trim();
  const flat = s.replace(/[^a-z0-9]/g, '');
  const scored: [number, IconHit][] = [];
  const rank = (n: string, extra = '') => (!s ? 3 : n === s ? 0 : n.startsWith(s) ? 1 : n.includes(s) ? 2 : extra.includes(s) ? 4 : -1);
  for (const n in line) { const r = rank(n, line[n][1]); if (r >= 0) scored.push([r, { name: n, title: n.replace(/-/g, ' '), group: 'General' }]); }
  if (s) {
    for (const n in brands) { const r = !flat ? -1 : n === flat ? 0 : n.startsWith(flat) ? 1.2 : n.includes(flat) ? 2.5 : -1; if (r >= 0) scored.push([r, { name: line[n] || ALIAS[n] ? `logo-${n}` : n, title: brands[n][0], group: 'Logos' }]); }
    for (const p of ['aws', 'gcp', 'azure']) for (const n of cloudNames) {
      if (p !== 'aws' && !/cloud|google|gke|azure|big|pub|vertex|fire|spanner|run|vm|virtual|blob|cosmos|key|service|app|event|data|front|storage|functions|kubernetes|sql|monitor|load/.test(n)) continue;
      const r = rank(n, `${p}-${n}`);
      if (r >= 0) scored.push([r + (p === 'aws' ? 0.1 : 0.3), { name: `${p}-${n}`, title: `${p.toUpperCase()} ${n.replace(/-/g, ' ')}`, group: 'Cloud' }]);
    }
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length).slice(0, limit).map((x) => x[1]);
}
