/*
 * Redacción de credenciales para logs y mensajes.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

const SENSITIVE_KEY =
  "(?:password|passwd|pwd|secret|client[_-]?secret|api[_-]?key|token|access[_-]?token|refresh[_-]?token|oauth[_-]?token|id[_-]?token|session[_-]?token|auth[_-]?token|bearer[_-]?token|user[_-]?token|authorization|private[_-]?key|ssh[_-]?private[_-]?key|signing[_-]?key|encryption[_-]?key|secret[_-]?key|api[_-]?secret|app[_-]?secret|webhook[_-]?secret|signature|sig|x-amz-signature|x-goog-signature|aws[_-]?(?:secret[_-]?access[_-]?key|access[_-]?key[_-]?id|session[_-]?token)|github[_-]?token|npm[_-]?token|database[_-]?url|connection[_-]?string|conn[_-]?str|db[_-]?password|service[_-]?role[_-]?key|jwt(?:[_-]?token)?|credentials?|dsn|(?:set[_-]?)?cookie|[a-z0-9_]*(?:_TOKEN|_SECRET|_SECRET_KEY|_PASSWORD|_PASSWD|_API_KEY|_PRIVATE_KEY|_ACCESS_KEY(?:_ID)?|_SERVICE_ROLE_KEY|_ROLE_KEY|_CREDENTIALS|_SIGNATURE)|[a-z0-9_-]*(?:token|secret|password|passwd|api[_-]?key|private[_-]?key|access[_-]?key|secret[_-]?key|signing[_-]?key|encryption[_-]?key|client[_-]?secret|signature))";

const ASSIGNMENT_VALUE = `(?!Bearer\\s+\\[)(?!\\[(?:REDACTED|TELEGRAM_BOT_TOKEN|GITHUB_TOKEN|API_KEY|PRIVATE_KEY_REDACTED)\\])(?!["']\\[(?:REDACTED|TELEGRAM_BOT_TOKEN|GITHUB_TOKEN|API_KEY|PRIVATE_KEY_REDACTED)\\]["'])(?:"(?:\\\\.|[^"\\\\])*"|\\x27(?:\\\\.|[^\\x27\\\\])*\\x27|[^\\s,;)\\]}]+)`;

const PRIVATE_KEY_BLOCK =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/gi;
const PRIVATE_KEY_TRUNCATED = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*$/gi;
// Sin `\b` inicial: en la Bot API el token va pegado al prefijo `bot`
// (`.../bot<id>:<secreto>/...`), así que no hay frontera de palabra antes de
// los dígitos. El patrón es suficientemente específico y sobre-redactar es
// preferible a filtrar una credencial.
const TELEGRAM_BOT_TOKEN_PATTERN = /\d{5,}:[A-Za-z0-9_-]{20,}/g;
const GITHUB_TOKEN_PATTERN = /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g;
const GITHUB_PAT_PATTERN = /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g;
const OPENAI_KEY_PATTERN = /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g;
const AWS_ACCESS_KEY_ID_PATTERN = /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g;
const GOOGLE_API_KEY_PATTERN = /\bAIza[0-9A-Za-z_-]{35}\b/g;
const SLACK_TOKEN_PATTERN = /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g;
const STRIPE_KEY_PATTERN = /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g;
const GITLAB_TOKEN_PATTERN = /\bglpat-[A-Za-z0-9_-]{20,}\b/g;
const DOCKER_PAT_PATTERN = /\bdckr_pat_[A-Za-z0-9_-]{20,}\b/g;
const SENDGRID_KEY_PATTERN = /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g;
const GOOGLE_OAUTH_TOKEN_PATTERN = /\bya29\.[A-Za-z0-9_-]{20,}\b/g;
const NPM_TOKEN_PATTERN = /\bnpm_[A-Za-z0-9]{20,}\b/g;
const PYPI_TOKEN_PATTERN = /\bpypi-[A-Za-z0-9_-]{20,}\b/g;
const HUGGINGFACE_TOKEN_PATTERN = /\bhf_[A-Za-z0-9]{20,}\b/g;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi;
const URL_CREDENTIALS = /(\b[a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)[^@\s]+(@)/gi;

// Flags de CLI con un valor secreto separado por espacio o `=`. El valor puede
// ir entre comillas. Se excluyen los valores ya redactados para no duplicar el
// marcador.
const CLI_SECRET_FLAG =
  /(^|[\s;|&])(--?(?:password|passwd|pwd|token|secret|api[-_]?key|auth(?:orization)?|access[-_]?key|private[-_]?key|client[-_]?secret|session[-_]?token))(\s*=\s*|\s+)(?!(?:Bearer\s+)?\[(?:REDACTED|TELEGRAM_BOT_TOKEN|GITHUB_TOKEN|API_KEY|PRIVATE_KEY_REDACTED)\])("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s,;|&]+)/gi;
const CURL_USER_CREDENTIALS = /(\bcurl\b[^\n;|&]*?\s(?:-u|--user)\s+)(?!\[REDACTED\])([^\s:]+:[^\s]+)/gi;
const SSHPASS_PASSWORD = /(\bsshpass\b[^\n;|&]*?\s-p\s*)(?!\[REDACTED\])([^\s]+)/gi;
const MYSQL_PASSWORD = /(\b(?:mysql|mysqldump|psql)\b[^\n;|&]*?\s-p\s*)(?!\[REDACTED\])([^\s]+)/gi;

// Para el análisis de seguridad se redactan solo valores literales simples:
// nunca se elimina un `$(...)`, una tubería o una redirección, porque son la
// evidencia que el analizador (humano o LLM) necesita para decidir.
const SIMPLE_ASSIGNMENT_VALUE = `(?:"(?:[^"\\\\$\\x60]|\\\\.)*"|'(?:[^'\\\\$\\x60]|\\\\.)*'|[^\\s,;|&<>()$\\x60]+)`;
const SIMPLE_ASSIGNMENT = new RegExp(
  "\\b(" +
    SENSITIVE_KEY +
    "\\s*[:=]\\s*)(?!(?:Bearer\\s+)?\\[(?:REDACTED|TELEGRAM_BOT_TOKEN|GITHUB_TOKEN|API_KEY|PRIVATE_KEY_REDACTED)\\])(" +
    SIMPLE_ASSIGNMENT_VALUE +
    ")",
  "gi",
);

const JSON_DOUBLE_KEY = new RegExp(
  '("' + SENSITIVE_KEY + '"\\s*:\\s*")(?:\\\\.|[^"\\\\])*(")',
  "gi",
);
const JSON_SINGLE_KEY = new RegExp(
  "('" + SENSITIVE_KEY + "'\\s*:\\s*')(?:\\\\.|[^'\\\\])*(')",
  "gi",
);
const JSON_DOUBLE_SCALAR = new RegExp(
  '("' +
    SENSITIVE_KEY +
    '"\\s*:\\s*)(-?\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?|true|false|null)(\\s*[,}]|$)',
  "gi",
);
const JSON_SINGLE_SCALAR = new RegExp(
  "('" +
    SENSITIVE_KEY +
    "'\\s*:\\s*)(-?\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?|true|false|null)(\\s*[,}]|$)",
  "gi",
);
const ASSIGNMENT_KEY = new RegExp(
  "\\b(" + SENSITIVE_KEY + "\\s*[:=]\\s*)(" + ASSIGNMENT_VALUE + ")",
  "gi",
);

/**
 * Patrones conservadores de archivos secretos (Linux, WSL y Windows). Se
 * comprueba la ruta completa y no solamente el nombre del comando.
 */

export function redactCredentialsForDisplay(text: string): string {
  return text
    .replace(PRIVATE_KEY_BLOCK, "[PRIVATE_KEY_REDACTED]")
    .replace(PRIVATE_KEY_TRUNCATED, "[PRIVATE_KEY_REDACTED]")
    .replace(TELEGRAM_BOT_TOKEN_PATTERN, "[TELEGRAM_BOT_TOKEN]")
    .replace(GITHUB_TOKEN_PATTERN, "[GITHUB_TOKEN]")
    .replace(GITHUB_PAT_PATTERN, "[GITHUB_TOKEN]")
    .replace(OPENAI_KEY_PATTERN, "[API_KEY]")
    .replace(AWS_ACCESS_KEY_ID_PATTERN, "[API_KEY]")
    .replace(GOOGLE_API_KEY_PATTERN, "[API_KEY]")
    .replace(SLACK_TOKEN_PATTERN, "[API_KEY]")
    .replace(STRIPE_KEY_PATTERN, "[API_KEY]")
    .replace(GITLAB_TOKEN_PATTERN, "[API_KEY]")
    .replace(DOCKER_PAT_PATTERN, "[API_KEY]")
    .replace(SENDGRID_KEY_PATTERN, "[API_KEY]")
    .replace(GOOGLE_OAUTH_TOKEN_PATTERN, "[API_KEY]")
    .replace(NPM_TOKEN_PATTERN, "[API_KEY]")
    .replace(PYPI_TOKEN_PATTERN, "[API_KEY]")
    .replace(HUGGINGFACE_TOKEN_PATTERN, "[API_KEY]")
    .replace(JWT_PATTERN, "[API_KEY]")
    .replace(BEARER_PATTERN, "Bearer [REDACTED]")
    .replace(URL_CREDENTIALS, "$1[REDACTED]$2");
}

export function redactSecrets(text: string): string {
  return redactCredentialsForDisplay(text)
    .replace(JSON_DOUBLE_KEY, "$1[REDACTED]$2")
    .replace(JSON_SINGLE_KEY, "$1[REDACTED]$2")
    .replace(JSON_DOUBLE_SCALAR, "$1[REDACTED]$3")
    .replace(JSON_SINGLE_SCALAR, "$1[REDACTED]$3")
    .replace(ASSIGNMENT_KEY, (_match: string, prefix: string, value: string) => {
      const quote =
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
          ? value[0]
          : "";
      return `${prefix}${quote}[REDACTED]${quote}`;
    })
    .replace(CLI_SECRET_FLAG, (_match, lead, flag, separator) => `${lead}${flag}${separator}[REDACTED]`)
    .replace(CURL_USER_CREDENTIALS, "$1[REDACTED]")
    .replace(SSHPASS_PASSWORD, "$1[REDACTED]")
    .replace(MYSQL_PASSWORD, "$1[REDACTED]");
}

/**
 * Redacción para el análisis de seguridad. Conserva toda la estructura de
 * shell (`$(...)`, tuberías, redirecciones, nombres de comando) para que el
 * analizador no apruebe algo cuyo fragmento peligroso ha sido borrado.
 */
export function redactForAnalysis(text: string): string {
  return redactCredentialsForDisplay(text)
    .replace(CLI_SECRET_FLAG, (_match, lead, flag, separator) => `${lead}${flag}${separator}[REDACTED]`)
    .replace(CURL_USER_CREDENTIALS, "$1[REDACTED]")
    .replace(SSHPASS_PASSWORD, "$1[REDACTED]")
    .replace(MYSQL_PASSWORD, "$1[REDACTED]")
    .replace(SIMPLE_ASSIGNMENT, (_match, prefix: string) => `${prefix}[REDACTED]`);
}

/**
 * Comprueba que una transformación de redacción no ha eliminado operadores de
 * shell. Si los ha eliminado, el texto no sirve para un análisis de seguridad.
 */
export function preservesShellStructure(original: string, transformed: string): boolean {
  const count = (value: string) => (value.match(/[;&|<>()`$]/g) || []).length;
  return count(original) === count(transformed);
}

/**
 * Convierte los marcadores internos de redacción en una representación visual
 * compacta para Telegram. No se usa para comprobaciones de seguridad: solo para
 * el texto que se envía al usuario.
 */
export function formatRedactionsForDisplay(text: string): string {
  return text
    .replace(/\[PRIVATE_KEY_REDACTED\]/g, "🔐***")
    .replace(/\[TELEGRAM_BOT_TOKEN\]/g, "🔑***")
    .replace(/\[GITHUB_TOKEN\]/g, "🔑***")
    .replace(/\[API_KEY\]/g, "🔑***")
    .replace(/\[REDACTED\]/g, "🔒***")
    .replace(/\[truncado\]/g, "✂️***");
}
