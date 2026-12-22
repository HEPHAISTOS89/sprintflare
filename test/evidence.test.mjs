import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { githubReader } from '../src/profile/github.mjs';
import { Workspace, inspectProject, requirementsFor, skillCatalog, skillTerms } from '../src/index.mjs';
import { sample, exampleJob } from '../src/simulation/fixtures.mjs';
import { setup, write } from './support.mjs';

const git = { id: 'sampleproject', repository: 'owner/repo', ref: 'main', author: 'author', maxFiles: 4 };
const A = 'a'.repeat(40),
  B = 'b'.repeat(40),
  C = 'c'.repeat(40),
  D = 'd'.repeat(40);
function fakeGitHub({
  text = 'CREATE INDEX posts ON items USING gin(body);',
  commit = A,
  truncated = false,
  identity = 43,
  login = 'author',
  gates,
  blobSha = C,
} = {}) {
  const calls = [];
  const read = async (path, access, signal) => {
    assert(['public', 'gh'].includes(access));
    assert(signal instanceof AbortSignal);
    const prefix = '/repos/owner/repo';
    assert.ok(path.startsWith(prefix));
    const suffix = path.slice(prefix.length);
    calls.push(suffix);
    if (!suffix) return { id: identity, full_name: 'owner/repo', private: false, default_branch: 'main' };
    if (suffix.startsWith('/commits?per_page=1&sha=')) return [{ sha: commit, commit: { tree: { sha: B } } }];
    if (suffix.startsWith('/commits?sha=' + commit + '&author=author&'))
      return [{ sha: commit, author: { login } }];
    if (suffix === '/commits?sha=' + commit + '&path=src%2Fquery.sql&author=author&per_page=3')
      return [{ sha: commit, author: { login } }];
    if (suffix === '/git/trees/' + B + '?recursive=1')
      return {
        sha: B,
        truncated,
        tree: [
          { type: 'blob', mode: '100644', path: 'src/query.sql', sha: C, size: Buffer.byteLength(text) },
          { type: 'blob', mode: '120000', path: 'src/other.sql', sha: A, size: 4 },
          { type: 'commit', mode: '160000', path: 'library', sha: C },
          ...[
            '../x.py',
            'data/users.sql',
            '.git/refs.js',
            'src/.env',
            'src/credentials.py',
            'src/private/test.js',
            '/tmp/a.js',
            'src/../../test.py',
            'src/../x.js',
            'src\\dir\\x.js',
            'tmp/a.js',
            'node_modules/pkg/index.mjs',
          ].map((path) => ({ type: 'blob', mode: '100644', path, sha: A, size: 2 })),
        ],
      };
    if (suffix === '/git/blobs/' + C) {
      if (gates) await gates();
      return {
        encoding: 'base64',
        size: Buffer.byteLength(text),
        sha: blobSha,
        content: Buffer.from(text).toString('base64'),
      };
    }
    throw Error('Unexpected request');
  };
  return { read, calls };
}
const role = (description, id = 1) =>
  exampleJob(0, { id, questions: false, changes: { title: 'Backend Engineer', description } });
test('GitHub reader pins one commit, scopes reads, retains no source and treats author metadata only as a hint', async (t) => {
  const job = role('Required: PostgreSQL and SQL.'),
    { w } = setup(t, { jobs: [job] });
  const fake = fakeGitHub({ truncated: true }),
    tool = githubReader(w, [git], fake.read);
  await assert.rejects(tool.read('unexpected'));
  assert.equal(fake.calls.length, 0);
  const first = await tool.read(git.id);
  assert.equal(first.approved, false);
  assert.equal(first.incomplete, true);
  assert.equal(first.files, 1);
  assert.equal(first.requests, 6);
  assert.equal(first.history.pathsChecked, 1);
  assert(!fake.calls.some((path) => path.startsWith('/commits/')));
  assert.deepEqual(
    fake.calls.filter((x) => x.includes('blobs')),
    ['/git/blobs/' + C]
  );
  const card = w.card(git.id, job.id);
  assert.equal(card.phrases.length, 1);
  assert.equal(card.phrases[0].evidence.fileTouchedByMatchedAuthor, true);
  assert.equal(card.phrases[0].requiresConfirmation, true);
  assert.equal(card.confirmed.length, 0);
  assert.doesNotMatch(JSON.stringify([card, first]), /items USING|query\.sql|owner\/repo|src\/|github\.com/);
  assert.doesNotMatch(JSON.stringify(w.db.get('projects', git.id)), /items USING|owner\/repo|author@/);
  assert(!readFileSync(join(w.db.home, 'campaign.sqlite')).includes('items USING gin'));
  const second = await tool.read(git.id);
  assert.equal(second.requests, 2);
  assert.equal(second.changed, false);
  const other = fakeGitHub({ login: 'someone-else', commit: D });
  const refreshed = await githubReader(w, [git], other.read).read(git.id);
  assert.notEqual(refreshed.snapshot, first.snapshot);
  assert.equal(w.card(git.id, job.id).phrases[0].evidence.fileTouchedByMatchedAuthor, false);
  assert.equal(refreshed.history.commits, 0);
  w.forget('projects', git.id, true);
  assert.deepEqual(tool.capabilities().projects, []);
  await assert.rejects(tool.read(git.id));
  assert.equal(w.projects().length, 0);
});
test('GitHub grants reject extra inputs, replaced repositories, invalid blobs, scope extensions and concurrent revocation', async (t) => {
  const { w } = setup(t),
    fake = fakeGitHub();
  for (const bad of [
    { repository: 'user/repo?secret=x' },
    { repository: 'u/..' },
    { ref: '../main' },
    { access: 'shell' },
    { auth: 'untrusted' },
    { paths: ['/'] },
    { paths: ['src/../etc'] },
    { paths: ['src?x'] },
    { maxFiles: 100 },
    { author: 'u/p' },
  ])
    assert.throws(() => githubReader(w, [{ ...git, ...bad }], fake.read));
  assert.throws(() => githubReader(w, [git, git], fake.read));
  assert.equal(fake.calls.length, 0);
  await assert.rejects(githubReader(w, [git], fakeGitHub({ blobSha: B }).read).read(git.id));
  assert.equal(w.projects().length, 0);
  await githubReader(w, [git], fake.read).read(git.id);
  await assert.rejects(githubReader(w, [{ ...git, ref: 'other' }], fake.read).read(git.id));
  await assert.rejects(githubReader(w, [git], fakeGitHub({ identity: 123 }).read).read(git.id));
  assert.equal(w.projects()[0].unavailable, true);
  const broken = githubReader(w, [git], async () => {
    throw Error('raw response must not cross the boundary');
  });
  await assert.rejects(broken.read(git.id), (e) => !e.message.includes('raw response'));
  let released, waiting;
  const ready = new Promise((resolve) => {
    waiting = resolve;
  });
  const flight = new Promise((resolve) => {
    released = resolve;
  });
  const tool = githubReader(
    w,
    [git],
    fakeGitHub({
      gates: () => {
        waiting();
        return flight;
      },
    }).read
  );
  const first = tool.read(git.id);
  await ready;
  await assert.rejects(tool.read(git.id), /progress/);
  w.access('strict', true);
  released();
  await assert.rejects(first);
  assert.equal(w.projects()[0].unavailable, true);
  await assert.rejects(tool.read(git.id));
  const other = new Workspace(w.db.home, { readOnly: true });
  try {
    await assert.rejects(githubReader(other, [git], fake.read).read(git.id));
  } finally {
    other.close();
  }
});
test('a new project action is only a draft until validated and becomes stale when evidence changes', async (t) => {
  const job = role('Required: PostgreSQL and SQL.'),
    { w } = setup(t, { jobs: [job] });
  await githubReader(w, [git], fakeGitHub().read).read(git.id);
  const { phrase } = w.card(git.id, job.id).phrases[0];
  const input = {
    kind: 'project_phrase',
    project: git.id,
    posting: job.id,
    phrase,
    newProject: { title: 'Search index', organization: 'Personal project' },
  };
  assert.throws(() => w.propose({ ...input, entry: 'lumen', newProject: undefined }));
  const draft = w.propose(input);
  assert(!w.state().profile.entries.some((e) => e.id === git.id));
  assert.throws(() => w.revisePhrase(draft.id, 'Improved production performance by 50%.', w.db.revision()));
  await githubReader(
    w,
    [git],
    fakeGitHub({ commit: D, text: 'CREATE TABLE scores (id INTEGER);' }).read
  ).read(git.id);
  assert.throws(() => w.review(draft.id, 'accept', true), /source snapshot/);
  assert.throws(() => w.propose(input));
  assert.equal(w.card(git.id, job.id).phrases.length, 0);
  w.review(draft.id, 'reject', true);
  await githubReader(w, [git], fakeGitHub({ commit: B }).read).read(git.id);
  const next = w.propose({ ...input, phrase: w.card(git.id, job.id).phrases[0].phrase });
  w.review(next.id, 'accept', true);
  assert.equal(w.state().profile.entries.find((e) => e.id === git.id).kind, 'project');
  assert.equal(w.card(git.id, job.id).confirmed.length, 1);
  assert.equal(w.card(git.id, job.id).phrases.length, 0);
  const pdf = await w.resume(job.id, { persist: false });
  assert(pdf.text.includes('Created PostgreSQL indexes'));
  assert.equal(pdf.report.pages, 1);
  await assert.rejects(
    githubReader(w, [git], async () => {
      throw Error('offline');
    }).read(git.id)
  );
  assert(!(await w.resume(job.id, { persist: false })).text.includes('Created PostgreSQL indexes'));
});
test('broader multilingual skill matching respects preferences, alternatives, negation and neighboring labels', () => {
  assert(skillCatalog.length >= 300 && new Set(skillCatalog).size === skillCatalog.length);
  const requested = (description) => requirementsFor({ company: 'Firm', title: 'Associate', description });
  const rows = requested(
    'Compétences requises : sklearn ou PyTorch. Compétences souhaitées : SQL et recherche utilisateur. Nos avantages : formation Figma.'
  );
  const by = (s) => rows.find((x) => x.skill === s);
  assert(by('scikit-learn').choice && by('scikit-learn').choice === by('PyTorch').choice);
  assert.equal(by('PyTorch').status, 'required');
  assert.equal(by('SQL').status, 'preferred');
  assert.equal(by('User research').status, 'preferred');
  assert(!by('Figma'));
  assert.deepEqual(
    requested('No prior AWS experience required but Python is required.').map((r) => r.skill),
    ['Python']
  );
  assert.deepEqual(
    skillTerms('Go-to-market, Objective-C, product analytics, usability testing').sort(),
    ['Go-to-market', 'Objective-C', 'Product analytics', 'Usability testing'].sort()
  );
  for (const [phrase, expected] of [
    ['Retrieval-augmented generation', 'RAG'],
    ['Model Context Protocol', 'MCP'],
    ['PRDs', 'Product requirements'],
    ['FP&A', 'FP&A'],
    ['ArcGIS', 'ArcGIS'],
    ['A/B tests', 'A/B testing'],
  ])
    assert(skillTerms(phrase).includes(expected));
});
test('comments, examples, dependencies, withheld technologies and test-only imports never become implementation bullets', (t) => {
  const p = sample();
  p.preferences.avoid = ['PyTorch'];
  const job = role('Required: PyTorch, scikit-learn, SQL, SQLite and PostgreSQL.');
  const { w, dir } = setup(t, { profile: p, jobs: [job] });
  const root = join(dir, 'code');
  write(join(root, 'package.json'), { dependencies: { sqlite3: 'latest' } });
  write(join(root, 'readme.md'), 'CREATE INDEX x ON table USING gin(body);');
  write(join(root, 'test/run.sql'), 'CREATE INDEX x ON table USING gin(body);');
  write(join(root, 'source.sql'), '-- CREATE INDEX x ON table USING gin(body);');
  write(
    join(root, 'parser.py'),
    'from sklearn import metrics\n# train_test_split(inputs)\nexample = "sqlite3.connect(path); db.execute()"\n'
  );
  write(join(root, 'actual.py'), 'import torch\nlayer = torch.nn.Linear(3,1)\n');
  write(
    join(root, 'app.mjs'),
    'const text="new DatabaseSync(local); db.prepare()"; // Promise.allSettled([])'
  );
  const index = inspectProject(root);
  assert.deepEqual(
    index.actions.map((a) => a.key),
    ['pytorch-network']
  );
  w.project('testcode', root, { confirm: true });
  assert.deepEqual(w.card('testcode', job.id).phrases, []);
  write(join(root, 'source.sql'), 'CREATE INDEX x ON items (id);');
  w.refresh();
  const claim = w.card('testcode', job.id).phrases[0];
  assert.deepEqual(claim.skills, ['SQL', 'Query indexes']);
  assert(!claim.text.includes('PostgreSQL'));
});

test('host sources reject home scans, directory escapes, hardlinks, bad records and hidden instructions', async (t) => {
  const { hostMemoryReader } = await import('../src/profile/host-memory.mjs');
  const { linkSync, symlinkSync, realpathSync } = await import('node:fs');
  const { w, dir, home } = setup(t);
  const memo = write(
    join(dir, 'topic.md'),
    '- I use Rust.\n~~~\n- I use AWS Lambda.\n~~~\n- I used Python and Kubernetes.\n> I use Go.\n- I want to learn Ruby.\n'
  );
  const source = { id: 'memo', kind: 'claude-memory', file: memo };
  const read = (grant) => hostMemoryReader(w, [grant]).read({ source: 'memo' });
  assert.deepEqual(
    read(source).hints.map((h) => h.skill),
    ['Rust', 'Kubernetes']
  );
  assert.deepEqual(read({ ...source, from: 2, through: 4 }).hints, []);
  for (const file of [
    '../topic.md',
    home,
    dir,
    join(dir, '.env.md'),
    join(dir, 'secrets.md'),
    join(dir, '*.md'),
    join(dir, 'test.jsonl'),
    write(join(home, 'workspace.md'), '- I use Go.'),
    write(join(dir, 'bad.md'), Buffer.from([0xff])),
  ])
    assert.throws(() => read({ ...source, file }));
  assert.throws(() => hostMemoryReader(w, [source, { ...source, id: 'another' }]));
  assert.throws(() => read({ ...source, from: 5, through: 3 }));
  if (process.platform !== 'win32') {
    symlinkSync(realpathSync(memo), join(dir, 'symlink.md'));
    assert.throws(() => read({ ...source, file: join(dir, 'symlink.md') }));
    symlinkSync(realpathSync(dir), join(dir, 'alias'), 'dir');
    assert.throws(() => read({ ...source, file: join(dir, 'alias', 'topic.md') }));
    linkSync(memo, join(dir, 'other.md'));
    assert.throws(() => read(source));
  }
  assert.throws(() => w.propose({ kind: 'skill', skill: 'Python', source: 'other' }));
  assert.throws(() => w.propose({ kind: 'skill', skill: 'Imaginary certification', source: 'other' }));
});

test('every project action has an operation, line, registered skills and a negative comment/test control', async () => {
  const { findActions, implementationText, actionKeys } = await import('../src/profile/actions.mjs');
  const { canonical } = await import('../src/campaign/domains.mjs');
  const fixtures = {
    SQL: {
      'postgres-index': 'CREATE INDEX entries ON search USING gin(body);',
      'sql-index': 'CREATE INDEX entries ON search(body);',
      'postgres-json': 'SELECT jsonb_set(payload, k, v);',
      transaction: 'BEGIN TRANSACTION; UPDATE orders SET done=true; COMMIT; ROLLBACK;',
      migration: 'ALTER TABLE products ADD price DECIMAL;',
      'sql-view': 'CREATE VIEW active AS SELECT id FROM products;',
      'sql-plan': 'EXPLAIN ANALYZE SELECT id FROM products;',
      'pg-vector': 'CREATE EXTENSION vector; SELECT id FROM products ORDER BY features <-> target LIMIT 5;',
    },
    Python: {
      'pg-query': 'import psycopg; cur.execute(q)',
      'pg-pool': 'pool = await asyncpg.create_pool(); await pool.acquire()',
      sqlite: 'db=sqlite3.connect(path); db.execute(statement)',
      fastapi: 'app=FastAPI()\n@app.get(path)',
      flask: 'app=Flask(__name__)\n@app.route(path)',
      django: 'from django.urls import path\nurlpatterns=[path(route,views.index)]',
      mongo: 'client=MongoClient(); result=orders.find_one(key)',
      's3-read': 's3=boto3.client(service); response=s3.get_object(Bucket=b,Key=k)',
      kafka: 'producer=KafkaProducer(); producer.send(topic,data)',
      rabbitmq: 'conn=pika.BlockingConnection(params); channel.basic_publish(body=x)',
      'python-model':
        'from sklearn.linear_model import LogisticRegression\nmodel=LogisticRegression(); model.fit(x,y)',
      'sklearn-split': 'from sklearn.model_selection import train_test_split\nx,y=train_test_split(df)',
      'pytorch-train': 'optim=torch.optim.Adam(params); loss.backward(); optim.step()',
      evaluation: 'from sklearn.metrics import f1_score\nf1_score(y, pred)',
      plot: 'import matplotlib.pyplot as plt\nplt.plot(xs,ys)',
      'data-check': 'df=pd.read_csv(path); df.dropna()',
      mlflow: 'mlflow.start_run(); mlflow.log_metric(name,value)',
      'document-reader': 'pdf=PdfReader(stream); page.extract_text()',
      'pytorch-network': 'import torch\nlayer=torch.nn.Linear(10,2)',
      'tf-model': 'model=tf.keras.Sequential(layers)',
      transformer: 'from transformers import AutoTokenizer\nt=AutoTokenizer.from_pretrained(name)',
      opencv: 'gray=cv2.cvtColor(img, mapping)',
      embeddings: 'client.embeddings.create(input=values)',
      'rag-chain': 'retriever=index.as_retriever(); chain=create_retrieval_chain(retriever,model)',
      'graph-workflow':
        'from langgraph.graph import StateGraph\ng=StateGraph(state); g.add_node(step); g.add_edge(a,b)',
      'llm-tools': 'client=OpenAI(); client.responses.create(model=model,tools=definitions)',
      faiss: 'idx=faiss.IndexFlatIP(dim); matches=idx.search(vec,k)',
      frame: 'df=pd.DataFrame(data); df.groupby(col)',
      numpy: 'import numpy as np\nnp.mean(values)',
      'test-pytest': 'def test_invalid():\n  with pytest.raises(Exception): read()',
    },
    JavaScript: {
      express: 'const app=express(); app.get(route,handler);',
      graphql: 'const client=new ApolloClient(options); useQuery(query);',
      websocket: 'const socket=new WebSocket(uri); socket.onmessage=render;',
      'mcp-tool': 'const server=new McpServer(config); server.registerTool(name);',
      'mcp-client': 'const transport=new StdioClientTransport(config); await client.callTool(params);',
      parallel: 'const results=await Promise.allSettled(tasks);',
      'concurrent-io': 'await Promise.all(tasks);',
      'document-pdf':
        'const doc=getDocument(bytes); const page=await doc.getPage(i); await page.getTextContent();',
      'react-state': 'function Card(){const [a,b]=useState(true);return <h1>{a}</h1>;}',
      'react-native': 'const list=<View><FlatList data={rows}/></View>;',
      supabase: 'const rows=await supabase.from(table).select(columns);',
      redis: 'const entry=await redis.get(id);',
      'test-playwright': 'test(name,async()=>{await page.goto(url);expect(result);});',
    },
    Java: {
      spring: '@SpringBootApplication class Api {} @RestController class Web { @GetMapping(path) }',
      'test-junit': 'import org.junit.jupiter.api.Test;\n@Test void check(){assertTrue(ok);}',
    },
    Dart: {
      flutter: 'class Home extends StatelessWidget { Widget build(BuildContext context) => Page(); }',
      'test-flutter': 'testWidgets(name,(tester) async {await tester.pumpWidget(app); expect(text);});',
    },
    Swift: { swiftui: 'var body: some View { VStack { Text(name) } }' },
    Kotlin: { compose: '@Composable fun Welcome() { Column { Text(name) } }' },
    Go: {
      go: 'queue := make(chan int); go func() { queue <- value }()',
      'go-routes': 'http.HandleFunc(route, handler); http.ListenAndServe(addr,nil)',
    },
    Rust: {
      rust: 'let job = std::thread::spawn(worker);',
      'rust-result': 'fn action() -> Result<(), E> { Ok(()) }',
    },
  };
  const checked = [];
  for (const [language, examples] of Object.entries(fixtures)) {
    for (const [name, text] of Object.entries(examples)) {
      const isTest = name.startsWith('test-');
      const code = implementationText('\n' + text, language);
      const action = findActions(code, language, isTest).find((a) => a.key === name);
      assert.ok(action, name);
      assert.ok(
        action.skills.every((s) => skillCatalog.includes(canonical(s))),
        name
      );
      assert.ok(action.line >= 2 && action.line <= code.split('\n').length, name);
      assert.ok(action.text.length > 16 && !action.text.includes('\n'), name);
      const comment = { Python: '#', SQL: '--' }[language] || '//';
      const hidden = text
        .split('\n')
        .map((line) => comment + line)
        .join('\n');
      assert.deepEqual(findActions(implementationText(hidden, language), language, isTest), [], name);
      assert.ok(!findActions(code, language, !isTest).some((a) => a.key === name), name);
      checked.push(name);
    }
  }
  assert.deepEqual(checked.sort(), [...actionKeys].sort());
});

test('a personal technology exclusion suppresses a listed alias, its evidence, hint, and resume excerpt', async (t) => {
  const p = sample();
  p.preferences.avoid = ['sklearn', 'Kubernetes'];
  p.skills.push('scikit-learn');
  p.entries
    .find((e) => e.kind === 'project')
    .facts.push({
      id: 'alias',
      source: 'exercise',
      text: 'Built an evaluation report with scikit-learn.',
      skills: ['scikit-learn'],
      allowed: 'resume',
    });
  const job = role('Required: Python and scikit-learn. Preferred: Kubernetes.');
  const { w, dir } = setup(t, { profile: p, jobs: [job] });
  const root = join(dir, 'alias');
  write(
    join(root, 'script.py'),
    'from sklearn.model_selection import train_test_split\ntrain, test = train_test_split(data)'
  );
  w.project('learner', root, { confirm: true });
  const item = w.run().results.find((r) => r.id === job.id);
  assert.equal(item.evaluation.requirements.find((r) => r.skill === 'scikit-learn').support, 'unverified');
  assert.ok(!item.evaluation.hints.some((h) => h.skill === 'scikit-learn'));
  assert.equal(w.card('learner', job.id).phrases.length, 0);
  assert.doesNotMatch((await w.resume(job.id, { persist: false })).text, /scikit-learn|sklearn/i);
});

test('GitHub refuses further reads after throttling or a provider denial on the same connection', async (t) => {
  const { w } = setup(t);
  for (const status of [403, 429]) {
    let reads = 0;
    const tool = githubReader(w, [git], async () => {
      reads++;
      throw Object.assign(new Error('private detail'), { status });
    });
    await assert.rejects(tool.read(git.id), (e) => !e.message.includes('private detail'));
    assert.ok(tool.capabilities().paused);
    await assert.rejects(tool.read(git.id), /paused/);
    assert.equal(reads, 1);
  }
});

test('short skill exclusions apply to exact terms and aliases, not letters inside unrelated claims', async () => {
  const { withheld, canonical } = await import('../src/campaign/domains.mjs');
  const avoid = ['C', 'R', 'Go'];
  for (const word of [
    'C#',
    'C++',
    'React',
    'REST APIs',
    'GolangProject',
    'Created reports in Python.',
    'Google Workspace',
  ])
    assert.equal(withheld(word, avoid), false, word);
  for (const word of ['Golang', 'Reviewed Go tests', 'Used R and c.', 'Written in golang.'])
    assert.equal(withheld(word, avoid), true, word);
  assert.deepEqual(
    skillCatalog.filter((name) => canonical(name) !== name),
    []
  );
});
