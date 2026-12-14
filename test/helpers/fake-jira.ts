import type { AdfDoc } from '../../src/jira/adf';
import type {
  Actor,
  CommentBody,
  FieldChanges,
  IssueContext,
  IssueState,
  JiraGateway,
  JiraResult,
  NewIssue,
  TransitionOption,
} from '../../src/jira/gateway';

/**
 * An in-memory Jira for tests: it holds issues and applies writes to them, so a test can
 * assert on the resulting state instead of on which methods were called.
 */

const ok = <T>(data: T, status = 200): JiraResult<T> => ({ ok: true, status, data });
const fail = (status: number | null, detail?: string): JiraResult<never> => ({
  ok: false,
  status,
  error: status === null ? 'FETCH_ERROR' : `HTTP_${status}`,
  ...(detail === undefined ? {} : { detail }),
});

export const adf = (text: string): AdfDoc => ({
  type: 'doc',
  version: 1,
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

export interface FakeIssue extends IssueState {
  comments: Array<CommentBody & { internal: boolean }>;
  transitions: TransitionOption[];
}

export const ALL_PERMISSIONS = [
  'BROWSE_PROJECTS',
  'ADD_COMMENTS',
  'EDIT_ISSUES',
  'SCHEDULE_ISSUES',
  'ASSIGN_ISSUES',
  'TRANSITION_ISSUES',
  'CREATE_ISSUES',
];

export class FakeJira implements JiraGateway {
  issues = new Map<string, FakeIssue>();
  /** Display names by account id. */
  people = new Map<string, string>();
  /** Every group on the site. */
  allGroups: string[] = ['jira-software-users'];
  /** What surrounds an issue: links, parent, sprint, history, watchers. */
  context = new Map<string, IssueContext>();
  /** Permissions the user does not hold. */
  denied = new Set<string>();
  /** Old key to current key, for an issue that was moved to another project. Jira answers both. */
  moved = new Map<string, string>();
  /** Projects the user can see, with the issue types that can be created in each. */
  projects = new Map<string, string[]>([['PROJ', ['Task', 'Bug', 'Story']]]);
  groups: string[] = ['jira-software-users'];
  /** Whether the user in the session is a Jira admin. */
  sessionIsAdmin = false;
  notifications: Array<{ issueKey: string; group: string; subject: string; textBody: string }> = [];
  host = 'team.atlassian.net';
  /** Method name -> the failure to return instead of doing the work. */
  failures = new Map<string, JiraResult<never>>();
  calls: Array<{ method: string; actor: Actor; args: unknown[] }> = [];
  private nextId = 10_000;

  addIssue(overrides: Partial<FakeIssue> & { key: string }): FakeIssue {
    const issue: FakeIssue = {
      id: String((this.nextId += 1)),
      projectKey: overrides.key.slice(0, overrides.key.lastIndexOf('-')),
      projectType: 'software',
      issueType: 'Task',
      status: { name: 'To Do', category: 'new' },
      summary: 'Fix the login page',
      description: adf('Users cannot log in on mobile.'),
      labels: [],
      assignee: null,
      priority: 'Medium',
      dueDate: null,
      comments: [],
      transitions: [
        { id: '11', toStatus: 'In Progress', toCategory: 'indeterminate' },
        { id: '31', toStatus: 'Done', toCategory: 'done' },
      ],
      ...overrides,
    };
    this.issues.set(issue.key, issue);
    return issue;
  }

  failWith(method: keyof JiraGateway, status: number | null, detail?: string): void {
    this.failures.set(method, fail(status, detail));
  }

  writes(): string[] {
    const writeMethods = new Set(['addComment', 'addLabel', 'setFields', 'transition', 'createIssue', 'removeLabel', 'deleteComment']);
    return this.calls.filter((call) => writeMethods.has(call.method)).map((call) => call.method);
  }

  private record<T>(method: string, actor: Actor, args: unknown[], run: () => JiraResult<T>): Promise<JiraResult<T>> {
    this.calls.push({ method, actor, args });
    const failure = this.failures.get(method);
    return Promise.resolve(failure ?? run());
  }

  private withIssue<T>(issueKey: string, run: (issue: FakeIssue) => JiraResult<T>): JiraResult<T> {
    const issue = this.issues.get(this.moved.get(issueKey) ?? issueKey);
    return issue === undefined ? fail(404) : run(issue);
  }

  private grants(permissions: readonly string[]): Record<string, boolean> {
    return Object.fromEntries(permissions.map((permission) => [permission, !this.denied.has(permission)]));
  }

  getIssue(actor: Actor, issueKey: string) {
    return this.record('getIssue', actor, [issueKey], () =>
      this.withIssue(issueKey, (issue) => {
        const state: Partial<FakeIssue> = { ...issue };
        delete state.comments;
        delete state.transitions;
        return ok(structuredClone(state) as IssueState);
      }),
    );
  }

  findGroups(actor: Actor) {
    return this.record('findGroups', actor, [], () => ok([...this.allGroups]));
  }

  listProjects(actor: Actor) {
    return this.record('listProjects', actor, [], () => ok([...this.projects.keys()].map((key) => ({ key, name: `${key} project` }))));
  }

  userNames(actor: Actor, accountIds: readonly string[]) {
    return this.record('userNames', actor, [accountIds], () => {
      const names: Record<string, string> = {};
      for (const id of accountIds) {
        const name = this.people.get(id);
        if (name !== undefined) names[id] = name;
      }
      return ok(names);
    });
  }

  issueContext(actor: Actor, issueKey: string) {
    return this.record('issueContext', actor, [issueKey], () =>
      this.withIssue(issueKey, () =>
        ok<IssueContext>(structuredClone(this.context.get(issueKey) ?? { links: [], parent: null, sprint: null, changes: [], watcherCount: 0 })),
      ),
    );
  }

  recentComments(actor: Actor, issueKey: string, limit: number) {
    return this.record('recentComments', actor, [issueKey, limit], () =>
      this.withIssue(issueKey, (issue) =>
        ok<CommentBody[]>(
          [...issue.comments]
            .reverse()
            .slice(0, limit)
            .map(({ id, body }) => ({ id, body })),
        ),
      ),
    );
  }

  issuePermissions(actor: Actor, issueKey: string, permissions: readonly string[]) {
    return this.record('issuePermissions', actor, [issueKey, permissions], () =>
      this.withIssue(issueKey, () => ok(this.grants(permissions))),
    );
  }

  projectPermissions(actor: Actor, projectKey: string, permissions: readonly string[]) {
    return this.record('projectPermissions', actor, [projectKey, permissions], () =>
      this.projects.has(projectKey) ? ok(this.grants(permissions)) : fail(404),
    );
  }

  issueTypes(actor: Actor, projectKey: string) {
    return this.record('issueTypes', actor, [projectKey], () => {
      const types = this.projects.get(projectKey);
      return types === undefined ? fail(404) : ok([...types]);
    });
  }

  transitions(actor: Actor, issueKey: string) {
    return this.record('transitions', actor, [issueKey], () => this.withIssue(issueKey, (issue) => ok([...issue.transitions])));
  }

  isAdmin(actor: Actor) {
    return this.record('isAdmin', actor, [], () => ok(actor.kind === 'session' && this.sessionIsAdmin));
  }

  commentExists(actor: Actor, issueKey: string, commentId: string) {
    return this.record('commentExists', actor, [issueKey, commentId], () =>
      this.withIssue(issueKey, (issue) => ok(issue.comments.some((comment) => comment.id === commentId))),
    );
  }

  removeLabel(actor: Actor, issueKey: string, label: string) {
    return this.record('removeLabel', actor, [issueKey, label], () =>
      this.withIssue(issueKey, (issue) => {
        issue.labels = issue.labels.filter((item) => item !== label);
        return ok(null, 204);
      }),
    );
  }

  deleteComment(actor: Actor, issueKey: string, commentId: string) {
    return this.record('deleteComment', actor, [issueKey, commentId], () =>
      this.withIssue(issueKey, (issue) => {
        if (!issue.comments.some((comment) => comment.id === commentId)) return fail(404);
        issue.comments = issue.comments.filter((comment) => comment.id !== commentId);
        return ok(null, 204);
      }),
    );
  }

  notify(actor: Actor, issueKey: string, message: { group: string; subject: string; textBody: string }) {
    return this.record('notify', actor, [issueKey, message], () =>
      this.withIssue(issueKey, () => {
        this.notifications.push({ issueKey, ...message });
        return ok(null, 204);
      }),
    );
  }

  myGroups(actor: Actor) {
    return this.record('myGroups', actor, [], () => ok([...this.groups]));
  }

  siteHost(actor: Actor) {
    return this.record('siteHost', actor, [], () => ok(this.host));
  }

  addComment(actor: Actor, issueKey: string, body: AdfDoc, internal: boolean) {
    return this.record('addComment', actor, [issueKey, body, internal], () =>
      this.withIssue(issueKey, (issue) => {
        const id = String((this.nextId += 1));
        issue.comments.push({ id, body, internal });
        return ok({ id }, 201);
      }),
    );
  }

  addLabel(actor: Actor, issueKey: string, label: string) {
    return this.record('addLabel', actor, [issueKey, label], () =>
      this.withIssue(issueKey, (issue) => {
        if (!issue.labels.includes(label)) issue.labels.push(label);
        return ok(null, 204);
      }),
    );
  }

  setFields(actor: Actor, issueKey: string, changes: FieldChanges) {
    return this.record('setFields', actor, [issueKey, changes], () =>
      this.withIssue(issueKey, (issue) => {
        if (changes.summary !== undefined) issue.summary = changes.summary;
        if (changes.description !== undefined) issue.description = changes.description;
        if (changes.priority !== undefined) issue.priority = changes.priority.name;
        if (changes.duedate !== undefined) issue.dueDate = changes.duedate;
        if (changes.assignee !== undefined) issue.assignee = changes.assignee?.accountId ?? null;
        return ok(null, 204);
      }),
    );
  }

  transition(actor: Actor, issueKey: string, transitionId: string) {
    return this.record('transition', actor, [issueKey, transitionId], () =>
      this.withIssue(issueKey, (issue) => {
        const option = issue.transitions.find((item) => item.id === transitionId);
        if (option === undefined) return fail(400, 'Transition is not valid for this issue.');
        issue.status = { name: option.toStatus, category: option.toCategory };
        return ok(null, 204);
      }),
    );
  }

  createIssue(actor: Actor, issue: NewIssue) {
    return this.record('createIssue', actor, [issue], () => {
      if (!this.projects.has(issue.projectKey)) return fail(404);
      const number = [...this.issues.keys()].filter((key) => key.startsWith(`${issue.projectKey}-`)).length + 1;
      const created = this.addIssue({
        key: `${issue.projectKey}-${number}`,
        issueType: issue.issueType,
        summary: issue.summary,
        description: issue.description,
      });
      return ok({ id: created.id, key: created.key }, 201);
    });
  }
}
