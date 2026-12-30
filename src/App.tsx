import { useRef, useState } from "react";
import CodeMirror from "@uiw/react-codemirror";
import "./App.css";
import { fixtures } from "./fixtures";
import type { Fixture } from "./fixtures";
import { runInWorker } from "./runner/client";
import type { RunResult, TestStatus } from "./runner/protocol";

const RUN_TIMEOUT_MS = 15000;
const OUTPUT_LIMIT = 12000;
const initialFixture = fixtures[0]!;

function App() {
  const [fixtureId, setFixtureId] = useState(initialFixture.id);
  const [solution, setSolution] = useState(initialFixture.solution);
  const [tests, setTests] = useState(initialFixture.tests);
  const [result, setResult] = useState<RunResult | null>(null);
  const [output, setOutput] = useState("");
  const [runError, setRunError] = useState("");
  const [running, setRunning] = useState(false);
  const [runLabel, setRunLabel] = useState("");
  const controllerRef = useRef<AbortController | null>(null);

  const fixture = fixtures.find((item) => item.id === fixtureId) ?? initialFixture;

  const selectFixture = (next: Fixture) => {
    setFixtureId(next.id);
    setSolution(next.solution);
    setTests(next.tests);
    clearRun();
  };

  const clearRun = () => {
    setResult(null);
    setOutput("");
    setRunError("");
    setRunLabel("");
  };

  const resetFixture = () => {
    setSolution(fixture.solution);
    setTests(fixture.tests);
    clearRun();
  };

  const startRun = async () => {
    if (running) return;

    const controller = new AbortController();
    controllerRef.current = controller;
    setRunning(true);
    setResult(null);
    setOutput("");
    setRunError("");
    setRunLabel("Starting SWI-Prolog in a dedicated Worker…");

    try {
      const runResult = await runInWorker(
        { solution, tests },
        {
          signal: controller.signal,
          timeoutMs: RUN_TIMEOUT_MS,
          onOutput: (text) => {
            setOutput((current) => {
              const remaining = OUTPUT_LIMIT - current.length;
              if (remaining <= 0) return current;
              return current + text.slice(0, remaining);
            });
          },
        },
      );
      setResult(runResult);
      setOutput(runResult.output.slice(0, OUTPUT_LIMIT));
      setRunLabel(`Finished in ${runResult.durationMs} ms`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof DOMException && error.name === "AbortError") {
        setRunError("Run cancelled. The Worker was terminated.");
        setRunLabel("Cancelled");
      } else {
        setRunError(message);
        setRunLabel("Run stopped");
      }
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
            Edit a fixture, run its PlUnit tests in SWI-Prolog WebAssembly, and
            inspect the result messages.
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
          fileName={`${fixture.id.replaceAll("-", "_")}.pl`}
          value={solution}
          onChange={setSolution}
          disabled={running}
        />
        <EditorPanel
          title="PlUnit tests"
          fileName={`${fixture.id.replaceAll("-", "_")}_tests.plt`}
          value={tests}
          onChange={setTests}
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

        {output && (
          <details className="output-details">
            <summary>SWI-Prolog output ({output.length.toLocaleString()} chars)</summary>
            <pre>{output}</pre>
          </details>
        )}
      </section>

      <footer className="page-footer">
        Each run starts a new Worker. The main thread owns this UI; Prolog
        execution never falls back to the page thread.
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

function RunSummary({ result }: { result: RunResult }) {
  const counts = result.tests.reduce(
    (total, test) => ({ ...total, [test.status]: total[test.status] + 1 }),
    { pass: 0, fail: 0, error: 0 } satisfies Record<TestStatus, number>,
  );

  return (
    <>
      <ResultBanner
        status={result.status}
        message={result.message || `${counts.pass} test${counts.pass === 1 ? "" : "s"} passed`}
      />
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
