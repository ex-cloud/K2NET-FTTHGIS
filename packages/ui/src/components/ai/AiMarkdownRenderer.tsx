import React, { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Check,
  Copy,
  Terminal,
  Code2,
  Database,
  FileText,
  ExternalLink,
} from "lucide-react";
import { cn } from "../../utils";

function CodeBlock({
  language,
  value,
}: {
  language: string;
  value: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard error
    }
  };

  const getLanguageIcon = (lang: string) => {
    const l = lang.toLowerCase();
    if (l === "sql" || l === "postgres" || l === "postgis") {
      return <Database className="w-3.5 h-3.5 text-blue-400" />;
    }
    if (
      l === "bash" ||
      l === "sh" ||
      l === "shell" ||
      l === "cli" ||
      l === "terminal" ||
      l === "cmd"
    ) {
      return <Terminal className="w-3.5 h-3.5 text-primary" />;
    }
    if (l === "json" || l === "yaml" || l === "yml") {
      return <FileText className="w-3.5 h-3.5 text-amber-500" />;
    }
    return <Code2 className="w-3.5 h-3.5 text-purple-500" />;
  };

  const formatLangName = (lang: string) => {
    if (!lang) return "CODE / SCRIPT";
    const l = lang.toLowerCase();
    if (l === "sql") return "SQL Query";
    if (l === "bash" || l === "sh" || l === "shell" || l === "cli") return "CLI / Terminal";
    if (l === "json") return "JSON";
    if (l === "yaml" || l === "yml") return "YAML Config";
    if (l === "python" || l === "py") return "Python";
    if (l === "javascript" || l === "js") return "JavaScript";
    if (l === "typescript" || l === "ts") return "TypeScript";
    return lang.toUpperCase();
  };

  return (
    <div className="my-3 rounded-xl border border-border bg-card text-card-foreground overflow-hidden shadow-xs not-prose">
      {/* Code Header Bar */}
      <div className="flex items-center justify-between px-3.5 py-1.5 bg-muted/70 border-b border-border text-[11px] font-mono">
        <div className="flex items-center gap-2 text-muted-foreground">
          {getLanguageIcon(language)}
          <span className="font-semibold text-foreground">{formatLangName(language)}</span>
        </div>
        <button
          onClick={handleCopy}
          type="button"
          className="flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
          title="Salin ke clipboard"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-primary" />
              <span className="text-primary font-sans font-medium">Disalin!</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span className="font-sans">Salin</span>
            </>
          )}
        </button>
      </div>

      {/* Code Content */}
      <div className="p-3.5 overflow-x-auto custom-scrollbar font-mono text-[12px] leading-relaxed text-foreground bg-muted/30">
        <pre className="!bg-transparent !p-0 !m-0">
          <code>{value}</code>
        </pre>
      </div>
    </div>
  );
}

function cleanLatexSegment(segment: string): string {
  // Replace LaTeX math expressions ($...$ and $$...$$) outside code blocks with readable technical Unicode
  const formatFormula = (raw: string): string => {
    let s = raw.trim();
    s = s.replace(/\\text\{([^{}]*)\}/g, "$1");
    s = s.replace(/\\textbf\{([^{}]*)\}/g, "$1");
    s = s.replace(/\\mathbf\{([^{}]*)\}/g, "$1");
    s = s.replace(/\\mathrm\{([^{}]*)\}/g, "$1");
    s = s.replace(/\\mathit\{([^{}]*)\}/g, "$1");
    s = s.replace(/\\alpha/g, "α");
    s = s.replace(/\\beta/g, "β");
    s = s.replace(/\\lambda/g, "λ");
    s = s.replace(/\\mu/g, "μ");
    s = s.replace(/\\times/g, "×");
    s = s.replace(/\\cdot/g, "·");
    s = s.replace(/\\le\b/g, "≤");
    s = s.replace(/\\ge\b/g, "≥");
    s = s.replace(/\\pm/g, "±");
    s = s.replace(/\\approx/g, "≈");
    s = s.replace(/\\neq/g, "≠");
    s = s.replace(/_\{([^{}]*)\}/g, "_$1");
    s = s.replace(/\^\{([^{}]*)\}/g, "^$1");
    return s.replace(/\s{2,}/g, " ").trim();
  };

  let out = segment.replace(/\$\$([\s\S]*?)\$\$/g, (_m, inner: string) => `\n\`${formatFormula(inner)}\`\n`);
  out = out.replace(/(?<!\\)\$([^$\n]{1,200}?)\$/g, (_m, inner: string) => {
    // Preserve currency values like "$100" when there is no LaTeX command/operator
    if (/^\d[\d.,]*$/.test(inner.trim())) return `$${inner}$`;
    return formatFormula(inner);
  });
  return out;
}

function normalizeAiMarkdown(raw: string): string {
  if (!raw || !raw.includes("$")) return raw;
  // Never transform content inside fenced code blocks (```...```)
  const parts = raw.split(/(```[\s\S]*?```)/g);
  return parts
    .map((part, idx) => (idx % 2 === 1 ? part : cleanLatexSegment(part)))
    .join("");
}

export function AiMarkdownRenderer({
  content,
  className,
}: {
  content: string;
  className?: string;
}) {
  const normalizedContent = normalizeAiMarkdown(content);

  return (
    <div
      className={cn(
        "max-w-none text-foreground leading-relaxed text-xs sm:text-[13px] space-y-2 break-words",
        className
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1({ children, ...props }) {
            return (
              <h1 className="text-sm sm:text-base font-bold tracking-tight text-foreground mt-3 mb-1.5 border-b border-border/60 pb-1" {...props}>
                {children}
              </h1>
            );
          },
          h2({ children, ...props }) {
            return (
              <h2 className="text-[13px] sm:text-sm font-bold tracking-tight text-foreground mt-3 mb-1" {...props}>
                {children}
              </h2>
            );
          },
          h3({ children, ...props }) {
            return (
              <h3 className="text-xs sm:text-[13px] font-semibold text-foreground mt-2.5 mb-1" {...props}>
                {children}
              </h3>
            );
          },
          p({ children, ...props }) {
            return (
              <p className="my-1.5 leading-relaxed text-foreground/95" {...props}>
                {children}
              </p>
            );
          },
          ul({ children, ...props }) {
            return (
              <ul className="my-1.5 pl-4 list-disc space-y-1 text-foreground/95" {...props}>
                {children}
              </ul>
            );
          },
          ol({ children, ...props }) {
            return (
              <ol className="my-1.5 pl-4 list-decimal space-y-1 text-foreground/95" {...props}>
                {children}
              </ol>
            );
          },
          li({ children, ...props }) {
            return (
              <li className="leading-relaxed" {...props}>
                {children}
              </li>
            );
          },
          blockquote({ children, ...props }) {
            return (
              <blockquote className="my-2 border-l-2 border-primary/60 pl-3 py-0.5 italic text-muted-foreground bg-muted/20 rounded-r-md" {...props}>
                {children}
              </blockquote>
            );
          },
          hr({ ...props }) {
            return <hr className="my-3 border-border/70" {...props} />;
          },
          table({ children, ...props }) {
            return (
              <div className="my-2.5 w-full overflow-x-auto rounded-lg border border-border bg-background/40 custom-scrollbar">
                <table className="w-full border-collapse text-left text-[11px] sm:text-xs" {...props}>
                  {children}
                </table>
              </div>
            );
          },
          thead({ children, ...props }) {
            return (
              <thead className="bg-muted/60 border-b border-border text-foreground" {...props}>
                {children}
              </thead>
            );
          },
          tbody({ children, ...props }) {
            return (
              <tbody className="divide-y divide-border/60" {...props}>
                {children}
              </tbody>
            );
          },
          tr({ children, ...props }) {
            return (
              <tr className="hover:bg-muted/30 transition-colors" {...props}>
                {children}
              </tr>
            );
          },
          th({ children, ...props }) {
            return (
              <th
                className="px-3 py-2 text-left text-[11px] font-semibold text-foreground whitespace-nowrap border-r border-border/50 last:border-r-0"
                {...props}
              >
                {children}
              </th>
            );
          },
          td({ children, ...props }) {
            return (
              <td
                className="px-3 py-1.5 align-top text-[11px] text-foreground/90 border-r border-border/40 last:border-r-0"
                {...props}
              >
                {children}
              </td>
            );
          },
          code({ className, children, ...props }) {
            const match = /language-(\w+)/.exec(className || "");
            const isInline = !match && !String(children).includes("\n");
            if (isInline) {
              return (
                <code
                  className="px-1.5 py-0.5 rounded-md bg-muted text-primary font-mono text-[11px] border border-border/60"
                  {...props}
                >
                  {children}
                </code>
              );
            }
            return (
              <CodeBlock
                language={match ? match[1] : ""}
                value={String(children).replace(/\n$/, "")}
              />
            );
          },
          a({ href, children, ...props }) {
            return (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 text-primary hover:underline font-medium"
                {...props}
              >
                {children}
                <ExternalLink className="w-2.5 h-2.5 inline opacity-70" />
              </a>
            );
          },
        }}
      >
        {normalizedContent}
      </ReactMarkdown>
    </div>
  );
}
