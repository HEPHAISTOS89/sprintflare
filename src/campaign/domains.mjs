import { key } from '../common/safety.mjs';

// A role pack guides what to look for, never what the candidate may claim.
// Skill lists are search vocabulary, not mandatory requirements.
function role(name, title, skills, style, intent, avoid, order = 'experience') {
  return { name, title, skills: skills.split('|'), style, intent, avoid, order };
}
export const roles = {
  mobile: role(
    'Mobile engineering',
    /\b(?:mobile|ios|android|flutter|react native|swiftui)\b/i,
    'Flutter|Dart|iOS|Android|Swift|SwiftUI|React Native|Kotlin|Java|Accessibility|Testing|Performance|App Store|Google Play|Supabase',
    'technical',
    'Show a feature you delivered, how you tested it and which devices or people it reached.',
    'Do not turn a store listing into evidence of active users.'
  ),
  platform: role(
    'Cloud & reliability',
    /\b(?:devops|infrastructure|platform engineer|cloud engineer|sre|reliability|production engineer|site reliability)\b/i,
    'CI/CD|Linux|Docker|Kubernetes|AWS|GCP|Azure|Terraform|Monitoring|Observability|Bash|Python|Go|GitLab CI|GitHub Actions|Incident response|Networking|Ansible',
    'technical',
    'Describe a real deployment, recovery, or operational constraint and your contribution.',
    'Do not infer production ownership or uptime from a configuration file.'
  ),
  machine: role(
    'Machine learning',
    /\b(?:machine learning|computer vision|ml|artificial intelligence|ai|nlp|deep learning|llm|modeling engineer)\b/i,
    'Machine learning|PyTorch|TensorFlow|Python|SQL|NLP|Computer vision|Evaluation|LLM|MCP|RAG|Embeddings|Information retrieval|Statistics|Testing|CUDA|C++|ONNX',
    'technical',
    'Connect a task or dataset to the model choice and how you evaluated it.',
    'Label synthetic benchmarks. Never equate a local evaluation with production performance.'
  ),
  backend: role(
    'Backend engineering',
    /\b(?:back[ -]?end|server.side|distributed systems|database engineer|api engineer)\b/i,
    'REST APIs|SQL|PostgreSQL|Python|Go|Java|Rust|Node.js|TypeScript|FastAPI|Linux|AWS|Redis|Distributed systems|Databases|Testing|Concurrency|Kafka|Docker|Supabase',
    'technical',
    'Explain the service or data path you built, the constraint, and how you verified it.',
    'Do not infer high traffic, scalability or availability from architecture alone.'
  ),
  data: role(
    'Data & analytics',
    /\b(?:data|analytics|business intelligence|bi analyst|statistician)\b/i,
    'SQL|Python|R|pandas|ETL|Data pipelines|Statistics|Excel|Tableau|Power BI|Visualization|Forecasting|Spark|dbt|Data quality|PostgreSQL|Machine learning',
    'technical',
    'Show the source, data-quality checks and a decision the analysis informed.',
    'Do not present observational correlations as causal effects.'
  ),
  research: role(
    'Research',
    /\b(?:research|scientist|postdoc|laboratory|lab assistant|academic)\b/i,
    'Research|Experimental design|Statistics|Python|R|Data quality|Simulation|Literature review|Technical writing|Analysis|Evaluation|MATLAB|Testing',
    'editorial',
    'Lead with the research question, method, limitations and your own contribution.',
    'Do not describe drafts as publications or a team result as individual work.',
    'education'
  ),
  product: role(
    'Product management',
    /\b(?:product (?:manager|management|owner|strategy)|program manager|associate product|apm)\b/i,
    'Product strategy|User research|Roadmap|Prototyping|Stakeholder management|SQL|Analytics|Experimentation|A/B testing|Writing|Prioritization|Market research',
    'editorial',
    'Start with a user problem and the decision you made. State what changed only if supported.',
    'Do not present team-wide outcomes as solely yours.'
  ),
  finance: role(
    'Finance',
    /\b(?:finance|financial|accounting|accountant|investment|credit analyst|audit|banker|risk analyst|quantitative analyst)\b/i,
    'Excel|Accounting|Financial modeling|Valuation|Budgeting|Forecasting|Audit|Reconciliation|Risk analysis|SQL|Python|Power BI|GAAP|Financial reporting',
    'classic',
    'Lead with the financial decision, controls and reconciled amounts with time periods.',
    'Do not publish confidential deal values or turn coursework into client experience.'
  ),
  marketing: role(
    'Marketing & growth',
    /\b(?:marketing|growth|communications|brand|content strategist|social media|copywriter)\b/i,
    'Marketing|SEO|Content strategy|Analytics|Campaigns|A/B testing|Copywriting|CRM|Google Analytics|Market research|Social media|Writing|Email marketing',
    'editorial',
    'Connect the audience and channel to a specific piece of work and a measured response.',
    'Do not mix reach, conversion and revenue or invent attribution.'
  ),
  civil: role(
    'Civil engineering',
    /\b(?:civil|structural|transportation|construction|geotechnical|traffic engineer|highway engineer)\b/i,
    'AutoCAD|Civil 3D|GIS|Revit|Surveying|Transportation|Traffic safety|Structural analysis|Hydrology|Project management|Technical writing|MATLAB|Excel|Python',
    'classic',
    'Describe the site, engineering method, design constraint and deliverable.',
    'Do not infer a license or authority to sign off on designs.'
  ),
  software: role(
    'Software engineering',
    /\b(?:software|developer|swe|full.?stack|front.?end|programmer|web engineer|ingénieur logiciel)\b/i,
    'JavaScript|TypeScript|Python|Go|C++|C#|C|Java|Rust|React|Next.js|Node.js|SQL|REST APIs|Git|Testing|Algorithms|Data structures|Object-oriented programming|Linux|Docker|CI/CD|AWS|Three.js|Document processing',
    'technical',
    'Lead with one shipped behavior, your implementation choices and how you tested it.',
    'A dependency is not proof of authorship or proficiency.'
  ),
  general: role(
    'General',
    /.*/,
    'Communication|Writing|Analysis|Leadership|Project management|Customer service|Operations|Excel|Planning|Training|Research|Documentation',
    'classic',
    'Use a specific problem, action and result in language used in this profession.',
    'Preserve job titles and dates. Exclude unsupported claims.'
  ),
};
export function roleOf(title, custom) {
  if (custom) return { ...custom, code: 'custom' };
  const [code, pack] = Object.entries(roles).find(([, x]) => x.title.test(title));
  return { code, ...pack };
}
// Additional vocabulary is shared across professions, rather than inferred
// from a person's profile. A keyword here never adds a candidate skill.
const additional = [
  'QlikView|Teradata|Qlik Sense|Business intelligence|Data visualization|Tableau Prep|dbt|Power Automate Desktop|Financial reporting|Accounts payable|Accounts receivable|Payroll|Budget forecasting',
  'PowerShell|Microsoft Power Platform|Copilot Studio|Okta|Google Workspace|Endpoint management|Chatbots|Low-code development|Information security',
  'HTML|CSS|Vue.js|Angular|Svelte|Redux|Tailwind CSS|WebAssembly|WebSockets|Web accessibility|WCAG|GraphQL|gRPC|OpenAPI|Express.js|NestJS|Spring Boot|Django|Flask|ASP.NET Core|.NET|Ruby|Ruby on Rails|PHP|Scala|Elixir|Shell|Lua|Haskell|Objective-C|Jetpack Compose',
  'MySQL|SQLite|MongoDB|DynamoDB|BigQuery|Snowflake|Redshift|Elasticsearch|OpenSearch|Databricks|Data modeling|Data warehousing|Data governance|Airflow|Apache Beam|Apache Flink|Apache Iceberg|NumPy|SciPy|Matplotlib|Polars|Jupyter|DAX|Power Query|Looker|SQL transactions|Query indexes|Query plans|Database migrations|SQL views|Connection pooling',
  'scikit-learn|Keras|JAX|Hugging Face|Transformers|Deep learning|Generative AI|AI agents|Prompt engineering|Fine-tuning|LangChain|LangGraph|LlamaIndex|Vector databases|Vector search|FAISS|pgvector|Pinecone|MLflow|MLOps|Model deployment|Feature engineering|Model evaluation|Time series|XGBoost|OpenCV|Reinforcement learning|Recommendation systems|Data structures|Parallel computing',
  'Microservices|Event-driven architecture|Message queues|RabbitMQ|SQS|AWS Lambda|Amazon S3|Amazon EC2|CloudFormation|Infrastructure as code|Helm|Prometheus|Grafana|OpenTelemetry|Datadog|Jenkins|Argo CD|Serverless|OAuth|OpenID Connect|Identity and access management|Security engineering|Idempotency|Failure recovery|Instrumentation|Test automation|Jest|Playwright|Cypress|Selenium|JUnit|pytest|Test-driven development|Socket programming|Operating systems|Embedded systems|Robotics|FPGA|Verilog',
  'Figma|Jira|Confluence|Agile|Scrum|Kanban|Product analytics|Product discovery|Product requirements|Product launches|Go-to-market|Competitive analysis|Market sizing|User interviews|Usability testing|Product design|UX design|Design systems|Wireframing|Customer discovery|Requirements gathering|User stories|OKRs|KPIs|Cross-functional collaboration|Backlog management|Product lifecycle|Amplitude|Mixpanel|Google Tag Manager|Salesforce CRM|HubSpot|Customer segmentation|Conversion optimization|Attribution modeling|Brand strategy',
  'Financial analysis|FP&A|Cash flow analysis|Variance analysis|Due diligence|Portfolio management|Tax accounting|IFRS|QuickBooks|SAP ERP|VBA|Supply chain management|Inventory management|Procurement|Lean Six Sigma|Process improvement|SPSS|Stata|SAS|Hypothesis testing|Regression analysis|Qualitative research|Quantitative research|Survey design|ArcGIS|BIM|CAD drafting|Construction management|Project scheduling|Cost estimation|Finite element analysis|SolidWorks|Civil engineering',
].flatMap((group) => group.split('|'));
const aliases = {
  'Microsoft Power Platform': ['Power Platform', 'Power Apps', 'Power Automate'],
  Chatbots: ['chatbot'],
  'Low-code development': ['low-code tools', 'low-code platforms'],
  'Failure recovery': ['error recovery', 'recovery from failures', 'retry policies'],
  'scikit-learn': ['sklearn', 'scikit learn'],
  'AI agents': ['agentic AI', 'AI agent', 'agentic workflows', 'LLM agents'],
  'Generative AI': ['GenAI', 'generative artificial intelligence'],
  'Deep learning': ['deep neural networks', 'apprentissage profond'],
  'Fine-tuning': ['fine tuning', 'finetuning'],
  RAG: ['retrieval-augmented generation', 'retrieval augmented generation'],
  MCP: ['model context protocol'],
  NLP: ['natural language processing'],
  'Information retrieval': ['recherche d’information', 'recherche documentaire'],
  'Vector search': ['similarity search', 'semantic search'],
  'Vector databases': ['vector database', 'vector DBs'],
  'Computer vision': ['vision par ordinateur'],
  'Data pipelines': ['data pipeline'],
  'Power BI': ['PowerBI'],
  Spark: ['Apache Spark', 'PySpark'],
  'Apache Flink': ['Flink'],
  Airflow: ['Apache Airflow'],
  Kafka: ['Apache Kafka'],
  DynamoDB: ['Amazon DynamoDB'],
  'Amazon S3': ['AWS S3'],
  'AWS Lambda': ['Amazon Lambda'],
  'OpenID Connect': ['OIDC'],
  'Infrastructure as code': ['IaC'],
  'Identity and access management': ['IAM'],
  OAuth: ['OAuth2', 'OAuth 2.0'],
  WebSockets: ['WebSocket'],
  'Vue.js': ['VueJS'],
  'Express.js': ['ExpressJS'],
  Microservices: ['microservice architecture'],
  'Test-driven development': ['TDD'],
  'Query indexes': ['database indexing', 'SQL indexes'],
  'SQL transactions': ['database transactions', 'transaction management'],
  Prototyping: ['rapid prototyping', 'prototypage'],
  'Product analytics': ['product metrics', 'analyse produit'],
  'Market sizing': ['market estimation'],
  'Product requirements': ['PRD', 'PRDs'],
  'Product launches': ['product launch'],
  'Product strategy': ['stratégie produit'],
  'Go-to-market': ['go to market', 'GTM strategy'],
  'User research': ['UX research', 'recherche utilisateur'],
  'User interviews': ['customer interviews', 'entretiens utilisateurs'],
  'UX design': ['user experience design'],
  Wireframing: ['wireframes'],
  Roadmap: ['roadmaps', 'roadmapping', 'feuille de route'],
  Prioritization: ['prioritisation', 'priorisation'],
  KPIs: ['KPI', 'key performance indicators'],
  OKRs: ['OKR', 'objectives and key results'],
  'Cross-functional collaboration': ['cross functional collaboration', 'cross-functional teams'],
  'Project management': ['gestion de projet'],
  'Financial analysis': ['analyse financière'],
  'FP&A': ['financial planning and analysis'],
  BIM: ['building information modeling', 'building information modelling'],
  GIS: ['geographic information systems'],
  'REST APIs': ['RESTful', 'REST API', 'RESTful APIs', 'REST services', 'API development'],
  'Document processing': ['document intelligence', 'document analysis'],
  'Object-oriented programming': ['object oriented programming', 'OOP'],
  'GitLab CI': ['GitLab CI/CD'],
  PostgreSQL: ['Postgres'],
  React: ['React.js', 'ReactJS'],
  'Node.js': ['NodeJS', 'Node JS'],
  'Next.js': ['NextJS'],
  'Three.js': ['ThreeJS'],
  Go: ['Golang'],
  'C#': ['C Sharp'],
  'CI/CD': ['continuous integration', 'CI / CD'],
  'Machine learning': ['ML', 'apprentissage automatique'],
  LLM: ['LLMs', 'large language models', 'large language model'],
  AWS: ['Amazon Web Services'],
  GCP: ['Google Cloud'],
  Git: ['version control with git'],
  'A/B testing': ['A/B tests'],
  Visualization: ['data visualization'],
  Statistics: ['statistical analysis'],
  Testing: ['unit testing', 'unit tests', 'integration tests', 'automated tests'],
  Kubernetes: ['K8s'],
  Experimentation: ['experiments'],
  'Financial modeling': ['financial modelling'],
  Excel: ['Microsoft Excel'],
};
const names = [...Object.values(roles).flatMap((r) => r.skills), ...additional];
const normalized = new Map();
for (const name of names)
  for (const text of [name, ...(aliases[name] || [])]) normalized.set(key(text), name);
export const canonical = (s) => normalized.get(key(s)) || key(s);
export const skillCatalog = Object.freeze([...new Set(names)]);
const unique = skillCatalog;
const buildTerm = (term) => {
  const words = [term, ...(Object.hasOwn(aliases, term) ? aliases[term] : [])]
    .map((l) => l.replace(/[.*+?^$()|[\]\\]/g, '\\$&'))
    .join('|');
  return new RegExp(
    '(?<![\\p{L}\\p{N}+#])(?:' + words + ')(?![\\p{L}\\p{N}+#])',
    ['C', 'R', 'Go'].includes(term) ? 'u' : 'iu'
  );
};
const base = new Map([...unique].map((n) => [n, buildTerm(n)]));
const shortExclusions = new Map(
  ['C', 'R', 'Go'].map((name) => [name, new RegExp(base.get(name).source, 'iu')])
);
// Preserve literal disclosure exclusions, including names, and extend them
// to catalog aliases. A withheld technology cannot re-enter through a synonym.
export function withheld(value, avoid) {
  if (!avoid?.length || !value) return false;
  const text = key(value);
  return avoid.some((t) => {
    const skill = canonical(t);
    // "C", "R" and "Go" are also fragments of ordinary words. Keep the
    // exclusion literal for private names but use word boundaries for these.
    if (shortExclusions.has(skill)) return shortExclusions.get(skill).test(String(value));
    return text.includes(key(t)) || base.get(skill)?.test(String(value));
  });
}
export function skillTerms(text, extra = []) {
  const terms = new Map(base);
  for (const s of extra) if (!terms.has(canonical(s))) terms.set(canonical(s), buildTerm(s));
  const nested = {
    Research: /\b(?:user|market|qualitative|quantitative|UX) research\b/gi,
    Analytics: /\b(?:product|google) analytics\b/gi,
    Evaluation: /\bmodel evaluation\b/gi,
    Accessibility: /\bweb accessibility\b/gi,
    '.NET': /\bASP\.NET Core\b/gi,
    SQL: /\bSQL (?:indexes|transactions|views)\b/gi,
    'C++': /\bObjective-C\+\+/g,
    Testing: /\b(?:A\/B|usability|hypothesis) testing\b/gi,
    React: /\bReact (?:Native|to|quickly|promptly|appropriately)\b/gi,
    Spark:
      /(?<!Apache )\bspark (?:(?:new|renewed|greater|a|the|your) )?(?:innovation|creativity|curiosity|change|interest|conversations?|joy|collaboration|ideas?|debate)\b/gi,
    Excel: /(?<!Microsoft )\bexcel (?:at|in (?:a|an|this|the|our|their|your)|under|as (?:a|an))\b/gi,
    Swift: /\bswift (?:action|response|resolution|delivery|decisions?|turnaround)\b/gi,
    Marketing: /\bEmail marketing\b/gi,
    Analysis:
      /\b(?:risk|structural|statistical|financial|competitive|cash flow|variance|regression|finite element) analysis\b/gi,
    Writing: /\bTechnical writing\b/gi,
    C: /\b(?:Objective-C|C-suite|C-level|Series C|Class C|vitamin C|°C)\b/g,
    Rust: /\brust (?:prevention|resistance|removal)\b/gi,
    Go: /\b(?:Go to|Go ahead|Go beyond|Go further|Go back|Go for|Go through|Go above|Go-to-market)\b/g,
  };
  return [...terms]
    .filter(
      ([term, rx]) =>
        rx.test(Object.hasOwn(nested, term) ? text.replace(nested[term], ' ') : text) &&
        !(
          term === 'R' &&
          text.includes('R&D') &&
          !/\bR(?:,| programming| studio|\s+and (?:Python|SQL))\b/.test(text)
        )
    )
    .map(([name]) => name);
}
export function domainSummary(title, custom) {
  const { code, name, skills, style, intent, avoid, order } = roleOf(title, custom);
  return { code, name, skills, style, intent, avoid, order };
}
