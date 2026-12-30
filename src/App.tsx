import { useRef, useState } from "react";
import CodeMirror from "@uiw/react-codemirror";
import "./App.css";
import { fixtures } from "./fixtures";
import type { Fixture } from "./fixtures";
import { runTests } from "./runner";
import type { OutputInterface, TestStatus } from "./runner/protocol";

const initialFixture = fixtures[0]!;

function App() {
  const [fixtureId, setFixtureId] = useState(initialFixture.id);
  const [files, setFiles] = useState(initialFixture.files);
  const [result, setResult] = useState<OutputInterface | null>(null);
  const [runError, setRunError] = useState("");
  const [running, setRunning] = useState(false);
  const [runLabel, setRunLabel] = useState("");
  const controllerRef = useRef<AbortController | null>(null);

  const fixture = fixtures.find((item) => item.id === fixtureId) ?? initialFixture;
  const solution = files[fixture.solutionPath] ?? "";
  const tests = files[fixture.testsPath] ?? "";

  const selectFixture = (next: Fixture) => {
    setFixtureId(next.id);
    setFiles(next.files);
    clearRun();
  };

  const clearRun = () => {
    setResult(null);
    setRunError("");
    setRunLabel("");
  };

  const resetFixture = () => {
    setFiles(fixture.files);
    clearRun();
  };

  const updateFile = (path: string, value: string) => {
    setFiles((current) => ({ ...current, [path]: value }));
  };

  const startRun = async () => {
    if (running) return;

    const controller = new AbortController();
    controllerRef.current = controller;
    setRunning(true);
    setResult(null);
    setRunError("");
    setRunLabel("Starting SWI-Prolog in a dedicated Worker…");

    try {
      const output = await runTests(
        fixture.slug,
        files,
        fixture.userPaths,
        controller.signal,
      );
      setResult(output);
      setRunLabel(controller.signal.aborted ? "Cancelled" : "Finished");
    } catch (error) {
      setRunError(error instanceof Error ? error.message : String(error));
      setRunLabel("Run stopped");
    } finally {
      controllerRef.current = null;
      setRunning(false);
    }
  };

  const cancelRun = () => controllerRef.current?.abort();

  return (
    <main className="app-shell">
      <header className="page-header">
        <div>
          <p className="eyebrow">Local dogfood playground</p>
          <h1>Exercism Prolog test runner</h1>
          <p className="subtitle">
            Edit a config-backed exercise fixture, run its PlUnit tests in
            SWI-Prolog WebAssembly, and inspect the compatible result object.
          </p>
        </div>
        <span className="runtime-badge">WASM · Worker thread</span>
      </header>

      <section className="fixture-toolbar" aria-label="Fixture controls">
        <label className="fixture-select-label" htmlFor="fixture-select">
          Fixture
        </label>
        <select
          id="fixture-select"
          value={fixtureId}
          disabled={running}
          onChange={(event) => {
            const next = fixtures.find((item) => item.id === event.target.value);
            if (next) selectFixture(next);
          }}
        >
          {fixtures.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </select>
        <p className="fixture-description">{fixture.description}</p>
        <div className="toolbar-actions">
          <button className="button button-secondary" onClick={resetFixture} disabled={running}>
            Reset fixture
          </button>
          {running ? (
            <button className="button button-danger" onClick={cancelRun}>
              Cancel run
            </button>
          ) : (
            <button className="button button-primary" onClick={startRun}>
              Run tests
            </button>
          )}
        </div>
      </section>

      <section className="editors" aria-label="Fixture source">
        <EditorPanel
          title="Solution"
          fileName={fixture.solutionPath}
          value={solution}
          onChange={(value) => updateFile(fixture.solutionPath, value)}
          disabled={running}
        />
        <EditorPanel
          title="PlUnit tests"
          fileName={fixture.testsPath}
          value={tests}
          onChange={(value) => updateFile(fixture.testsPath, value)}
          disabled={running}
        />
      </section>

      <section className="results-panel" aria-live="polite">
        <div className="results-heading">
          <h2>Run result</h2>
          <p className="run-label">{runLabel || "No run yet"}</p>
        </div>

        {running && <p className="status-message">{runLabel}</p>}
        {runError && <ResultBanner status="error" message={runError} />}
        {result && <RunSummary result={result} />}
      </section>

      <footer className="page-footer">
        The playground calls <code>runTests(slug, files, userPaths, signal)</code>.
        Every run gets a fresh Worker; Prolog never runs on the page thread.
      </footer>
    </main>
  );
}

interface EditorPanelProps {
  title: string;
  fileName: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}

function EditorPanel({ title, fileName, value, onChange, disabled }: EditorPanelProps) {
  return (
    <section className="editor-panel">
      <div className="editor-heading">
        <h2>{title}</h2>
        <code>{fileName}</code>
      </div>
      <CodeMirror
        value={value}
        height="300px"
        editable={!disabled}
        basicSetup={{ lineNumbers: true, foldGutter: false }}
        onChange={onChange}
        aria-label={title}
      />
    </section>
  );
}

function RunSummary({ result }: { result: OutputInterface }) {
  const counts = result.tests.reduce(
    (total, test) => ({ ...total, [test.status]: total[test.status] + 1 }),
    { pass: 0, fail: 0, error: 0 } satisfies Record<TestStatus, number>,
  );
  const summaryMessage =
    result.message ||
    `${counts.pass} passed, ${counts.fail} failed, ${counts.error} errored`;

  return (
    <>
      <ResultBanner status={result.status} message={summaryMessage} />
      {result.tests.length > 0 && (
        <ul className="test-results">
          {result.tests.map((test, index) => (
            <li className={`test-result test-result-${test.status}`} key={`${test.name}-${index}`}>
              <div className="test-result-heading">
                <span className={`status-chip status-chip-${test.status}`}>
                  {test.status}
                </span>
                <code>{test.name}</code>
              </div>
              {test.message && <pre className="test-message">{test.message}</pre>}
              {(test.test_code || test.output) && (
                <details className="test-details">
                  <summary>Test code{test.output ? " and output" : ""}</summary>
                  {test.test_code && <pre>{test.test_code}</pre>}
                  {test.output && <pre>{test.output}</pre>}
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function ResultBanner({ status, message }: { status: TestStatus; message: string }) {
  return (
    <div className={`result-banner result-banner-${status}`}>
      <strong>{status.toUpperCase()}</strong>
      <span>{message}</span>
    </div>
  );
}

export default App;
