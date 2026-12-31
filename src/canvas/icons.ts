// Icons by name. General icons come from Lucide, logos from Simple Icons and Lobe Icons, all loaded only when used.
// Cloud services get a coloured tile with a matching symbol, drawn here rather than taken from the vendors, and so
// do the parts of AI and system diagrams, which are listed in catalog.ts.
import { DRAWN, plain, TILE_NAMES, TILES } from './catalog.ts';
import { luma, onLook, readable, type Theme } from './colors.ts';
import { rectPath } from './shapes.ts';

export interface Layer { d: string; fill?: string; stroke?: string; sw?: number; m?: [number, number, number]; /** Holes are where outlines overlap. */ eo?: boolean; o?: number; p?: Path2D }

let line: Record<string, [string, string]> | null = null;
let brands: Record<string, [string, string]> | null = null;
/** Logos of AI companies. Few pages have any, so they are only fetched for a search or for a name nothing else knows. */
let ai: Record<string, [title: string, hex: string, shapes: (string | [string, number])[], eo: 0 | 1]> | null = null;
const shards = new Map<string, Record<string, string> | null>();
const waiting = new Map<string, Promise<void>>(), failed = new Set<string>();
const loaded = new Set<() => void>();
/** Called each time more icons can be drawn. */
export function whenIconsLoad(fn: () => void) { loaded.add(fn); return () => { loaded.delete(fn); }; }

const drawAgain = () => { for (const f of [...loaded]) f(); };
function fetchOnce(key: string, url: string, keep: (j: any) => void): Promise<void> {
  let p = waiting.get(key);
  if (!p) {
    p = fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(url)))).then((j) => { keep(j); if (!key.startsWith('b-')) art.clear(); /* names may mean something else now */ drawAgain(); })
      .catch(() => { setTimeout(() => waiting.delete(key), 3000); if (!failed.has(key)) { failed.add(key); drawAgain(); } });
    waiting.set(key, p);
  }
  return p;
}
const loadLine = () => fetchOnce('line', '/icons/line.json', (j) => { line = j; });
const loadBrands = () => fetchOnce('brands', '/icons/brands.json', (j) => { brands = j; });
const shardOf = (slug: string) => (/^[a-z]/.test(slug) ? slug[0] : '0');
const loadShard = (k: string) => fetchOnce(`b-${k}`, `/icons/brand-${k}.json`, (j) => { shards.set(k, j); });
const loadAi = () => fetchOnce('ai', '/icons/ai.json', (j) => { ai = j; });
export const loadIcons = () => Promise.all([loadLine(), loadBrands()]).then(() => {});
/** Everything that can be searched. */
export const loadAll = () => Promise.all([loadIcons(), loadAi()]).then(() => {});
/** Changes when there is more to search. */
export const iconsLoaded = () => (line ? 1 : 0) + (brands ? 2 : 0) + (ai ? 4 : 0);

const ALIAS: Record<string, string> = {
  person: 'user', people: 'users', gear: 'settings', cog: 'settings', email: 'mail', phone: 'smartphone', mobile: 'smartphone', web: 'globe', internet: 'globe', browser: 'app-window',
  db: 'database', cache: 'zap', queue: 'list-ordered', api: 'webhook', lb: 'split', computer: 'monitor', desktop: 'monitor', warning: 'octagon-exclamation-point', error: 'circle-x', success: 'circle-check',
  check: 'check', checkmark: 'circle-check', edit: 'pencil', delete: 'trash', trash: 'trash', money: 'banknote', cart: 'shopping-cart', chart: 'chart-column', time: 'clock', location: 'map-pin',
  document: 'file-text', doc: 'file-text', home: 'house', stop: 'octagon-x', question: 'circle-question-mark', help: 'circle-question-mark', info: 'info', firewall: 'brick-wall', ai: 'sparkles', robot: 'bot', table: 'table', function: 'square-function',
  postgres: 'postgresql', pg: 'postgresql', k8s: 'kubernetes', js: 'javascript', ts: 'typescript', node: 'nodedotjs', nodejs: 'nodedotjs', nextjs: 'nextdotjs', next: 'nextdotjs', vue: 'vuedotjs', nuxt: 'nuxt',
  golang: 'go', mongo: 'mongodb', kafka: 'apachekafka', spark: 'apachespark', airflow: 'apacheairflow', cassandra: 'apachecassandra', elastic: 'elasticsearch', rabbit: 'rabbitmq', tailwind: 'tailwindcss',
  aws: 'cloud', gcp: 'googlecloud', gdocs: 'googledocs', gmail: 'gmail', csharp: 'dotnet', cpp: 'cplusplus', express: 'express', rails: 'rubyonrails', spring: 'spring', auth0: 'auth0', claude: 'claude', chrome: 'googlechrome',
  gemini: 'googlegemini', mistral: 'mistralai', wandb: 'weightsandbiases', gpt: 'openai', chatgpt: 'openai', llama: 'meta', nats: 'natsdotio', traefik: 'traefikproxy', argocd: 'argo', flink: 'apacheflink', hadoop: 'apachehadoop', pulsar: 'apachepulsar', superset: 'apachesuperset',
};

// category -> tile colour, then service -> [symbol, category]
const CAT: Record<string, string> = { agent: '#0A7A99', train: '#6B7A12', actor: '#56616F', biz: '#8A5A3C', compute: '#C9601A', storage: '#4C7F22', data: '#3C55C4', net: '#7440C2', app: '#C13578', security: '#C0332B', ml: '#0D8372', ops: '#9C5A0C', analytics: '#5B4BC4', dev: '#2C6A9E' };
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
  ...S('ml', 'bot', 'bedrock-agents bedrock-agentcore agentcore agent-builder agentspace ai-foundry-agents'), ...S('ml', 'brain-circuit', 'ai-foundry ai-studio foundation-models'), ...S('ml', 'sparkles', 'openai-service gemini-enterprise amazon-q q-developer'), ...S('ml', 'book-search', 'bedrock-knowledge-bases kendra vertex-ai-search'), ...S('ml', 'text-search', 'comprehend natural-language-ai'), ...S('ml', 'speech', 'polly'), ...S('ml', 'mic', 'transcribe'), ...S('ml', 'languages', 'translate translation-ai'), ...S('ml', 'thumbs-up', 'personalize recommendations-ai'), ...S('ml', 'file-scan', 'document-intelligence'), ...S('ml', 'microchip', 'trainium inferentia cloud-tpu'),
  ...S('data', 'chart-line', 'timestream'), ...S('data', 'columns-3', 'keyspaces'), ...S('data', 'database', 'alloydb aurora-serverless'), ...S('data', 'database-arrow-up', 'dms database-migration-service'), ...S('net', 'earth', 'global-accelerator'), ...S('net', 'graph-ring', 'app-mesh vpc-lattice cloud-service-mesh'), ...S('net', 'castle', 'bastion'), ...S('app', 'plug-zap', 'signalr web-pubsub'), ...S('app', 'microchip', 'iot-core iot-hub'), ...S('app', 'calendar-clock', 'eventbridge-scheduler cloud-scheduler'), ...S('app', 'app-window', 'static-web-apps'),
  ...S('security', 'scan-search', 'macie'), ...S('security', 'gavel', 'verified-permissions'), ...S('ops', 'building', 'organizations control-tower'), ...S('ops', 'toggle-right', 'appconfig'), ...S('analytics', 'droplets', 'lake-formation data-lake-storage'), ...S('analytics', 'workflow', 'mwaa cloud-composer'), ...S('analytics', 'landmark', 'dataplex purview'), ...S('analytics', 'layers', 'fabric'), ...S('storage', 'hard-drive-upload', 'datasync snowball storage-gateway'),
  ...S('dev', 'git-branch', 'codecommit cloud-source-repositories repos'), ...S('dev', 'hammer', 'codebuild cloud-build'), ...S('dev', 'rocket', 'codedeploy codepipeline cloud-deploy pipelines devops'),
]);

/** Whose service each one is. Any vendor with any name can be drawn, but only the real ones are offered. */
const OWN = new Map<string, Vendor[]>();
type Vendor = 'aws' | 'gcp' | 'azure';
for (const [v, l] of [
  ['aws', 'ec2 lightsail batch lambda ecs fargate app-runner eks ecr auto-scaling ec2-auto-scaling elastic-beanstalk s3 simple-storage-service ebs elastic-block-store efs fsx glacier s3-glacier backup rds aurora dynamodb elasticache memorydb neptune documentdb cloudfront route-53 elb alb nlb elastic-load-balancing vpc transit-gateway privatelink subnet internet-gateway nat-gateway direct-connect site-to-site-vpn api-gateway sqs simple-queue-service mq sns simple-notification-service eventbridge step-functions ses simple-email-service appsync amplify iam cognito kms key-management-service secrets-manager waf network-firewall shield guardduty inspector security-hub certificate-manager acm sagemaker bedrock rekognition textract lex cloudwatch cloudtrail x-ray cloudformation cdk systems-manager config kinesis kinesis-data-streams kinesis-firehose msk redshift quicksight opensearch opensearch-service athena glue emr codecommit codebuild codedeploy codepipeline bedrock-agents bedrock-agentcore amazon-q q-developer bedrock-knowledge-bases kendra comprehend polly transcribe translate personalize trainium inferentia timestream keyspaces aurora-serverless dms database-migration-service global-accelerator app-mesh vpc-lattice iot-core eventbridge-scheduler macie verified-permissions organizations control-tower appconfig lake-formation mwaa datasync snowball storage-gateway'],
  ['gcp', 'compute-engine vm cloud-functions cloud-run google-kubernetes-engine gke artifact-registry container-registry instance-groups app-engine cloud-storage persistent-disk filestore cloud-sql cloud-spanner spanner firestore cloud-bigtable bigtable memorystore cloud-cdn cloud-dns cloud-load-balancing virtual-private-cloud vpc subnet cloud-nat cloud-vpn cloud-interconnect cloud-endpoints apigee cloud-tasks pub-sub eventarc workflows firebase iam cloud-identity identity-platform cloud-key-management secret-manager cloud-armor security-command-center vertex-ai gemini vision-api dialogflow cloud-monitoring cloud-trace cloud-audit-logs cloud-logging dataflow bigquery looker dataproc data-fusion cloud-source-repositories cloud-build cloud-deploy agent-builder agentspace gemini-enterprise vertex-ai-search natural-language-ai translation-ai recommendations-ai cloud-tpu alloydb cloud-service-mesh cloud-scheduler cloud-composer dataplex'],
  ['azure', 'virtual-machines vm functions function-apps container-instances container-apps kubernetes-services aks container-registry vm-scale-sets app-service storage-accounts blob-storage managed-disks disks azure-files files backup sql-database cosmos-db redis-cache postgresql mysql front-door cdn dns dns-zones traffic-manager load-balancer application-gateway virtual-networks vnet subnet nat-gateway vpn expressroute api-management service-bus queue-storage event-grid notification-hubs event-hubs logic-apps active-directory entra-id active-directory-b2c key-vault firewall waf defender sentinel machine-learning openai cognitive-services bot-services monitor application-insights resource-manager log-analytics stream-analytics synapse-analytics power-bi ai-search cognitive-search data-factory databricks repos pipelines devops ai-foundry ai-foundry-agents ai-studio openai-service document-intelligence bastion signalr web-pubsub iot-hub static-web-apps data-lake-storage purview fabric'],
] as [Vendor, string][]) for (const n of l.split(' ')) OWN.set(n, [...(OWN.get(n) ?? []), v]);
const VENDOR = { aws: 'AWS', gcp: 'GCP', azure: 'Azure' };
const CAPS = new Set('ec2 ecs eks ecr s3 ebs efs rds elb alb nlb vpc sqs sns mq ses iam kms waf acm cdk msk emr dms mwaa vm gke aks sql dns cdn nat vpn api ai iot q b2c id tpu bi'.split(' '));
const CAMEL: Record<string, string> = { dynamodb: 'DynamoDB', documentdb: 'DocumentDB', memorydb: 'MemoryDB', elasticache: 'ElastiCache', cloudfront: 'CloudFront', cloudwatch: 'CloudWatch', cloudtrail: 'CloudTrail', cloudformation: 'CloudFormation', eventbridge: 'EventBridge', appsync: 'AppSync', appconfig: 'AppConfig', guardduty: 'GuardDuty', sagemaker: 'SageMaker', quicksight: 'QuickSight', opensearch: 'OpenSearch', codecommit: 'CodeCommit', codebuild: 'CodeBuild', codedeploy: 'CodeDeploy', codepipeline: 'CodePipeline', privatelink: 'PrivateLink', datasync: 'DataSync', agentcore: 'AgentCore', fsx: 'FSx', bigquery: 'BigQuery', alloydb: 'AlloyDB', cosmosdb: 'Cosmos DB', postgresql: 'PostgreSQL', mysql: 'MySQL', expressroute: 'ExpressRoute', openai: 'OpenAI', signalr: 'SignalR', vnet: 'VNet', devops: 'DevOps', pubsub: 'Pub/Sub', to: 'to' };
const service = (n: string) => n.split('-').map((w) => (CAPS.has(w) ? w.toUpperCase() : CAMEL[w] ?? w[0].toUpperCase() + w.slice(1))).join(' ').replace('Pub Sub', 'Pub/Sub').replace('X Ray', 'X-Ray');

export type Found = { kind: 'line'; name: string } | { kind: 'brand'; name: string } | { kind: 'ai'; name: string } | { kind: 'cloud'; glyph: string; cat: string } | { kind: 'tile'; name: string };
export function findIcon(raw: string): Found | null {
  const name = raw.toLowerCase().trim();
  const c = /^(aws|amazon|gcp|google-cloud|azure|k8s)-(.+)$/.exec(name);
  if (c && c[1] !== 'k8s') {
    const s = CLOUD[c[2]] ?? CLOUD[c[2].replace(/^(amazon|aws|azure|google|cloud)-/, '')] ?? CLOUD[c[2] + 's'];
    return { kind: 'cloud', glyph: s?.[0] ?? 'cloud', cat: s?.[1] ?? 'dev' };
  }
  const asked = /^(?:logo|brand)-(.+)$/.exec(name)?.[1], logo = asked?.replace(/[^a-z0-9]/g, '');
  if (logo && brands?.[logo]) return { kind: 'brand', name: logo };
  if (logo && ai?.[logo]) return { kind: 'ai', name: logo };
  if (asked && brands?.[asked]) return { kind: 'brand', name: asked }; // a few have a _ in their name
  const a = ALIAS[name] ?? name;
  if (line?.[a]) return { kind: 'line', name: a };
  const slug = a.replace(/[^a-z0-9]/g, '');
  if (brands?.[slug]) return { kind: 'brand', name: slug };
  if (line?.[a.replace(/[ _]/g, '-')]) return { kind: 'line', name: a.replace(/[ _]/g, '-') };
  // Last, so that nothing added later changes what a name in an older page stands for.
  const tile = TILES.has(name) ? name : TILE_NAMES.get(plain(name));
  if (tile) return { kind: 'tile', name: tile };
  if (ai?.[slug]) return { kind: 'ai', name: slug };
  return null;
}

/** A coloured square with a symbol on it. */
const tile = (d: string, colour: string): Layer[] => [{ d: rectPath(0, 0, 24, 24, 5), fill: colour }, { d, stroke: luma(colour) > 0.4 ? '#171717' : '#ffffff', sw: 2.1, m: [4.2, 4.2, 0.65] }];
const logoColour = (hex: string, theme: Theme) => (luma(hex) > 0.85 && theme === 'light' ? '#171717' : readable(hex, theme, 2.2));
const art = new Map<string, Layer[]>();
onLook(() => art.clear());
/** The drawing for an icon in a 24 by 24 box, or null while it loads. A tile takes the colour `tint` instead of its own. */
export function iconArt(name: string, color: string, theme: Theme, tint?: string): Layer[] | null {
  const key = `${name}|${color}|${theme}|${tint ?? ''}`;
  const hit = art.get(key);
  if (hit) return hit;
  if (typeof fetch === 'undefined') return null;
  if (!line || !brands) { void loadIcons(); return null; }
  const f = findIcon(name);
  // It may be one of the logos not fetched yet. If those cannot be had, it is a box until they can.
  if (!f && !ai) { void loadAi(); if (!failed.has('ai')) return null; }
  let out: Layer[];
  if (!f) out = [{ d: line['box'][0], stroke: color }];
  else if (f.kind === 'line') out = [{ d: line[f.name][0], stroke: color }];
  else if (f.kind === 'cloud') out = tile((line[f.glyph] ?? line['cloud'])[0], CAT[f.cat]);
  else if (f.kind === 'tile') { const t = TILES.get(f.name)!; out = tile(DRAWN[t.glyph] ?? (line[t.glyph] ?? line['box'])[0], tint ?? CAT[t.cat]); }
  else if (f.kind === 'ai') { const [, hex, shapes, eo] = ai![f.name], fill = theme === 'dark' && luma(`#${hex}`) < 0.03 ? '#ECECEC' : logoColour(`#${hex}`, theme); out = shapes.map((s) => ({ d: typeof s === 'string' ? s : s[0], fill, ...(eo ? { eo: true } : {}), ...(typeof s === 'string' ? {} : { o: s[1] }) })); }
  else {
    const s = shards.get(shardOf(f.name));
    if (!s) { void loadShard(shardOf(f.name)); return null; }
    out = [{ d: s[f.name], fill: logoColour(`#${brands[f.name][1]}`, theme) }];
  }
  art.set(key, out);
  return out;
}
/** Waits until every named icon can be drawn. Used before exporting. */
export async function iconsReady(names: Iterable<string>) {
  const all = [...names];
  await loadIcons();
  if (all.some((n) => !findIcon(n))) await loadAi();
  await Promise.all(all.map((n) => { const f = findIcon(n); return f?.kind === 'brand' ? loadShard(shardOf(f.name)) : null; }));
}

export interface IconHit { name: string; title: string; group: string }
/** Something that can be found: the words of its title, the other words for it, and how far behind the rest it comes. */
interface Known { hit: IconHit; own: string[]; more: string[]; flat: string; back: number }
const wordsOf = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
let known: Known[] = [], knownAt = -1;
function everything(): Known[] {
  if (knownAt === iconsLoaded()) return known;
  const out: Known[] = [], also = new Map<string, string[]>();
  for (const [word, name] of Object.entries(ALIAS)) also.set(name, [...(also.get(name) ?? []), word]);
  // The tiles come in the order they are listed, the most used first, and the others by the length of their name.
  const put = (hit: IconHit, words: string[], back: number) => { const own = wordsOf(hit.title); out.push({ hit, own, more: words, flat: own.join(''), back }); }, len = (s: string) => Math.min(s.length, 60) * 0.004;
  let i = 0;
  for (const t of TILES.values()) { put({ name: t.name, title: t.title, group: t.group }, [...t.words, ...wordsOf(t.name)].flatMap((w) => [w, ...(w.includes('-') ? wordsOf(w) : [])]).map((w) => w.toLowerCase()), i++ * 0.0005); }
  for (const n in line) put({ name: n, title: n.replace(/-/g, ' '), group: 'General' }, [...wordsOf(line[n][1]), ...(also.get(n) ?? [])], 0.3 + len(n));
  for (const n in ai) put({ name: findIcon(n)?.kind === 'ai' ? n : `logo-${n}`, title: ai[n][0], group: 'Logos' }, ['ai', n, ...(also.get(n) ?? [])], 0.15 + len(ai[n][0]));
  for (const n in brands) put({ name: findIcon(n)?.kind === 'brand' ? n : `logo-${n}`, title: brands[n][0], group: 'Logos' }, [n, ...(also.get(n) ?? [])], 0.2 + len(brands[n][0]));
  let j = 0;
  for (const [n, l] of OWN) for (const p of l) put({ name: `${p}-${n}`, title: `${VENDOR[p]} ${service(n)}`, group: 'Cloud' }, [{ aws: 'amazon', gcp: 'google', azure: 'microsoft' }[p], ...n.split('-')], (p === 'aws' ? 0.35 : 0.45) + j++ * 0.0005);
  knownAt = iconsLoaded();
  return (known = out);
}
/** How far a word is from what an icon is called, or nothing if it is not about that at all. */
function far(q: string, k: Known): number | undefined {
  if (k.own.includes(q)) return k.own[0] === q ? 0 : 0.1;
  if (k.more.includes(q)) return 0.9;
  if (k.own.some((w) => w.startsWith(q))) return 1;
  if (k.more.some((w) => w.startsWith(q))) return 2.5;
  // Within a word only from three letters on, or "ai" would find mail, train and containers.
  if (q.length > 2) { if (k.flat.includes(q)) return 3; if (k.more.some((w) => w.includes(q))) return 4; }
}
/** Icons by what they are called or used for, the closest first. Without a question, the most used of each kind. */
export function searchIcons(q: string, limit = 120): IconHit[] {
  if (!line || !brands || !ai) void loadAll();
  if (!line || !brands) return [];
  const all = everything(), asked = wordsOf(q), only = asked.some((w) => /^(logos?|brands?)$/.test(w)), qs = asked.filter((w) => !/^(icons?|logos?|brands?|symbols?)$/.test(w));
  if (!asked.length) {
    const each = new Map<string, IconHit[]>();
    for (const { hit } of all) if (TILES.has(hit.name)) { const l = each.get(hit.group) ?? []; if (!l.length) each.set(hit.group, l); if (l.length < 12) l.push(hit); }
    return [...each.values()].flat().slice(0, limit);
  }
  const one = qs.join(''), scored: [number, IconHit][] = [];
  for (const k of all) {
    if (only && k.hit.group !== 'Logos') continue;
    let sum = 0;
    // "agents" also means "agent".
    for (const w of qs) { const d = far(w, k) ?? (w.length > 3 && w.endsWith('s') ? far(w.slice(0, -1), k) : undefined); if (d === undefined) { sum = Infinity; break; } sum += d; }
    let best = qs.length ? sum / qs.length : 2;
    // Written together, as in "loadbalancer", or exactly this.
    if (one && (k.flat === one || TILE_NAMES.get(one) === k.hit.name)) best = -1; else if (one.length > 2 && k.flat.startsWith(one)) best = Math.min(best, 0.6);
    if (best < Infinity) scored.push([best + k.back, k.hit]);
  }
  return scored.sort((a, b) => a[0] - b[0]).slice(0, limit).map((x) => x[1]);
}
