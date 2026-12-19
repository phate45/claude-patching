import type { Register } from 'claude-code'

const COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'cyan']

export const register: Register = on => {
  // Every interactive session gets a random color, so concurrent sessions are told apart at a glance.
  on('session.start', async ($, e, next) => {
    const r = await next(e)
    if (e.isInteractive) {
      await $.command.run({ command: 'color', args: COLORS[Math.floor(Math.random() * COLORS.length)] })
    }
    return r
  })
}
