import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';

export const PASSWORD = 'password123';

export async function createApp(): Promise<INestApplication> {
  const module = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = module.createNestApplication();
  await app.init();
  return app;
}

/** The example workflow, with a repository the fake GitHub accepts. */
export function exampleWorkflow(): any {
  const text = readFileSync('examples/label-bug-issues.json', 'utf8');
  return JSON.parse(text.replaceAll('OWNER/REPO', 'o/r'));
}

export interface TestUser {
  id: string;
  email: string;
  password: string;
  auth: { Authorization: string };
}

/**
 * Registers users and removes them at the end through DELETE /account, the
 * same path a real user takes: tests leave no rows behind, and every file
 * exercises account deletion.
 */
export class TestUsers {
  private readonly created: TestUser[] = [];

  constructor(private readonly app: INestApplication) {}

  async register(email = `${crypto.randomUUID()}@test.dev`): Promise<TestUser> {
    const http = request(this.app.getHttpServer());
    const { body } = await http
      .post('/auth/register')
      .send({ email, password: PASSWORD })
      .expect(201);
    const auth = { Authorization: `Bearer ${body.accessToken as string}` };
    const me = await http.get('/auth/me').set(auth).expect(200);
    const user = { id: me.body.id as string, email, password: PASSWORD, auth };
    this.created.push(user);
    return user;
  }

  async cleanup() {
    for (const user of this.created) {
      // 401 when the test already deleted the account
      await request(this.app.getHttpServer())
        .delete('/account')
        .set(user.auth)
        .send({ password: user.password });
    }
  }
}

/** An issue of the fake repository. */
export interface RepoIssue {
  id: number;
  number: number;
  title: string;
  body: string | null;
  created_at: string;
  labels: string[];
  pull_request?: object;
}

/** An issue opened by the create_issue reaction. */
interface CreatedIssue {
  repository: string;
  title: string;
  body: string;
  labels: string[];
}

/** A call of the add_labels reaction that GitHub accepted. */
interface Labelled {
  repository: string;
  number: number;
  labels: string[];
}

/**
 * GitHub, in memory: one repository with issues, and the routes the nodes use.
 * Install it with vi.stubGlobal('fetch', ...) and change its fields to script
 * a failure.
 */
export class FakeInternet {
  /** HTTP status of every GitHub call, 200 being success. */
  githubStatus = 200;
  /** HTTP status of the add_labels calls only. */
  labelsStatus = 200;
  githubMessage: string | undefined;
  /** When false, GitHub answers 200 but applies none of the labels. */
  keepLabels = true;
  /** Simulates a network failure towards GitHub. */
  githubUnreachable = false;

  /** The issues of the repository the workflows watch. */
  repoIssues: RepoIssue[] = [];
  created: CreatedIssue[] = [];
  labelled: Labelled[] = [];
  /** Authorization header of every GitHub call, in order. */
  githubAuthorizations: (string | null)[] = [];
  /** Every URL requested, in order. */
  urls: string[] = [];
  /** Abort signals received: proves each outbound call has a timeout. */
  signals: (AbortSignal | null | undefined)[] = [];
  private nextId = 1000;

  constructor() {
    this.reset();
  }

  reset() {
    this.githubStatus = 200;
    this.labelsStatus = 200;
    this.githubMessage = undefined;
    this.keepLabels = true;
    this.githubUnreachable = false;
    this.repoIssues = [];
    this.created = [];
    this.labelled = [];
    this.githubAuthorizations = [];
    this.urls = [];
    this.signals = [];
  }

  /** Who called GitHub, once each, in order of first call. */
  get tokensUsed() {
    return [...new Set(this.githubAuthorizations)];
  }

  /** Someone opens an issue now (or `ageMs` ago, to be older than a workflow). */
  open(title: string, { ageMs = 0, pullRequest = false } = {}): RepoIssue {
    this.nextId += 1;
    const issue: RepoIssue = {
      id: this.nextId,
      number: this.nextId - 1000,
      title,
      body: null,
      // GitHub dates have a precision of one second
      created_at: new Date(
        Math.floor((Date.now() - ageMs) / 1000) * 1000,
      ).toISOString(),
      labels: [],
      ...(pullRequest ? { pull_request: {} } : {}),
    };
    this.repoIssues.push(issue);
    return issue;
  }

  fetch = async (input: unknown, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    this.urls.push(String(input));
    this.signals.push(init?.signal);
    const json = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), { status });

    const route = /^\/repos\/([^/]+\/[^/]+)\/issues(?:\/(\d+)\/labels)?$/.exec(
      url.pathname,
    );
    if (url.host !== 'api.github.com' || !route) {
      // Health probes of the third parties
      return new Response('');
    }
    if (this.githubUnreachable) throw new TypeError('fetch failed');
    this.githubAuthorizations.push(
      new Headers(init?.headers).get('authorization'),
    );
    const [, repository, number] = route;
    const failure = (status: number) =>
      json(this.githubMessage ? { message: this.githubMessage } : {}, status);
    if (this.githubStatus >= 300) return failure(this.githubStatus);

    const method = init?.method ?? 'GET';
    if (method === 'GET' && !number) {
      const size = Number(url.searchParams.get('per_page') ?? 30);
      const page = Number(url.searchParams.get('page') ?? 1);
      const newestFirst = [...this.repoIssues].sort(
        (a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id,
      );
      return json(
        newestFirst.slice((page - 1) * size, page * size).map((i) => ({
          ...i,
          html_url: `https://github.com/${repository}/issues/${i.number}`,
          user: { login: 'alice' },
          labels: i.labels.map((name) => ({ name })),
        })),
      );
    }
    if (method === 'POST' && number) {
      if (this.labelsStatus >= 300) return failure(this.labelsStatus);
      const issue = this.repoIssues.find((i) => i.number === Number(number));
      if (!issue) return json({ message: 'Not Found' }, 404);
      const { labels } = JSON.parse(init!.body as string) as {
        labels: string[];
      };
      if (this.keepLabels) {
        issue.labels.push(...labels.filter((l) => !issue.labels.includes(l)));
      }
      this.labelled.push({ repository, number: issue.number, labels });
      return json(issue.labels.map((name) => ({ name })));
    }
    if (method === 'POST') {
      const issue = JSON.parse(init!.body as string);
      this.created.push({ repository, ...issue });
      return json(
        {
          number: this.created.length,
          html_url: `https://github.com/${repository}/issues/${this.created.length}`,
          labels: this.keepLabels
            ? issue.labels.map((name: string) => ({ name }))
            : [],
        },
        201,
      );
    }
    return json({}, 404);
  };
}
