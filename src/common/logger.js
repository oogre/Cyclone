/*----------------------------------------*\
  MFT - logger.js
  Petit logger à niveaux : error < warn < info < debug.
  Niveau par défaut : "info", modifiable par la config (LOG_LEVEL)
  ou par la variable d'environnement MFT_LOG_LEVEL.
\*----------------------------------------*/

export const LEVELS = Object.freeze({ silent: -1, error: 0, warn: 1, info: 2, debug: 3 });

let currentLevel = LEVELS[process.env.MFT_LOG_LEVEL] ?? LEVELS.info;

export const setLevel = (name) => {
  if (name in LEVELS) currentLevel = LEVELS[name];
};

export const getLevel = () =>
  Object.keys(LEVELS).find((key) => LEVELS[key] === currentLevel);

const write = (level, scope, args) => {
  if (currentLevel < LEVELS[level]) return;
  const prefix = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)}${scope ? ` [${scope}]` : ""}`;
  const out = level === "error" || level === "warn" ? console.error : console.log;
  out(prefix, ...args);
};

export const createLogger = (scope = "") => ({
  error: (...args) => write("error", scope, args),
  warn: (...args) => write("warn", scope, args),
  info: (...args) => write("info", scope, args),
  debug: (...args) => write("debug", scope, args),
});

export default createLogger();
