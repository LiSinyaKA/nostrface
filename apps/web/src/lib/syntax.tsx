/**
 * Zero-dependency, 100% XSS-safe pure-React syntax highlighter using NostrFace's
 * semantic terminal syntax tokens (WCAG-AA verified in both dark and light modes).
 *
 * Covers the formats ML engineers actually inspect in model repos & cards:
 * JSON/JSONL, Python, Bash/Shell, YAML/TOML/INI, Jinja2 chat templates,
 * JS/TS/Rust/Go/C/C++, XML/HTML, Diff, and raw Markdown.
 */
import type { ReactNode } from "react";

export type SyntaxLang =
  | "json"
  | "python"
  | "shell"
  | "yaml"
  | "jinja"
  | "code"
  | "xml"
  | "diff"
  | "markdown"
  | "plain";

export function detectSyntaxLang(hint?: string): SyntaxLang {
  if (!hint) return "plain";
  const s = hint.trim().toLowerCase();
  const base = s.split("/").pop() ?? s;
  const ext = base.includes(".") ? base.slice(base.lastIndexOf(".") + 1) : base;

  if (ext === "json" || ext === "jsonl" || ext === "jsonc") return "json";
  if (ext === "py" || ext === "python" || ext === "pyi" || ext === "py3") return "python";
  if (
    ext === "sh" ||
    ext === "bash" ||
    ext === "zsh" ||
    ext === "shell" ||
    ext === "console" ||
    ext === "dockerfile" ||
    ext === "modelfile" ||
    ext === "makefile"
  ) {
    return "shell";
  }
  if (
    ext === "yaml" ||
    ext === "yml" ||
    ext === "toml" ||
    ext === "ini" ||
    ext === "cfg" ||
    ext === "conf" ||
    ext === "env"
  ) {
    return "yaml";
  }
  if (ext === "jinja" || ext === "jinja2" || ext === "j2") return "jinja";
  if (
    ext === "js" ||
    ext === "mjs" ||
    ext === "cjs" ||
    ext === "javascript" ||
    ext === "ts" ||
    ext === "tsx" ||
    ext === "jsx" ||
    ext === "typescript" ||
    ext === "rs" ||
    ext === "rust" ||
    ext === "go" ||
    ext === "golang" ||
    ext === "c" ||
    ext === "cpp" ||
    ext === "c++" ||
    ext === "cxx" ||
    ext === "cc" ||
    ext === "h" ||
    ext === "hpp" ||
    ext === "cuda" ||
    ext === "cu"
  ) {
    return "code";
  }
  if (ext === "xml" || ext === "html" || ext === "htm" || ext === "svg") return "xml";
  if (ext === "diff" || ext === "patch") return "diff";
  if (ext === "md" || ext === "markdown") return "markdown";
  return "plain";
}

export function syntaxLangLabel(lang: SyntaxLang): string | null {
  switch (lang) {
    case "json":
      return "JSON";
    case "python":
      return "Python";
    case "shell":
      return "Shell";
    case "yaml":
      return "Config";
    case "jinja":
      return "Jinja2";
    case "code":
      return "Code";
    case "xml":
      return "Markup";
    case "diff":
      return "Diff";
    case "markdown":
      return "Markdown";
    default:
      return null;
  }
}

interface Rule {
  re: RegExp;
  cls: string;
}

const PY_KEYWORDS =
  /\b(?:and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|self|True|try|while|with|yield)\b/;

const CODE_KEYWORDS =
  /\b(?:as|async|await|break|case|catch|class|const|continue|default|do|else|enum|export|extends|false|finally|fn|for|from|func|function|if|impl|import|in|include|int|interface|let|loop|match|mod|mut|new|null|nullptr|package|private|pub|public|return|self|size_t|static|struct|switch|template|this|throw|trait|true|try|type|typedef|typename|typeof|undefined|use|using|var|void|while)\b/;

const SHELL_COMMANDS =
  /(?<![A-Za-z0-9_./-])(?:awk|bash|cat|cd|chmod|chown|cp|curl|docker|echo|env|export|find|git|grep|hf|huggingface-cli|jq|llama-cli|llama-server|ls|mkdir|mlx_lm|mv|nf|nf-relay|node|npm|npx|ollama|pip|pip3|pnpm|python|python3|rm|rsync|sed|set|sglang|sh|sudo|tar|uv|vllm|wget)(?![A-Za-z0-9_-])/;

function tokenizeWithRules(line: string, rules: Rule[]): ReactNode[] {
  const out: ReactNode[] = [];
  let pos = 0;
  let k = 0;

  while (pos < line.length) {
    let bestIdx = line.length;
    let bestLen = 0;
    let bestCls = "";

    for (const rule of rules) {
      rule.re.lastIndex = pos;
      const m = rule.re.exec(line);
      if (m && m[0].length > 0 && m.index < bestIdx) {
        bestIdx = m.index;
        bestLen = m[0].length;
        bestCls = rule.cls;
        if (bestIdx === pos) break;
      }
    }

    if (bestIdx > pos) {
      out.push(line.slice(pos, bestIdx));
    }
    if (bestLen === 0) break;

    out.push(
      <span key={k++} className={bestCls}>
        {line.slice(bestIdx, bestIdx + bestLen)}
      </span>,
    );
    pos = bestIdx + bestLen;
  }

  return out;
}

const JSON_RULES: Rule[] = [
  // Property key followed by colon
  { re: /"(?:\\.|[^"\\])*"(?=\s*:)/g, cls: "text-syn-key" },
  // String value
  { re: /"(?:\\.|[^"\\])*"/g, cls: "text-syn-str" },
  // Booleans / null
  { re: /\b(?:true|false|null)\b/g, cls: "text-syn-kw font-semibold" },
  // Numbers (including negative & scientific)
  { re: /-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/g, cls: "text-syn-num" },
  // Structural punctuation
  { re: /[{}[\],:]/g, cls: "text-ink-faint" },
];

const PYTHON_RULES: Rule[] = [
  { re: /#.*$/g, cls: "text-ink-faint italic" },
  {
    re: /(?:[furbFURB]{0,2})"""(?:\\.|[^\\])*?"""|(?:[furbFURB]{0,2})'''(?:\\.|[^\\])*?'''|(?:[furbFURB]{0,2})"(?:\\.|[^"\\])*"|(?:[furbFURB]{0,2})'(?:\\.|[^'\\])*'/g,
    cls: "text-syn-str",
  },
  { re: /@[a-zA-Z_][a-zA-Z0-9_.]*/g, cls: "text-syn-key" },
  { re: new RegExp(PY_KEYWORDS.source, "g"), cls: "text-syn-kw font-semibold" },
  { re: /\b[a-zA-Z_][a-zA-Z0-9_]*(?=\s*\()/g, cls: "text-syn-fn" },
  { re: /\b0[xXoObB][0-9a-fA-F_]+\b|\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/g, cls: "text-syn-num" },
];

const CODE_RULES: Rule[] = [
  { re: /\/\/.*$|\/\*.*?\*\//g, cls: "text-ink-faint italic" },
  { re: /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, cls: "text-syn-str" },
  { re: new RegExp(CODE_KEYWORDS.source, "g"), cls: "text-syn-kw font-semibold" },
  { re: /\b[a-zA-Z_][a-zA-Z0-9_]*(?=\s*\()/g, cls: "text-syn-fn" },
  { re: /\b0[xXoObB][0-9a-fA-F_]+\b|\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/g, cls: "text-syn-num" },
];

const SHELL_RULES: Rule[] = [
  { re: /(?:^|\s)#.*$/g, cls: "text-ink-faint italic" },
  { re: /"(?:\\.|[^"\\])*"|'[^']*'/g, cls: "text-syn-str" },
  { re: /https?:\/\/[^\s"'`]+/g, cls: "text-syn-str" },
  { re: /\$\{?[A-Za-z_][A-Za-z0-9_]*\}?/g, cls: "text-syn-num" },
  { re: /(?:^|\s)--?[a-zA-Z0-9][a-zA-Z0-9_-]*/g, cls: "text-syn-key" },
  { re: new RegExp(SHELL_COMMANDS.source, "g"), cls: "text-syn-kw font-semibold" },
  { re: /[|&;><\\]+/g, cls: "text-ink-faint" },
];

const YAML_RULES: Rule[] = [
  { re: /(?:^|\s)#.*$/g, cls: "text-ink-faint italic" },
  { re: /^(\s*\[[^\]]+\])/g, cls: "text-syn-kw font-semibold" },
  { re: /^(\s*[-]?\s*[A-Za-z0-9_.-]+)(?=\s*[:=])/g, cls: "text-syn-key" },
  { re: /"(?:\\.|[^"\\])*"|'[^']*'/g, cls: "text-syn-str" },
  { re: /\b(?:true|false|null|yes|no)\b/gi, cls: "text-syn-kw font-semibold" },
  { re: /\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/g, cls: "text-syn-num" },
];

const JINJA_RULES: Rule[] = [
  { re: /\{#[\s\S]*?#\}/g, cls: "text-ink-faint italic" },
  { re: /\{%-?\s*[^%]*?-?%\}/g, cls: "text-syn-kw font-semibold" },
  { re: /\{\{-?\s*[^}]*?-?\}\}/g, cls: "text-syn-num" },
  { re: /"(?:\\.|[^"\\])*"|'[^']*'/g, cls: "text-syn-str" },
  { re: /<\|[^|>]+?\|>/g, cls: "text-syn-key font-semibold" },
];

const XML_RULES: Rule[] = [
  { re: /<!--.*?-->/g, cls: "text-ink-faint italic" },
  { re: /<\/?[a-zA-Z][a-zA-Z0-9:_-]*/g, cls: "text-syn-kw font-semibold" },
  { re: /\/?>/g, cls: "text-syn-kw" },
  { re: /\b[a-zA-Z_][a-zA-Z0-9:_-]*(?=\s*=)/g, cls: "text-syn-key" },
  { re: /"(?:\\.|[^"\\])*"|'[^']*'/g, cls: "text-syn-str" },
];

const DIFF_RULES: Rule[] = [
  { re: /^@@.*@@.*$/g, cls: "text-syn-key font-semibold" },
  { re: /^\+.*$/g, cls: "text-syn-str" },
  { re: /^-.*$/g, cls: "text-danger" },
];

const MARKDOWN_RULES: Rule[] = [
  { re: /^#{1,6}\s+.*$/g, cls: "text-syn-kw font-bold" },
  { re: /^```.*$/g, cls: "text-syn-key font-semibold" },
  { re: /`[^`]+`/g, cls: "text-syn-key" },
  { re: /\*\*[^*]+\*\*/g, cls: "text-ink font-semibold" },
  { re: /https?:\/\/[^\s)]+/g, cls: "text-syn-str underline" },
];

const RULES_BY_LANG: Record<Exclude<SyntaxLang, "plain">, Rule[]> = {
  json: JSON_RULES,
  python: PYTHON_RULES,
  code: CODE_RULES,
  shell: SHELL_RULES,
  yaml: YAML_RULES,
  jinja: JINJA_RULES,
  xml: XML_RULES,
  diff: DIFF_RULES,
  markdown: MARKDOWN_RULES,
};

/** Highlight a single line of text into pure React elements. */
export function highlightLine(line: string, lang: SyntaxLang): ReactNode {
  if (!line || lang === "plain") return line;
  // Guard pathological single-line minified blobs (> 4000 chars) so UI stays instant
  if (line.length > 4000) return line;
  const rules = RULES_BY_LANG[lang];
  return tokenizeWithRules(line, rules);
}
