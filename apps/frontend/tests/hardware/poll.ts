/**
 * The one bounded poll of the hardware specs: reads the observed state, hands the value and the
 * number of the attempt (from 0) to `done`, and reads again until `done` returns true. Fails with
 * `what` after `tries` more attempts. `done` may assert: the poll then checks every sample.
 *
 * Cypress has no retrying request, so the pause between two reads is the poll interval, not a
 * wait for an event.
 */
export function pollUntil<T>(
  read: () => Cypress.Chainable<T>,
  done: (value: T, attempt: number) => boolean,
  what: string,
  tries: number,
  intervalMs: number,
  attempt = 0
): Cypress.Chainable<T> {
  return read().then((value) => {
    if (done(value, attempt)) return cy.wrap(value);
    expect(attempt, `waiting for ${what}`).to.be.lessThan(tries);
    return cy
      .wait(intervalMs)
      .then(() => pollUntil(read, done, what, tries, intervalMs, attempt + 1));
  });
}
