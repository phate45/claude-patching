import type { Register } from 'claude-code'

// Built-in tools' descriptions go out in the first request, so prompt rules for deferred tools can be
// checked. MCP tools and SendMessage stay deferred: real sessions always defer something, which keeps
// ToolSearch (and its description) in the request even when the harness has no MCP server.
const KEPT_DEFERRED = 'SendMessage'

export const register: Register = on => {
  on('tool.describe', async ($, e, next) => {
    const r = await next(e)
    return e.mcpServer || e.tool === KEPT_DEFERRED ? r : { ...r, isDeferred: false }
  })
}
