const start = '<!-- titanium-modules:start -->';
const end = '<!-- titanium-modules:end -->';

function render(body, sha, url, artifacts) {
  const links = artifacts
    .filter(a => !a.expired && /^[\w.+-]+-(iphone|android)-[\w.+-]+\.zip$/.test(a.name))
    .map(a => '- [' + a.name + '](' + url + '/artifacts/' + a.id + ')')
    .sort();
  const section = [
    start, '### Titanium module builds', '',
    '[Build for ' + sha.slice(0, 7) + '](' + url + ')', '',
    ...(links.length ? links : ['No module ZIP was uploaded. See the build log above.']),
    end
  ].join('\n');

  const from = body.indexOf(start);
  const to = body.indexOf(end);
  if (from === -1 && to === -1) return body ? body + '\n\n' + section : section;
  if (from < 0 || to < from || from !== body.lastIndexOf(start) || to !== body.lastIndexOf(end)) {
    throw new Error('Ambiguous Titanium markers in the PR description.');
  }
  return body.slice(0, from) + section + body.slice(to + end.length);
}

async function report(github, context) {
  const { repo, payload } = context;
  const run = payload.workflow_run;
  let number = payload.pull_request?.number;
  const sha = run ? run.head_sha : payload.pull_request.head.sha;
  if (run) {
    // Fork runs can have an empty pull_requests array. Match the exact source branch and SHA.
    if (run.event !== 'pull_request' || !run.head_repository || run.conclusion === 'cancelled') return;
    const { data } = await github.rest.pulls.list({
      ...repo, state: 'open', head: run.head_repository.owner.login + ':' + run.head_branch
    });
    const matches = data.filter(pr => pr.head.sha === sha && pr.head.repo?.id === run.head_repository.id);
    if (matches.length !== 1) return;
    number = matches[0].number;
  }

  const runId = run?.id ?? context.runId;
  const url = process.env.GITHUB_SERVER_URL + '/' + repo.owner + '/' + repo.repo + '/actions/runs/' + runId;
  const { data } = await github.rest.actions.listWorkflowRunArtifacts({ ...repo, run_id: runId });
  const params = { ...repo, pull_number: number };
  const { data: pr } = await github.rest.pulls.get(params);
  if (pr.state !== 'open' || pr.head.sha !== sha) return;
  const body = render(pr.body ?? '', sha, url, data.artifacts);
  if (body !== pr.body) await github.rest.pulls.update({ ...params, body });
}

module.exports = { render, report };
