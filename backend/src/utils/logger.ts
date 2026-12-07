/**
 * 轻量结构化日志：dev 直接 console，prod 输出单行 JSON。
 * 不引入 pino 等依赖，避免占用部署包体积；接口对齐 pino 的常用方法，便于将来无痛切换。
 *
 * 注意：这里不能在模块加载时调用 getEnv()。只读工具（如 cli/repair-schema）不需要
 * JWT_SECRET，若日志模块在 import 阶段就抛 Missing required env var，会导致
 * 「库结构出问题时连体检工具都跑不起来」。改为首次写日志时惰性读取。
 */
type LogLevel = 'debug' | 'info' | 'warn' | 'error'

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
}

let cachedIsProd: boolean | undefined
let cachedMinLevel: number | undefined

function isProd(): boolean {
  if (cachedIsProd === undefined) cachedIsProd = process.env.NODE_ENV === 'production'
  return cachedIsProd
}

function minLevel(): number {
  if (cachedMinLevel === undefined) {
    const raw = (process.env.LOG_LEVEL ?? '').toLowerCase()
    cachedMinLevel =
      raw && raw in LEVEL_ORDER
        ? LEVEL_ORDER[raw as LogLevel]
        : isProd()
          ? LEVEL_ORDER.info
          : LEVEL_ORDER.debug
  }
  return cachedMinLevel
}

type LogContext = Record<string, unknown> | undefined

function consoleFor(level: LogLevel): (...args: unknown[]) => void {
  // eslint-disable-next-line no-console
  if (level === 'error') return console.error
  // eslint-disable-next-line no-console
  if (level === 'warn') return console.warn
  // eslint-disable-next-line no-console
  return console.log
}

function emit(level: LogLevel, msg: string, ctx: LogContext) {
  if (LEVEL_ORDER[level] < minLevel()) return

  const out = consoleFor(level)
  if (isProd()) {
    out(JSON.stringify({ ts: new Date().toISOString(), level, msg, ...(ctx ?? {}) }))
    return
  }

  if (ctx && Object.keys(ctx).length > 0) {
    out(`[${level}]`, msg, ctx)
  } else {
    out(`[${level}]`, msg)
  }
}

export const logger = {
  debug(msg: string, ctx?: LogContext) {
    emit('debug', msg, ctx)
  },
  info(msg: string, ctx?: LogContext) {
    emit('info', msg, ctx)
  },
  warn(msg: string, ctx?: LogContext) {
    emit('warn', msg, ctx)
  },
  error(msg: string, ctx?: LogContext) {
    emit('error', msg, ctx)
  },
}

/** 把任意抛错值收敛成 `{ message, stack? }`，统一日志/响应中错误形状。 */
export function formatError(e: unknown): { message: string; stack?: string } {
  if (e instanceof Error) return { message: e.message, stack: e.stack }
  return { message: String(e) }
}
