// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { ErrorBanner } from "./ErrorBanner";
import { useLaunchFailures } from "./launch-failed";

// One banner per program that closed at once after Kern started it (launch-failed.ts). Each stays
// until dismissed; Details holds everything the program wrote.
export function LaunchFailedBanner() {
  const failures = useLaunchFailures((s) => s.failures);
  const dismiss = useLaunchFailures((s) => s.dismiss);
  return (
    <>
      {failures.map((f) => (
        <ErrorBanner key={f.key} onDismiss={() => dismiss(f.key)}>
          <div className="kern-launch-failed" data-testid="launch-failed">
            <span>{f.text}</span>
            {f.output !== "" && (
              <details>
                <summary>Details</summary>
                <pre className="kern-launch-output">{f.output}</pre>
              </details>
            )}
          </div>
        </ErrorBanner>
      ))}
    </>
  );
}
