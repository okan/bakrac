import type { TestOutcome } from "./connectionForm";

interface Props {
  busy: boolean;
  outcome: TestOutcome | null;
}

export function TestResult(p: Props) {
  if (p.busy) {
    return (
      <div className="test-result" role="status">
        Testing…
      </div>
    );
  }
  const o = p.outcome;
  if (!o) return null;
  switch (o.kind) {
    case "connected":
      return (
        <div className="test-result ok" role="status">
          <div className="test-title">Connected</div>
          <dl>
            <dt>Cluster</dt>
            <dd>{o.cluster}</dd>
            <dt>Version</dt>
            <dd>{o.version}</dd>
            <dt>Response time</dt>
            <dd>{`${o.ms} ms`}</dd>
          </dl>
        </div>
      );
    case "unrecognized":
      return (
        <div className="test-result warn" role="status">
          <div className="test-title">{o.status}</div>
          <div>The server answered, but not with cluster information. Check the URL.</div>
        </div>
      );
    case "http":
      return (
        <div className="test-result err" role="status">
          <div className="test-title">{o.status}</div>
          {o.hint && <div>{o.hint}</div>}
          {o.body && <pre>{o.body}</pre>}
        </div>
      );
    case "failed":
      return (
        <div className="test-result err" role="status">
          <div className="test-title">Could not connect</div>
          <div className="test-message">{o.message}</div>
        </div>
      );
  }
}
