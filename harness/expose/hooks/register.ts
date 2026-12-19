import type { Register } from 'claude-code'

// Built-in tools' descriptions go out in the first request, so prompt rules for deferred tools can be
// checked. MCP tools stay deferred, which keeps ToolSearch (and its description) in the request.
export const register: Register = on => {
  on('tool.describe', async ($, e, next) => {
    const r = await next(e)
    return e.mcpServer ? r : { ...r, isDeferred: false }
  })
}
