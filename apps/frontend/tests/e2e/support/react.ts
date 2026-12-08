/** Frozen-clock helpers for specs that use cy.clock with React. */

/** Waits for two MessageChannel tasks: React commits renders and runs effects (timers) in such tasks. */
export function flushReact() {
  for (let i = 0; i < 2; i++) {
    cy.window().then(
      (win) =>
        new Cypress.Promise<void>((resolve) => {
          const channel = new win.MessageChannel();
          channel.port1.onmessage = () => resolve();
          channel.port2.postMessage(0);
        })
    );
  }
}

/**
 * Advances the frozen clock once React has started its timers, then lets React commit what they changed:
 * a "still the same" check right after cy.tick would otherwise pass on the old DOM.
 */
export function tick(ms: number) {
  flushReact();
  cy.tick(ms);
  flushReact();
}
