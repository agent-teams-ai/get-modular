// Independent literal observations; the target profile is selected by the caller,
// not by the fixture's reported asyncDetection flag.
export function expectedPortableCohort(nodeAsyncDetection) {
  const complete = { complete: true, settled: true, debts: [] };
  return {
    composition: {
      held: { leftRuns: 1, leftAborted: true, rightRuns: 1, rightAborted: false },
      draining: { complete: false, settled: false, loaderAborted: true, subscriptions: 0,
        rightAborted: false, rightSubscriptions: 2 },
      patientPending: true,
      leftRuns: ["eu", "us", "jp"], rightRuns: ["eu"], leftResults: ["current"], rightResults: ["right"],
      leftWatched: ["us", "jp"], rightWatched: [], closedLeft: complete, closedRight: complete,
      leftSubscriptions: 0, rightSubscriptions: 0, reports: [],
    },
    echo: nodeAsyncDetection
      ? { asyncDetection: true, asyncError: "observation.delivery.echo",
        reports: ["observation.delivery.echo", "observation.delivery.echo"], value: 1 }
      : { asyncDetection: false, asyncError: null, reports: ["observation.delivery.echo"], value: 3 },
  };
}
