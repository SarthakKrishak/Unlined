// Icons for AI, agents and system design that no icon set has ready made. Each is a coloured tile with a symbol, like
// the cloud services. A line holds the name, the symbol, and the words it is also found by. A word that starts with
// "=" is another name for it. The order is the one shown when nothing is searched for, so the usual ones go first.
// A symbol that starts with "$" is drawn below, the others are from Lucide.

/** A row of circles joined by lines, which stop at the edge of the circles. */
function wired(at: [number, number][], r: number, joined: [number, number][]): string {
  const n = (v: number) => +v.toFixed(2);
  return at.map(([x, y]) => `M${n(x - r)} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`).join('') + joined.map(([a, b]) => {
    const [x1, y1] = at[a], [x2, y2] = at[b], l = Math.hypot(x2 - x1, y2 - y1), u = ((x2 - x1) / l) * r, v = ((y2 - y1) / l) * r;
    return `M${n(x1 + u)} ${n(y1 + v)}L${n(x2 - u)} ${n(y2 - v)}`;
  }).join('');
}
const can = (x: number, y: number, w: number, h: number, e: number) => `M${x} ${y}a${w / 2} ${e} 0 1 0 ${w} 0a${w / 2} ${e} 0 1 0 ${-w} 0ZM${x} ${y}v${h}a${w / 2} ${e} 0 0 0 ${w} 0v${-h}`;
const box = (x: number, y: number, w: number, h: number, r = 1) => `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
export const DRAWN: Record<string, string> = {
  $bots: `${box(1.5, 10, 9, 9, 2)}${box(13.5, 10, 9, 9, 2)}M4.5 14.5h.01M7.5 14.5h.01M16.5 14.5h.01M19.5 14.5h.01M6 10V5h12v5`,
  $neural: wired([[4, 7], [4, 17], [12, 4], [12, 12], [12, 20], [20, 12]], 2, [[0, 2], [0, 3], [1, 3], [1, 4], [2, 5], [3, 5], [4, 5]]),
  $vectors: `${can(3, 5, 18, 14, 3)}M7.5 12.5l4.5 4 4.5-5M7.5 12.5h.01M12 16.5h.01M16.5 11.5h.01`,
  $spread: `${box(2, 9, 6, 6)}${box(17, 2, 5, 5)}${box(17, 9.5, 5, 5)}${box(17, 17, 5, 5)}M8 12h9M12.5 12V4.5H17M12.5 12v7.5H17`,
  $queue: `${box(1.5, 7, 21, 10, 2)}M8.5 7v10M15.5 7v10`,
  $copies: `${can(2, 6.5, 8.5, 11, 2)}${can(13.5, 6.5, 8.5, 11, 2)}`,
  $beside: `${box(2, 4, 12, 16, 2)}${box(17, 8.5, 5.5, 7, 1)}M14 12h3`,
  $gate: 'M4 21V11a8 8 0 0 1 16 0v10M9 21v-8a3 3 0 0 1 6 0v8M2 21h7M15 21h7',
  $cluster: `${box(2, 2, 20, 20, 3)}${box(6, 6, 4.5, 4.5)}${box(13.5, 6, 4.5, 4.5)}${box(6, 13.5, 4.5, 4.5)}${box(13.5, 13.5, 4.5, 4.5)}`,
  $topic: `${box(2, 3, 20, 4.5)}${box(2, 9.75, 14, 4.5)}${box(2, 16.5, 17, 4.5)}`,
  $pipe: `${box(1.5, 8, 5, 8)}${box(17.5, 8, 5, 8)}M6.5 12h11M13.5 8.5L17 12l-3.5 3.5`,
};

const LIST: [group: string, colour: string, words: string, icons: string][] = [
  ['AI agents', 'agent', 'ai agent agentic', `
ai-agent bot =agent =agents autonomous assistant worker llm robot
multi-agent-system $bots =multi-agent =multiagent agents swarm crew team collaboration crewai autogen
agent-orchestrator graph-hub =orchestrator orchestration coordinator conductor controller langgraph
supervisor-agent crown =supervisor manager lead boss hierarchical
sub-agent bot-plus =subagent child delegate spawn
tool-use wrench =tool-calling tools calling action plugin
function-calling square-function tool call
mcp-server plug =mcp-tools model context protocol tools connector
mcp-client plug-zap model context protocol
mcp-host app-window model context protocol client desktop
agent-memory brain-cog remember recall state mem0 letta
short-term-memory notepad-text scratchpad working buffer conversation history
long-term-memory library persistent store remember
human-in-the-loop user-check =hitl approval review oversight person
planner-agent list-todo =planner planning plan decompose steps tasks
researcher-agent search-sparkles =researcher deep research
coding-agent square-terminal =coder code developer software engineer swe
reviewer-agent scan-search =reviewer critic reflection check verify
router-agent split triage dispatcher routing classify intent
worker-agent hard-hat executor doer task
agent-handoff handshake =handoff hand off transfer delegate
agent-loop repeat react reason think act observe cycle
ai-chatbot bot-message-square =chat-bot chatbot chat conversation assistant support
ai-assistant sparkles =copilot-assistant copilot helper
voice-agent audio-lines speech phone call realtime conversation
browser-agent mouse-pointer-click =browser-use web automation click playwright
computer-use monitor-cog desktop control screen automation
web-search-tool search =web-search internet online google tavily serp
web-scraper bug =crawler =web-crawler spider scraping crawl firecrawl
code-interpreter square-code =code-execution python run execute
execution-sandbox box =sandbox code isolated e2b container safe run
file-search-tool file-search files documents lookup
a2a-protocol arrow-left-right =a2a agent2agent interoperability communication
agent-card id-card a2a profile capability
agent-registry book-user directory catalogue discovery
tool-registry toolbox catalogue tools
agent-skill graduation-cap =skills ability capability
agent-runtime circle-play =agent-executor engine harness execution host
agent-state save checkpoint persistence resume thread
agent-tracing footprints =agent-trace trace spans observability langsmith langfuse steps
agent-evaluation clipboard-check evals test score
agent-goal target objective task mission
guardrails shield-check =guardrail safety policy filter moderation rails
shared-memory share-2 blackboard state agents
episodic-memory rotate-ccw-clock history past events experience
semantic-memory brain facts knowledge
procedural-memory list-ordered how rules
agent-swarm hexagon many parallel hive
parallel-agents git-fork concurrent fan out
agent-debate messages-square discussion argue consensus
customer-support-agent headset service help desk
data-analyst-agent chart-column analysis sql bi
email-agent mail inbox reply
scheduling-agent calendar-check calendar meeting booking
sales-agent hand-coins lead outreach sdr
security-agent shield-user soc
devops-agent infinity sre infrastructure
rpa-bot robot-arm =rpa robotic process automation
trigger zap =event-trigger start webhook automation
automation-workflow workflow =ai-workflow n8n zapier make automation steps`],

  ['AI models', 'ml', 'ai ml machine learning', `
llm brain-circuit =large-language-model language model gpt genai generative foundation claude gemini llama
ai-model cpu-ai =model inference neural
prompt message-square-text =user-prompt instruction input
system-prompt scroll-text instructions persona role
prompt-template file-braces variables jinja
embedding-model chart-scatter =embedding =embeddings vector encoder
reranker arrow-down-wide-narrow =reranking rerank ranking cross encoder relevance
llm-gateway $gate =ai-gateway proxy litellm portkey openrouter model
llm-router split =model-router routing choose model
neural-network $neural =neural-net deep learning ann mlp perceptron layers
transformer layers =transformer-model attention encoder decoder architecture
attention focus =self-attention head query key value
reasoning-model lightbulb =reasoning thinking chain thought
multimodal-model shapes =multimodal vlm text image audio
vision-model scan-eye =computer-vision vlm image understanding cv
small-language-model brain =slm edge local phi
foundation-model atom base pretrained large
speech-to-text mic =asr =stt transcription whisper voice recognition
text-to-speech speech =tts voice synthesis speak
image-generation image-sparkles =text-to-image =image-model diffusion dalle flux generate picture
video-generation clapperboard =text-to-video =video-model sora veo generate
music-generation audio-waveform audio suno generate song
text-generation file-text-sparkles completion write generate
code-generation file-code codegen completion
diffusion-model blend =diffusion stable denoise noise
translation-model languages =machine-translation translate language nmt
summarization list-collapse =summarizer summary shorten tldr
classifier tags =classification label category
sentiment-analysis face-slightly-smiling emotion mood opinion
named-entity-recognition text-search =ner entity extraction
object-detection scan-box yolo bounding detect
image-segmentation lasso-select sam mask
face-recognition scan-face biometric detect
ocr scan-text =text-recognition optical character document extract
document-ai file-scan =document-processing idp parse invoice extract
anomaly-detection radar outlier fraud unusual
recommendation-engine thumbs-up =recommender =recommender-system suggest personalisation personalization
forecasting trending-up prediction predict time series
tokenizer whole-word =tokenization tokens split bpe
token-usage coins =tokens cost budget count
context-window fullscreen =context length tokens limit
context-engineering blocks =context-builder assemble context prompt
structured-output braces =json-output json schema format
streaming-response waves-horizontal =token-streaming sse stream tokens
chain-of-thought link =cot reasoning steps
prompt-chaining link-interlocked =prompt-chain sequence steps
few-shot-examples list-plus =few-shot examples demonstrations
llm-cache database-zap =semantic-cache =prompt-cache cache reuse
model-fallback life-buoy backup retry provider
hallucination ghost wrong made up error
grounding anchor =fact-check facts source truth
content-moderation shield-ban =moderation toxic filter safety
prompt-injection syringe jailbreak attack
llm-judge scale =llm-as-a-judge judge eval grade
llm-evaluation clipboard-list =evals =eval benchmark test score
ai-observability monitor-activity =llm-observability monitoring traces
mixture-of-experts component =moe experts router
decision-tree-model graph-star =random-forest forest xgboost boosting
regression-model chart-spline =regression linear logistic curve
clustering circles-small kmeans groups unsupervised
reinforcement-learning gamepad-2 =rl reward policy environment
responsible-ai hand-heart ethics fairness bias
explainability circle-question-mark =explainable-ai xai shap interpretability
robotics robot-arm arm manipulator embodied
autonomous-vehicle car =self-driving driving`],

  ['AI data and training', 'train', 'ai ml rag', `
rag book-search =retrieval-augmented-generation retrieval augmented generation knowledge
vector-database $vectors =vectordb =vector-db =vector-store store embeddings pinecone weaviate chroma qdrant milvus faiss pgvector
knowledge-store library-big base =kb documents wiki docs sources
knowledge-graph graph-path =graphrag =graph-rag ontology entities relations neo4j
retriever file-search-corner =retrieval search fetch top k
vector-search search-code =similarity-search nearest neighbour neighbor ann cosine
semantic-search text-search meaning query
hybrid-search combine bm25 keyword vector fusion
text-chunking scissors =chunking =text-splitter chunks split
document-loader file-down =doc-loader parser unstructured pdf
data-ingestion import =ingestion load collect
citations quote =citation source reference
query-rewriting replace =query-rewrite expansion hyde
training-job dumbbell =model-training train epochs
fine-tuning sliders-horizontal =finetuning =fine-tune sft adapt custom
lora-adapter puzzle =lora qlora peft adapter
rlhf user-star human feedback dpo preference alignment
reward-model trophy score rlhf preference
knowledge-distillation flask-round =distillation teacher student smaller
quantization binary gguf int8 int4 compress smaller
dataset sheet =training-data =data-set samples examples table
data-labeling tag =labeling =data-annotation annotation annotate labels
synthetic-data sparkle generated fake
feature-store store features feast
feature-engineering funnel features transform
model-registry package-check =model-hub versions mlflow artefact artifact
experiment-tracking flask-conical experiments runs wandb mlflow
hyperparameter-tuning sliders-vertical =hyperparameters search sweep optuna
model-deployment rocket =model-serving serve release endpoint
inference-server server-cog =inference =inference-endpoint vllm tgi triton serving
batch-inference list-checks offline bulk jobs
gpu-server gpu =gpu-cluster nvidia cuda h100 a100 accelerator
tpu microchip tensor accelerator google
npu cpu neural accelerator
edge-ai smartphone-charging =on-device-ai mobile local device
model-weights weight =weights parameters checkpoint safetensors
model-checkpoint save-all =checkpoint snapshot weights
ml-notebook notebook-text =notebook-ml jupyter colab experiment
ml-pipeline $pipe =mlops =mlops-pipeline kubeflow train deploy
model-monitoring chart-line =model-drift drift performance production
data-drift trending-up-down shift distribution change
loss-curve trending-down =gradient-descent loss training optimizer
confusion-matrix grid-2x2 accuracy precision recall
model-card file-badge documentation license
data-versioning git-commit-horizontal dvc version lineage`],

  ['Architecture', 'compute', 'system design architecture service', `
microservice hexagon =service component
microservices boxes =services distributed soa
api-gateway $gate =gateway apigw kong entry edge
load-balancer $spread =loadbalancer lb nginx haproxy l4 l7 alb traffic distribute balance
backend-service server-cog =backend =app-server application api
web-server server nginx apache http
frontend-app app-window =frontend =front-end react ui spa
monolith square =monolithic single application legacy
serverless-function lambda =serverless =faas function
background-worker cog =worker job async process celery sidekiq
cron-job calendar-clock =cron =job-scheduler schedule timer periodic
batch-job layers-2 =batch-processing bulk offline
bff merge =backend-for-frontend aggregator api
docker-container container =container-app image
kubernetes-cluster ship-wheel =k8s-cluster orchestration nodes
kubernetes-pod package =pod =k8s-pod container
virtual-machine monitor =vm instance hypervisor
compute-cluster $cluster =cluster nodes servers farm
auto-scaling chevrons-up-down =autoscaler =auto-scaler scale horizontal elastic grow
sidecar $beside =sidecar-proxy envoy dapr helper
service-mesh graph-ring =mesh istio linkerd envoy
service-discovery compass =service-registry registry consul eureka zookeeper
reverse-proxy arrow-right-left =proxy nginx envoy
rate-limiter gauge =rate-limiting =throttling token bucket leaky limit quota
circuit-breaker power-off resilience hystrix fail fast
retry-policy rotate-cw =retry backoff repeat attempt
id-generator hash uuid snowflake unique sequence
feature-flags toggle-right =feature-flag =feature-toggle launchdarkly experiment rollout
config-service settings-2 =configuration settings etcd
notification-service bell =notifications push alert
auth-service lock-keyhole login identity session
payment-service credit-card =payments billing stripe pay
search-service search =search-engine elasticsearch query
user-service users profile account
order-service shopping-cart orders checkout
inventory-service warehouse stock products
email-service mail-send smtp sendgrid mailer
sms-service message-square-more twilio text
chat-service messages-circle messaging realtime
media-service film =transcoder video encode transcode ffmpeg
file-service folder-open upload files
feed-service rss =news-feed timeline newsfeed social
geo-service map-pin =location-service location maps geohash quadtree
url-shortener link-horizontal tinyurl bitly short
legacy-system pc-case mainframe old
event-driven-architecture radio =eda events reactive
layered-architecture layers-plus tiers n-tier clean
hexagonal-architecture hexagon ports adapters clean
strangler-pattern sprout migration legacy
bounded-context square-dashed =domain ddd context aggregate
shared-library book-copy =shared-lib common package
business-logic workflow =rules-engine rules domain
external-system square-arrow-up-right =third-party =external-service =third-party-api vendor partner outside`],

  ['Data stores', 'data', 'system design architecture storage', `
sql-database database =relational-database =rdbms relational postgres mysql table
nosql-database file-braces-corner =nosql document mongodb dynamodb
cache-layer zap =redis-cache =in-memory-cache cache redis memcached fast
key-value-store key-round =kv-store =kv redis dynamodb etcd
document-store file-text =document-database mongodb json
graph-database waypoints =graph-db neo4j nodes edges
time-series-database chart-no-axes-combined =tsdb =time-series influxdb timescale prometheus metrics
wide-column-store columns-3 =columnar-database cassandra hbase bigtable scylla
in-memory-store memory-stick =in-memory-database ram redis
object-storage archive =object-store =blob-store =bucket s3 blob files minio
file-storage folder-tree =file-system nfs efs shared
block-storage hard-drive disk ebs volume ssd
data-warehouse warehouse snowflake bigquery redshift olap
data-lake droplets raw s3 iceberg delta
lakehouse house-wifi delta iceberg databricks
search-index list-tree =inverted-index elasticsearch opensearch lucene
primary-database database-check =master-database leader master write
read-replica $copies =replica =database-replica secondary follower slave read
database-replication database-backup =replication sync copy leader follower
sharding table-columns-split =shard =database-sharding partition horizontal split
partitioning table-rows-split =partition range hash split
database-index list-start =b-tree index lookup lsm
connection-pool link-horizontal pgbouncer connections pooling
write-ahead-log logs =wal journal commit append
change-data-capture git-compare-arrows =cdc debezium sync stream
materialized-view view precomputed query
database-migration database-arrow-up =schema-migration flyway liquibase
data-schema table-properties =schema model tables erd
data-backup cloud-backup =backups snapshot restore
event-log-store database-search event sourcing log append
session-store cookie =sessions session login redis
distributed-cache network redis cluster memcached
ledger book-open-check immutable transactions accounting
blockchain boxes-linked chain ledger web3 bitcoin ethereum smart contract`],

  ['Messaging', 'app', 'system design architecture event', `
message-queue $queue =job-queue =task-queue queue mq rabbitmq sqs async buffer
pub-sub megaphone =pubsub publish subscribe topic sns
event-bus cable =eventbus eventbridge events
event-stream waves-horizontal =event-streaming =streaming kafka kinesis pulsar stream
message-broker mails =broker kafka rabbitmq activemq nats
kafka-topic $topic =topic partition log
dead-letter-queue mail-x =dlq failed poison retry
event-producer send =producer publisher emit
event-consumer inbox =consumer subscriber listener consumer-group
priority-queue arrow-up-narrow-wide order urgent
delay-queue hourglass =delayed-queue wait scheduled later
stream-processing waves-arrow-down =stream-processor flink spark kafka realtime windowing
push-notification bell-ring =push-notifications apns fcm mobile
webhook-endpoint webhook =webhook-receiver callback http
websocket plug-zap =websocket-server =web-socket socket realtime bidirectional
server-sent-events radio-tower =sse push stream
long-polling refresh-cw =polling poll repeat
event-sourcing rotate-ccw-clock events history log replay
cqrs git-fork command query separation read write
saga-pattern route =saga distributed transaction compensate choreography
outbox-pattern mailbox =outbox =transactional-outbox reliable
fan-out arrows-up-from-line =fanout broadcast many
backpressure gauge flow control buffer`],

  ['Network and APIs', 'net', 'system design architecture network', `
cdn earth =content-delivery-network edge cloudflare akamai static
dns signpost =dns-server domain name resolver
rest-api braces =rest =http-api http json endpoint
graphql-api hexagon =graph-api query schema apollo
grpc-service arrow-left-right =grpc =rpc protobuf remote call
api-endpoint link =endpoint route url
public-internet globe =www web internet wan
edge-server antenna =edge =edge-node =pop location cdn
network-firewall brick-wall-fire packet filter block
private-network square-dashed-text =vpc =private-cloud virtual cloud network
subnet network =public-subnet =private-subnet cidr network
vpn-tunnel cable =vpn site encrypted wireguard
nat-gateway door-open =nat egress address translation
ingress-gateway log-in =ingress-controller inbound entry
egress log-out outbound exit
network-switch ethernet-port =switch lan layer
network-router router routing packets
bastion-host castle =bastion =jump-host ssh jump
port-binding usb-c-port =port expose
tls-termination lock-open =ssl-termination https ssl certificate offload
http-request arrow-right =request call get post
http-response arrow-left =response reply answer
oauth-callback undo redirect
api-documentation book-open-text =api-docs openapi swagger
api-versioning milestone version v1 v2
geo-routing map-pinned latency region nearest
iot-gateway router =iot-hub mqtt devices
satellite-link satellite-dish starlink space
wireless-network wifi =wlan access point
5g-network radio-tower =5g =cellular mobile tower base station`],

  ['Security', 'security', 'system design architecture security', `
authentication user-check =authn =login sign in identity
authorization user-key =authz permissions rbac abac access roles
identity-provider id-card-lanyard =idp okta auth0 keycloak entra
single-sign-on key-square =sso saml oidc login
multi-factor-authentication smartphone-nfc =mfa =2fa =two-factor otp passkey
oauth key =oauth2 =openid-connect token consent grant
jwt-token ticket-check =jwt =access-token =bearer-token token session
api-key key-square secret credential
secrets-vault vault =secrets-manager =secret-store hashicorp secret credentials
encryption lock-keyhole =encrypted aes cipher at rest
decryption lock-keyhole-open decrypt
key-management rotate-ccw-key =key-rotation kms keys hsm
web-application-firewall brick-wall-shield =waf owasp block
tls-certificate certificate =ssl-certificate =certificate x509 https ca
ddos-protection shield-ban =ddos flood attack cloudflare shield
zero-trust shield-question-mark verify never beyondcorp
security-policy gavel =policy-engine opa rules
access-control-list list-checks =acl allow deny rules
audit-log scroll-text =audit-trail =audit history compliance who
intrusion-detection siren =ids =ips alert attack
vulnerability-scan bug-stop =vulnerability cve scanner snyk
penetration-test crosshair =pentest attack red team
threat-actor hat-glasses =hacker =attacker adversary
malware virus trojan ransomware infection
siem shield-cog splunk events security monitoring
data-privacy eye-off =privacy gdpr pii masking hide
pii-redaction eraser =redaction =data-masking mask personal
compliance-check clipboard-check =compliance soc2 gdpr hipaa iso
captcha bot-off human robot challenge
biometrics fingerprint-pattern =biometric touch id passkey`],

  ['Operations', 'ops', 'system design architecture devops', `
monitoring monitor-activity =observability prometheus grafana datadog health
metrics chart-column =metrics-server prometheus numbers measure
logging logs =log-aggregation =centralized-logging elk loki splunk logs
distributed-tracing footprints =tracing =traces opentelemetry jaeger zipkin spans
alerting bell-electric =alert =alertmanager pagerduty warn notify
monitoring-dashboard layout-dashboard =ops-dashboard grafana panels charts
health-check heart-pulse =healthcheck =liveness-probe heartbeat ping alive
ci-cd-pipeline infinity =ci-cd =cicd =devops continuous integration delivery jenkins actions
build-server hammer =build =ci compile jenkins
deployment rocket =deploy =release ship launch
canary-release bird =canary-deployment gradual rollout
blue-green-deployment replace-all =blue-green switch release
rollback undo-2 revert previous
infrastructure-as-code file-code-corner =iac terraform pulumi cloudformation ansible
gitops git-merge argocd flux sync
code-repository folder-git-2 =repo =git-repo =source-control github gitlab
artifact-repository package-open =artifact-store nexus artifactory registry
image-registry container =docker-registry docker images ecr
incident flame =outage fire emergency down
on-call phone-call =pagerduty-oncall pager duty support
runbook book-open-check =playbook guide steps
disaster-recovery life-buoy =dr backup restore rto rpo
failover shuffle =fail-over switch standby active passive
high-availability badge-check =ha redundancy uptime nines
fault-tolerance umbrella =resilience redundancy
multi-region globe =geo-distributed regions global
cloud-region map-pin =region location
availability-zone map-pinned =az zone data center
data-center building-complex =datacenter on premises racks
on-premises building =on-prem =onprem own servers
hybrid-cloud cloud-cog =multi-cloud mixed
latency timer =response-time delay milliseconds p99
throughput gauge =qps =rps requests per second capacity
service-level-objective goal =slo =sla =sli error budget agreement
load-test weight =load-testing =stress-test k6 jmeter performance
chaos-engineering tornado =chaos chaos-monkey failure
test-suite test-tubes =unit-tests =tests testing qa
staging-environment traffic-cone =staging test environment preview
production-environment circle-check-big =production prod live
cloud-cost circle-dollar-sign =finops billing spend budget`],

  ['Distributed systems', 'analytics', 'system design architecture distributed', `
consistent-hashing orbit =hash-ring ring nodes virtual
leader-election crown =leader zookeeper raft master
consensus vote =raft =paxos quorum agreement
quorum users-round majority read write votes
distributed-lock lock =mutex =lock-manager redlock zookeeper
gossip-protocol messages-circle =gossip membership swim
bloom-filter funnel probabilistic membership
heartbeat activity =heart-beat alive ping failure detection
cap-theorem triangle =cap consistency availability partition
eventual-consistency hourglass-cog =eventually-consistent converge
strong-consistency scale =linearizability acid
idempotency copy-check =idempotency-key duplicate once
deduplication copy-x =dedup duplicates unique
two-phase-commit git-commit-vertical =2pc transaction coordinator
clock-sync clock-check =vector-clock =lamport-clock ntp ordering time
coordinator graph-hub =coordination-service zookeeper etcd
split-brain split partition network failure
map-reduce merge =mapreduce hadoop shuffle
hot-spot flame-kindling =hotspot =hot-partition skew
thundering-herd rabbit stampede cache spike`],

  ['Data and analytics', 'analytics', 'system design architecture data', `
data-pipeline $pipe =pipeline dag airflow flow
etl-pipeline arrow-right-left =etl =elt extract transform load dbt
data-transformation replace =transform dbt clean map
data-source database-arrow-up =source origin input
data-sink database-arrow-down =sink destination output
analytics-engine chart-no-axes-combined =analytics clickhouse druid olap
bi-dashboard chart-pie =business-intelligence =bi tableau looker metabase power report
report file-chart-column =reporting document numbers
data-quality list-check =data-validation validate great expectations
data-catalog book-open =metadata-store metadata governance datahub
data-governance landmark =data-steward policy ownership lineage
data-lineage git-graph origin trace provenance
data-mart shopping-basket department subset
olap-cube cuboid =cube dimensions
clickstream mouse-pointer-click =click-tracking events tracking analytics
ab-testing flask-conical =ab-test =a-b-test experiment variant split
workflow-orchestrator workflow =airflow-dag airflow temporal prefect dagster
spreadsheet-data file-spreadsheet =csv-file csv excel sheet
real-time-analytics chart-area =realtime-analytics live stream
funnel-analysis funnel conversion steps`],

  ['Clients and people', 'actor', 'system design architecture client', `
end-user user-round =client =customer person visitor actor
customers users-round group users =audience people
web-browser app-window-mac =web-client chrome page
mobile-app smartphone =mobile-client ios android phone
desktop-app monitor =desktop-client windows mac electron
web-app panel-top =web-application site spa
command-line square-terminal =cli terminal shell console
client-sdk package =sdk library npm integrate
admin-user user-cog =admin =administrator operator back office
admin-panel panel-left =back-office =admin-dashboard console manage
developer laptop =programmer engineer coder
data-scientist user-round-search =ml-engineer analyst
support-staff headset =support help operator agent
iot-device microchip =iot =smart-device embedded hardware
sensor thermometer =iot-sensor temperature measure
smart-watch watch =wearable apple
smart-tv tv =television streaming box
smart-speaker speaker =voice-assistant alexa home
pos-terminal credit-card-reader =pos =point-of-sale card shop
security-camera cctv =camera-feed cctv video
game-client gamepad-2 =game player console
robot-device robot-vacuum hardware machine`],

  ['Business', 'biz', 'business process', `
payment-gateway credit-card =payment-processor stripe paypal checkout
checkout shopping-bag cart buy purchase
crm contact-round salesforce hubspot customers
erp factory sap resources
cms newspaper =content-management wordpress content
invoice receipt-text =billing bill
bank landmark =banking finance money
digital-wallet wallet =e-wallet pay
fraud-detection scan-search =fraud risk suspicious
kyc-check id-card =kyc identity verify onboarding
subscription repeat-2 =subscriptions recurring plan
marketplace store =storefront sellers shop
shipping truck =delivery =logistics courier
approval-step stamp =approval sign off
decision-point diamond =decision condition branch if
manual-step hand =manual-task person by hand
start-event circle-play =start begin
end-event circle-stop =finish done
service-desk concierge-bell =helpdesk =ticketing tickets jira
contract file-pen-line =agreement sign legal
requirements clipboard-list =spec specification prd
roadmap map =project-plan milestones plan
team-meeting video =video-call meeting zoom
feedback message-square-heart =user-feedback review rating`],
];

export interface Tile { name: string; title: string; group: string; cat: string; glyph: string; words: string[] }
const SHORT = new Set('ai llm mcp a2a rag api sql nosql cdn dns gpu tpu npu ml lora rlhf ocr url id bff cqrs jwt oauth ddos siem pii tls kyc crm erp cms pos iot etl bi olap cap nat vpn http grpc rest rpa cron geo sms 5g tv sdk ab ci cd cot'.split(' '));
const TITLE: Record<string, string> = { 'ddos-protection': 'DDoS protection', 'single-sign-on': 'Single sign-on', 'knowledge-store': 'Knowledge base', 'event-log-store': 'Event store', 'execution-sandbox': 'Code sandbox', 'ai-chatbot': 'AI chatbot', 'ci-cd-pipeline': 'CI/CD pipeline', 'ab-testing': 'A/B testing', 'pub-sub': 'Pub/sub', oauth: 'OAuth', 'oauth-callback': 'OAuth callback', 'graphql-api': 'GraphQL API', 'grpc-service': 'gRPC service', 'cron-job': 'Cron job', 'geo-service': 'Geo service', 'geo-routing': 'Geo routing', 'lora-adapter': 'LoRA adapter', websocket: 'WebSocket', gitops: 'GitOps', 'devops-agent': 'DevOps agent', 'iot-device': 'IoT device', 'iot-gateway': 'IoT gateway', 'human-in-the-loop': 'Human in the loop', 'kafka-topic': 'Kafka topic', 'kubernetes-cluster': 'Kubernetes cluster', 'kubernetes-pod': 'Kubernetes pod', 'docker-container': 'Docker container', 'rest-api': 'REST API' };
const JOINED = /\b(in memory|key value|real time|event driven|short term|long term|blue green|fine tuning|time series|dead letter|multi agent|multi region|multi factor|two phase|wide column|few shot|write ahead|sub agent|server sent)\b/i;
const titled = (n: string) => TITLE[n] ?? n.split('-').map((w, i) => (w === 'nosql' ? 'NoSQL' : SHORT.has(w) ? w.toUpperCase() : i ? w : w[0].toUpperCase() + w.slice(1))).join(' ').replace(JOINED, (m) => m.replace(/ /g, '-'));

export const TILES = new Map<string, Tile>();
/** Other names, written without spaces or dashes. */
export const TILE_NAMES = new Map<string, string>();
export const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
for (const [group, cat, more, icons] of LIST) for (const l of icons.trim().split('\n')) {
  const [name, glyph, ...words] = l.trim().split(/\s+/);
  TILES.set(name, { name, title: titled(name), group, cat, glyph, words: [...words.map((w) => w.replace(/^=/, '')), ...more.split(' ')] });
  for (const w of [name, ...words.filter((x) => x[0] === '=').map((x) => x.slice(1))]) if (!TILE_NAMES.has(plain(w))) TILE_NAMES.set(plain(w), name);
}
